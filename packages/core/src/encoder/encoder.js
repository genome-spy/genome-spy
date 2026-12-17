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
 * Channels that are present in encoding but are not direct mark properties.
 * Keep this centralized so metadata channels (for example tooltip) can reuse
 * the same handling path.
 *
 * @param {import("../spec/channel.js").Channel} channel
 * @returns {boolean}
 */
export function isNonMarkPropertyChannel(channel) {
    return (
        channel === "key" ||
        channel === "search" ||
        channel === "tooltip" ||
        channel === "order"
    );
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

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").ValueDef}
 */
export function isValueDef(channelDef) {
    return channelDef && "value" in channelDef;
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").FieldDefBase}
 */
export function isFieldDef(channelDef) {
    return channelDef && "field" in channelDef;
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").DatumDef}
 */
export function isDatumDef(channelDef) {
    return channelDef && "datum" in channelDef;
}

/**
 * Returns true for direct channel definitions that participate in scale
 * resolution. Conditional wrappers must be unwrapped by the caller first.
 *
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").ChannelDefWithScale}
 */
export function isChannelDefWithScale(channelDef) {
    return (
        isFieldDef(channelDef) ||
        isDatumDef(channelDef) ||
        isExprDef(channelDef) ||
        isChromPosDef(channelDef)
    );
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 */
export function findChannelDefWithScale(channelDef) {
    if (isValueDefWithCondition(channelDef)) {
        const condition = channelDef.condition;
        const conditions = Array.isArray(condition) ? condition : [condition];
        return conditions.find((condition) => isChannelDefWithScale(condition));
    } else {
        if (isChannelDefWithScale(channelDef)) {
            return channelDef;
        }
    }
}

/**
 * Returns true when an offset definition creates a discrete nested scale.
 * The scaled definition may be a field, datum, expression, or condition.
 *
 * @param {import("../spec/channel.js").OffsetDef | null | undefined} channelDef
 */
export function isNestedDiscreteOffsetDef(channelDef) {
    const scaleDef = channelDef && findChannelDefWithScale(channelDef);
    return (
        scaleDef != null &&
        scaleDef.type != "quantitative" &&
        scaleDef.scale !== null
    );
}

/**
 * @param {import("../view/unitView.js").default} view
 * @param {import("../spec/channel.js").Channel} channel
 */
export function getChannelDefWithScale(view, channel) {
    const channelDef = view.mark.encoding[channel];
    if (!Array.isArray(channelDef)) {
        const channelDefWithScale = findChannelDefWithScale(channelDef);
        if (channelDefWithScale) {
            return channelDefWithScale;
        }
    } else {
        throw new Error("Not a channel def with scale!");
    }

    throw new Error("Not a channel def with scale!");
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").TypeMixins<import("../spec/channel.js").Type>}
 */
export function isChannelDefWithType(channelDef) {
    return channelDef && "type" in channelDef;
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").ChromPosDef}
 */
export function isChromPosDef(channelDef) {
    return channelDef && "chrom" in channelDef;
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").ExprDef}
 */
export function isExprDef(channelDef) {
    return channelDef && "expr" in channelDef;
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").FieldOrDatumDefWithCondition}
 */
export function isFieldOrDatumDefWithCondition(channelDef) {
    return (
        (isFieldDef(channelDef) || isDatumDef(channelDef)) &&
        "condition" in channelDef
    );
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").ValueDefWithCondition}
 */
export function isValueDefWithCondition(channelDef) {
    return isValueDef(channelDef) && "condition" in channelDef;
}

/**
 * @type {import("../spec/channel.js").PrimaryPositionalChannel[]}
 */
export const primaryPositionalChannels = ["x", "y"];

/**
 * @type {import("../spec/channel.js").SecondaryPositionalChannel[]}
 */
export const secondaryPositionalChannels = ["x2", "y2"];

/**
 * @type {import("../spec/channel.js").OffsetChannel[]}
 */
export const offsetChannels = ["xOffset", "yOffset"];

const ribbonAttachments = /** @type {const} */ ({
    xEnd: "x",
    x2End: "x2",
    yEnd: "y",
    y2End: "y2",
});

export const ribbonEndChannels =
    /** @type {(keyof typeof ribbonAttachments)[]} */ (
        Object.keys(ribbonAttachments)
    );

/** @param {string} channel
 * @returns {channel is import("../spec/channel.js").RibbonEndChannel}
 */
export function isRibbonEndChannel(channel) {
    return Object.hasOwn(ribbonAttachments, channel);
}

/**
 * @type {import("../spec/channel.js").PositionalChannel[]}
 */
export const positionalChannels = [
    ...primaryPositionalChannels,
    ...secondaryPositionalChannels,
    ...ribbonEndChannels,
];

/**
 * @param {import("../spec/channel.js").Channel} channel
 * @returns {channel is import("../spec/channel.js").PrimaryPositionalChannel}
 */
export function isPrimaryPositionalChannel(channel) {
    // @ts-expect-error
    return primaryPositionalChannels.includes(channel);
}

/**
 * @param {import("../spec/channel.js").Channel} channel
 * @returns {channel is import("../spec/channel.js").PositionalChannel}
 */
export function isPositionalChannel(channel) {
    // @ts-expect-error
    return positionalChannels.includes(channel);
}

/**
 * @param {import("../spec/channel.js").Channel} channel
 * @returns {channel is import("../spec/channel.js").OffsetChannel}
 */
export function isOffsetChannel(channel) {
    // @ts-expect-error
    return offsetChannels.includes(channel);
}

/**
 * Returns the public primary offset channel for a positional endpoint.
 * Secondary endpoints share this channel's offset scale.
 *
 * @param {import("../spec/channel.js").PositionalChannel} channel
 * @returns {import("../spec/channel.js").OffsetChannel}
 */
export function getOffsetChannel(channel) {
    return getPrimaryChannel(channel) == "x" ? "xOffset" : "yOffset";
}

/**
 * Returns the offset property matching a positional endpoint.
 *
 * @param {import("../spec/channel.js").PositionalChannel} channel
 * @returns {"xOffset" | "yOffset" | "x2Offset" | "y2Offset"}
 */
export function getOffsetProperty(channel) {
    switch (getAttachmentChannel(channel)) {
        case "x":
            return "xOffset";
        case "y":
            return "yOffset";
        case "x2":
            return "x2Offset";
        case "y2":
            return "y2Offset";
        default:
            throw new Error("Not a positional channel: " + channel);
    }
}

/**
 * Resolves the secondary offset fallback without losing the distinction
 * between an explicit zero and an unspecified property.
 *
 * @template T
 * @param {T} primaryOffset
 * @param {T | undefined} secondaryOffset
 * @param {boolean} secondaryPositionExplicit
 * @returns {T | 0}
 */
export function resolveSecondaryOffset(
    primaryOffset,
    secondaryOffset,
    secondaryPositionExplicit
) {
    return secondaryOffset ?? (secondaryPositionExplicit ? 0 : primaryOffset);
}

/** The attachment selects the scale, even when the second one borrows a different neighbor.
 * @param {import("../spec/channel.js").PositionalChannel} channel
 */
export function getAttachmentChannel(channel) {
    return isRibbonEndChannel(channel) ? ribbonAttachments[channel] : channel;
}

/**
 * Map primary channels to secondarys
 *
 * @type {Partial<Record<import("../spec/channel.js").Channel, import("../spec/channel.js").SecondaryPositionalChannel>>}
 */
export const secondaryChannels = {
    x: "x2",
    y: "y2",
};

/**
 * Map secondary channels to primaries
 *
 * @type {Partial<Record<import("../spec/channel.js").Channel, import("../spec/channel.js").Channel>>}
 */
export const primaryChannels = Object.fromEntries(
    [
        ...Object.entries(secondaryChannels),
        ["x", "xEnd"],
        ["x", "x2End"],
        ["y", "yEnd"],
        ["y", "y2End"],
        ["xOffset", "x2Offset"],
        ["yOffset", "y2Offset"],
    ].map((entry) => [entry[1], entry[0]])
);

/**
 *
 * @param {string} channel
 */
export function isSecondaryChannel(channel) {
    return channel in primaryChannels;
}

/**
 * Return the matching secondary channel or throws if one does not exist.
 *
 * @param {import("../spec/channel.js").Channel} primaryChannel
 */
export function getSecondaryChannel(primaryChannel) {
    const secondary = secondaryChannels[primaryChannel];
    if (secondary) {
        return secondary;
    } else {
        throw new Error(`${primaryChannel} has no secondary channel!`);
    }
}

/**
 * Finds the primary channel for the provided channel, which may be
 * the primary or secondary.
 *
 * @param {import("../spec/channel.js").Channel} channel
 */
export function getPrimaryChannel(channel) {
    return primaryChannels[channel] ?? channel;
}

/**
 * Returns an array that contains the given channel and its secondary channel if one exists.
 *
 * @param {import("../spec/channel.js").Channel} channel
 */
export function getChannelWithSecondarys(channel) {
    return secondaryChannels[channel]
        ? [channel, secondaryChannels[channel]]
        : [channel];
}

/**
 * @param {import("../spec/channel.js").Channel} channel
 */
export function isColorChannel(channel) {
    return ["color", "fill", "stroke"].includes(getPrimaryChannel(channel));
}

/**
 * Returns true if the channel has a discrete range.
 *
 * @param {import("../spec/channel.js").Channel} channel
 */
export function isDiscreteChannel(channel) {
    return ["shape", "direction"].includes(channel);
}

/**
 * @param {import("../spec/channel.js").Channel} channel
 * @returns {channel is import("../spec/channel.js").ChannelWithScale}
 */
export function isChannelWithScale(channel) {
    return (
        isPositionalChannel(channel) ||
        [
            "xOffset",
            "yOffset",
            "x2Offset",
            "y2Offset",
            "color",
            "fill",
            "stroke",
            "opacity",
            "fillOpacity",
            "strokeOpacity",
            "strokeWidth",
            "size",
            "shape",
            "direction",
            "angle",
            "dx",
            "dy",
        ].includes(channel)
    );
}

/**
 * Returns valid discrete values for a discrete channel.
 *
 * @param {import("../spec/channel.js").Channel} channel
 * @returns {any[]}
 */
export function getDiscreteRange(channel) {
    // TODO: This is not easily extendable. Figure out a more dynamic approach.
    switch (channel) {
        case "shape":
            return [
                "circle",
                "square",
                "cross",
                "diamond",
                "triangle-up",
                "triangle-right",
                "triangle-down",
                "triangle-left",
                "tick-up",
                "tick-right",
                "tick-down",
                "tick-left",
                "x",
                "+",
            ];
        case "direction":
            return ["forward", "reverse", "both", "none"];
        default:
    }
}

/** @type {Map<import("../spec/channel.js").Channel, (value: any) => number>} */
const discreteRangeMappers = new Map();

/**
 * @param {import("../spec/channel.js").Channel} channel
 * @returns {function(any):number}
 */
export function getDiscreteRangeMapper(channel) {
    const cached = discreteRangeMappers.get(channel);
    if (cached) return cached;

    if (!isDiscreteChannel(channel)) {
        throw new Error("Not a discrete channel: " + channel);
    }

    const valueMap = new Map(
        getDiscreteRange(channel).map((value, i) => [value, i])
    );

    /** @param {any} value */
    const mapper = (value) => {
        const mapped = valueMap.get(value);
        if (mapped !== undefined) {
            return mapped;
        }
        throw new Error(`Invalid value for "${channel}" channel: ${value}`);
    };
    discreteRangeMappers.set(channel, mapper);
    return mapper;
}
