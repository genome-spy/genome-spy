import {
    isNonMarkPropertyChannel,
    isPositionalChannel,
    getAttachmentChannel,
    isColorChannel,
} from "./channels.js";
import {
    isValueDef,
    isFieldOrDatumDefWithCondition,
    isValueDefWithCondition,
} from "./channelDef.js";
import { normalizeSelectionPredicate } from "../selection/selection.js";
import {
    compileSelectionPredicateTree,
    getSelectionPredicateTreeParams,
    resolveSelectionPredicateTree,
} from "../selection/selectionPredicateTree.js";
import { createAccessor } from "./accessor.js";
import { isExprRef, makeConstantExprRef } from "../paramRuntime/paramUtils.js";
import { color } from "d3-color";
import { annotateSpecError } from "../utils/specError.js";

/**
 * @typedef {(channel: import("../spec/channel.js").ChannelWithScale,
 *   listener: (scale: import("../types/encoder.js").VegaScale) => void) => void} ScaleBinding
 */

/**
 * Creates a host-side predicate for selection-driven conditional encoding.
 * @param {import("../selection/selection.js").SelectionPredicateInfo} info
 * @param {import("../spec/channel.js").Encoding} encoding
 * @param {{ findValue: (param: string) => any, findSelectionCapability?: import("../paramRuntime/viewParamRuntime.js").default["findSelectionCapability"] }} paramRuntime
 * @param {"intersects" | "encloses" | "endpoints"} [hitTestMode="intersects"]
 * @param {(channel: "x" | "x2" | "y" | "y2") => import("../spec/channel.js").Type | undefined} [getType]
 * @param {(channel: import("../spec/channel.js").ChannelWithScale) => import("../types/encoder.js").VegaScale} [getScale]
 * @returns {import("../types/encoder.js").Predicate}
 */
export function createSelectionPredicate(
    info,
    encoding,
    paramRuntime,
    hitTestMode = "intersects",
    getType,
    getScale
) {
    /** @type {import("../selection/selectionPredicateTree.js").ResolvedSelectionPredicate | undefined} */
    let resolved;
    /** @type {((datum: import("../data/dataReadout.js").Datum) => boolean) | undefined} */
    let evaluate;
    const params = getSelectionPredicateTreeParams(info);

    const resolve = () => {
        resolved ??= resolveSelectionPredicateTree(
            info,
            encoding,
            paramRuntime,
            hitTestMode,
            getType,
            getScale
        );
        return resolved;
    };

    if (params.every((name) => paramRuntime.findValue(name))) {
        resolve();
    }

    const predicate = (
        /** @type {import("../data/dataReadout.js").Datum} */ datum
    ) => {
        // A plain parameter may be initialized without a selection value.
        if (params.some((name) => !paramRuntime.findValue(name))) {
            return false;
        }
        evaluate ??= compileSelectionPredicateTree(resolve(), (name) =>
            paramRuntime.findValue(name)
        );
        return evaluate(datum);
    };
    return Object.defineProperty(predicate, "selection", {
        get: resolve,
    });
}

/**
 * Creates ordered conditional branches for a channel definition. The last
 * branch is always the fallback branch.
 *
 * @param {import("../spec/channel.js").Channel} channel
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @param {import("../spec/channel.js").Encoding} encoding
 * @param {Pick<import("../paramRuntime/viewParamRuntime.js").default, "createExpression" | "findValue"> & Partial<Pick<import("../paramRuntime/viewParamRuntime.js").default, "getSpecLocation">>} paramRuntime
 * @param {"intersects" | "encloses" | "endpoints"} [hitTestMode="intersects"]
 * @param {(channel: "x" | "x2" | "y" | "y2") => import("../spec/channel.js").Type | undefined} [getType]
 * @param {(channel: import("../spec/channel.js").ChannelWithScale) => import("../types/encoder.js").VegaScale} [getScale]
 * @returns {import("../types/encoder.js").EncodingBranch[]}
 */
export function createConditionalBranches(
    channel,
    channelDef,
    encoding,
    paramRuntime,
    hitTestMode = "intersects",
    getType,
    getScale
) {
    const conditions =
        isFieldOrDatumDefWithCondition(channelDef) ||
        isValueDefWithCondition(channelDef)
            ? Array.isArray(channelDef.condition)
                ? channelDef.condition
                : [channelDef.condition]
            : [];

    const branchChannelDefs = [...conditions, channelDef];

    /** @type {import("../types/encoder.js").EncodingBranch[]} */
    const branches = branchChannelDefs.map((branchChannelDef, index) => {
        const condition = conditions[index];
        const accessor = createAccessor(
            channel,
            branchChannelDef,
            paramRuntime,
            isPositionalChannel(channel)
                ? getType?.(getAttachmentChannel(channel))
                : undefined
        );

        if (isColorChannel(channel) && isValueDef(branchChannelDef)) {
            const value = branchChannelDef.value;
            // Validate literals only: expressions can depend on domains that
            // are not populated until sources finish loading.
            if (
                value !== null &&
                !isExprRef(value) &&
                (typeof value !== "string" || !color(value))
            ) {
                throw annotateSpecError(
                    new Error("Invalid color: " + JSON.stringify(value)),
                    paramRuntime.getSpecLocation?.(branchChannelDef, ["value"])
                );
            }
        }

        const selectionPredicate = condition
            ? normalizeSelectionPredicate(condition)
            : undefined;
        const predicate = selectionPredicate
            ? createSelectionPredicate(
                  selectionPredicate,
                  encoding,
                  paramRuntime,
                  hitTestMode,
                  getType,
                  getScale
              )
            : makeConstantExprRef(index === branchChannelDefs.length - 1);

        return {
            accessor,
            predicate,
        };
    });

    if (branches.filter((branch) => !branch.accessor.constant).length > 1) {
        throw new Error(
            "Only one accessor can be non-constant. Channel: " + channel
        );
    }

    return branches;
}

