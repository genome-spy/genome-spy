import { isChannelWithScale } from "./channels.js";
import {
    isChannelDefWithScale,
    isDatumDef,
    isExprDef,
    isFieldDef,
    isValueDef,
} from "./channelDef.js";
import { field } from "../utils/field.js";
import { isExprRef } from "../paramRuntime/exprRef.js";
import { annotateSpecError, MissingFieldError } from "../utils/specError.js";

/** @type {ReadonlySet<string>} */
const noDatumRoots = new Set();

/**
 * Keeps the consuming view and the authored declaration on the same error.
 *
 * @param {Partial<Pick<import("../paramRuntime/viewParamRuntime.js").default, "getSpecLocation" | "ownerView">> | undefined} runtime
 * @param {import("../spec/channel.js").Channel} channel
 * @param {import("../spec/channel.js").FieldDefBase} declaration
 * @returns {import("../utils/specError.js").ErrorContext | undefined}
 */
export function encodingFieldDiagnostic(runtime, channel, declaration) {
    const location = runtime?.getSpecLocation?.(declaration, ["field"]);
    // A worker recipe can outlive the mark that supplied this diagnostic.
    const path = runtime?.ownerView?.getPathString();
    if (path === undefined) return location;
    const field = declaration.field;

    return (error) => {
        const detail = error instanceof Error ? error.message : String(error);
        const message =
            error instanceof MissingFieldError
                ? detail
                : `Cannot read field ${JSON.stringify(field)}. ${detail}`;
        return annotateSpecError(
            new Error(
                `At ${JSON.stringify(path)} in encoding channel ${JSON.stringify(channel)}. ${message}`,
                { cause: error }
            ),
            location
        );
    };
}

/**
 * Creates a raw accessor for a single channel definition branch and attaches
 * metadata used by scale resolution and equality checks.
 *
 * @param {import("../spec/channel.js").Channel} channel
 * @param {import("../spec/channel.js").ChannelDef | import("../spec/channel.js").Conditional<import("../spec/channel.js").ChannelDef>} channelDef
 * @param {Pick<import("../paramRuntime/viewParamRuntime.js").default, "createExpression"> & Partial<Pick<import("../paramRuntime/viewParamRuntime.js").default, "getSpecLocation" | "ownerView">>} paramRuntime
 * @param {import("../spec/channel.js").Type} [resolvedType] Inherited type for secondary positions.
 * @returns {import("../types/encoder.js").Accessor}
 */
