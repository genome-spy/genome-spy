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
        channel === "retain" ||
        channel === "search" ||
        channel === "tooltip" ||
        channel === "order"
    );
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