/**
 * Creates encoders for direct mark-property channels in an encoding object.
 *
 * @param {import("../view/unitView.js").default} unitView
 * @param {import("../spec/channel.js").Encoding} encoding
 * @returns {Partial<Record<Channel, Encoder>>}
 */
export default function createEncoders(unitView, encoding) {
    /**
     * @typedef {import("../spec/channel.js").Channel} Channel
     * @typedef {import("../types/encoder.js").Encoder} Encoder
     */

    /** @type {Partial<Record<Channel, Encoder>>} */
    const encoders = {};
    const selectionEncoding = unitView.mark.selectionEncoding;

    /**
     * @param {import("../spec/channel.js").ChannelWithScale} channel */
    const scaleSource = (channel) =>
        unitView.getEncodingScaleResolution(channel)?.getScale();

    /** @type {ScaleBinding} */
    const bindScale = (channel, listener) => {
        const resolution = unitView.getEncodingScaleResolution(channel);
        unitView.paramRuntime.operation(
            "encoder scale",
            [resolution.getMappingRef()],
            () => resolution.getScale(),
            listener
        );
    };

    for (const [channel, channelDef] of Object.entries(encoding)) {
        if (!channelDef) {
            continue;
        }

        /** @type {Channel} */
        const typedChannel = /** @type {Channel} */ (channel);
        if (isNonMarkPropertyChannel(typedChannel)) {
            continue;
        }

        const typedChannelDef =
            /** @type {import("../spec/channel.js").ChannelDef} */ (channelDef);
        encoders[typedChannel] = createSimpleOrConditionalEncoder(
            createConditionalBranches(
                typedChannel,
                typedChannelDef,
                selectionEncoding,
                unitView.paramRuntime,
                unitView.mark.defaultHitTestMode,
                (channel) => unitView.getEncodingScaleResolution(channel)?.type,
                scaleSource
            ),
            scaleSource,
            bindScale
        );
    }

    return encoders;
}

/**
 * @param {import("../types/encoder.js").Encoder} encoder
 * @returns {import("../types/encoder.js").Accessor[]}
 */
export function getEncoderAccessors(encoder) {
    return encoder.branches.map((branch) => branch.accessor);
}

/**
 * @param {import("../types/encoder.js").Encoder} encoder
 * @returns {import("../types/encoder.js").Accessor | undefined}
 */
export function getEncoderDataAccessor(encoder) {
    return encoder.branches.find((branch) => !branch.accessor.constant)
        ?.accessor;
}

/**
 * Creates an encoder from ordered branches. The first matching branch wins.
 *
 * @param {import("../types/encoder.js").EncodingBranch[]} branches
 * @param {(channel: import("../spec/channel.js").ChannelWithScale) => import("../types/encoder.js").VegaScale} scaleSource
 * @param {ScaleBinding} [bindScale]
 * @returns {Encoder}
 */
export function createSimpleOrConditionalEncoder(
    branches,
    scaleSource,
    bindScale
) {
    /**
     * @typedef {import("../types/encoder.js").Encoder} Encoder
     * @typedef {import("../data/dataReadout.js").Datum} Datum
     */
    if (branches.length === 1) {
        const encoder = createEncoder(
            branches[0].accessor,
            scaleSource,
            bindScale
        );
        return Object.assign(encoder, {
            branches,
        });
    }

    const predicates = branches.map((branch) => branch.predicate);

    const encoders = branches.map((branch) =>
        createEncoder(branch.accessor, scaleSource, bindScale)
    );

    const encoder = Object.assign(
        (/** @type {Datum} */ datum) => {
            for (let i = 0; i < encoders.length; i++) {
                if (predicates[i](datum)) {
                    return encoders[i](datum);
                }
            }
        },
        {
            constant: false,
            branches,
            channelDef: branches.at(-1).accessor.channelDef,
        }
    );

    return Object.defineProperty(encoder, "scale", {
        enumerable: true,
        get: () => encoders.find((encoder) => encoder.scale)?.scale,
    });
}

/**
 * Wraps a single accessor with optional scale application and encoder metadata.
 *
 * @param {Accessor} accessor
 * @param {(channel: import("../spec/channel.js").ChannelWithScale) => import("../types/encoder.js").VegaScale} scaleSource
 * @param {ScaleBinding} [bindScale]
 * @returns {Encoder}
 */
export function createEncoder(accessor, scaleSource, bindScale) {
    /**
     * @typedef {import("../types/encoder.js").Encoder} Encoder
     * @typedef {import("../types/encoder.js").Accessor} Accessor
     * @typedef {import("../data/dataReadout.js").Datum} Datum
     */

    const { channel, scaleChannel, channelDef } = accessor;

    let scale = accessor.scaleChannel ? scaleSource(scaleChannel) : undefined;

    if (scaleChannel && !scale) {
        throw new Error(
            `Missing scale! "${channel}": ${JSON.stringify(channelDef)}`
        );
    }

    const encoder = Object.assign(
        scale
            ? (/** @type {Datum} */ datum) =>
                  scale(
                      // @ts-ignore Bad d3 types
                      accessor(datum)
                  )
            : (/** @type {Datum} */ datum) => accessor(datum),
        {
            scale,
            constant: accessor.constant,
            branches: [
                {
                    accessor,
                    predicate: makeConstantExprRef(true),
                },
            ],
            channelDef,
        }
    );
    if (scale) {
        bindScale?.(scaleChannel, (replacement) => {
            scale = replacement;
            encoder.scale = replacement;
        });
    }
    return encoder;
}

export * from "./channelDef.js";

export * from "./channels.js";