export function createAccessor(
    channel,
    channelDef,
    paramRuntime,
    resolvedType
) {
    /**
     * @typedef {import("../data/dataReadout.js").Datum} Datum
     * @typedef {import("../spec/channel.js").Scalar} Scalar
     */

    if (!channel) {
        throw new Error("Cannot create an accessor without a channel.");
    }

    /**
     * @param {((datum?: Datum) => Scalar) & Pick<import("../types/encoder.js").Accessor, "datumRoots">} fn
     * @returns {import("../types/encoder.js").Accessor<Scalar>}
     */
    function asAccessor(fn) {
        const a = /** @type {import("../types/encoder.js").Accessor} */ (fn);
        a.fields ??= [];
        a.constant = a.datumRoots !== "*" && a.datumRoots.size === 0;
        a.channelDef = channelDef;
        a.channel = channel;
        a.sourceKey = buildAccessorSourceKey(channelDef);

        a.scaleChannel =
            ((isChannelDefWithScale(channelDef) &&
                channelDef.resolutionChannel) ??
                (isChannelWithScale(channel) && channel)) ||
            undefined;

        a.equals = (other) => {
            if (!other) {
                return false;
            } else {
                return (
                    a === other ||
                    (a.sourceKey !== undefined &&
                        a.sourceKey === other.sourceKey)
                );
            }
        };

        a.asNumberAccessor = () =>
            /** @type {import("../types/encoder.js").Accessor<number>} */ (a);

        return a;
    }

    /**
     * Creates an accessor for a literal value or an expression reference.
     *
     * @param {Scalar | import("../spec/parameter.js").ExprRef} potentialExprRef
     * @returns {import("../types/encoder.js").Accessor<Scalar>}
     */
    function potentialExprRefToAccessor(potentialExprRef) {
        if (isExprRef(potentialExprRef)) {
            const a = asAccessor(
                paramRuntime.createExpression(potentialExprRef)
            );
            if (!a.constant) {
                throw new Error(
                    "Expression in DatumDef/ValueDef cannot access data fields: " +
                        potentialExprRef.expr
                );
            }
            return a;
        } else {
            const v = potentialExprRef;
            return asAccessor(
                Object.assign(() => v, { datumRoots: noDatumRoots })
            );
        }
    }

    if (isFieldDef(channelDef)) {
        try {
            const diagnostic = encodingFieldDiagnostic(
                paramRuntime,
                channel,
                channelDef
            );
            const read = field(channelDef.field, undefined, diagnostic);
            const type = "type" in channelDef ? channelDef.type : resolvedType;
            // Typed arrays would otherwise coerce a missing null score to zero.
            const normalize =
                type === "quantitative" ? finiteNumber : undefined;
            const accessor = asAccessor(
                normalize
                    ? Object.assign(
                          (/** @type {Datum} */ datum) =>
                              normalize(read(datum)),
                          { fields: read.fields, datumRoots: read.datumRoots }
                      )
                    : read
            );
            accessor.fieldBinding = {
                field: channelDef.field,
                normalize,
                diagnostic,
            };
            return accessor;
        } catch (e) {
            throw new Error(`Invalid field definition: ${e.message}`, {
                cause: e,
            });
        }
    } else if (isExprDef(channelDef)) {
        return asAccessor(paramRuntime.createExpression(channelDef));
    } else if (isDatumDef(channelDef)) {
        return potentialExprRefToAccessor(channelDef.datum);
    } else if (isValueDef(channelDef)) {
        return potentialExprRefToAccessor(channelDef.value);
    } else {
        throw new Error(
            `Invalid channel definition: "${channel}": ${JSON.stringify(
                channelDef
            )}! The channel definition must contain one of the following properties: "field", "datum", "value" or "expr".`
        );
    }
}

/** @param {import("../spec/channel.js").Scalar} value */
export function finiteNumber(value) {
    return Number.isFinite(value) ? /** @type {number} */ (value) : NaN;
}

/**
 * @param {import("../types/encoder.js").Accessor} accessor
 * @returns {accessor is import("../types/encoder.js").ScaleAccessor}
 */
export function isScaleAccessor(accessor) {
    return accessor.scaleChannel !== undefined;
}

/**
 * Identifies an accessor's source independently of channel, predicate, and scale.
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 */
function buildAccessorSourceKey(channelDef) {
    if (isFieldDef(channelDef)) {
        return "field|" + channelDef.field;
    }

    if (isExprDef(channelDef)) {
        return "expr|" + channelDef.expr;
    }

    if (isDatumDef(channelDef)) {
        return "constant|" + stringifyDomainValue(channelDef.datum);
    }

    if (isValueDef(channelDef)) {
        return "constant|" + stringifyDomainValue(channelDef.value);
    }

    throw new Error(
        "Cannot derive an accessor source key from channel definition: " +
            JSON.stringify(channelDef)
    );
}

/**
 * Identifies an accessor's contribution to a resolved domain.
 * @param {import("../types/encoder.js").ScaleAccessor} accessor
 * @param {import("../spec/channel.js").Type} type
 */
export function getAccessorDomainKey(accessor, type) {
    const sourceKey =
        accessor.sourceKey ?? buildAccessorSourceKey(accessor.channelDef);
    return `${type}|${accessor.scaleChannel}|${sourceKey}`;
}

/**
 * @param {import("../spec/channel.js").Scalar | import("../spec/parameter.js").ExprRef} value
 * @returns {string}
 */
function stringifyDomainValue(value) {
    if (isExprRef(value)) {
        return "expr:" + value.expr;
    }

    if (value === undefined) {
        return "undefined";
    }

    return JSON.stringify(value);
}
