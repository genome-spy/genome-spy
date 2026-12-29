import { LINE_ADVANCE } from "../fonts/textMetrics.js";
import { isExprRef } from "../paramRuntime/exprRef.js";
import { endpointDirection } from "../view/neighborScale.js";
import { inheritSpecOrigin, cloneWithSpecOrigin } from "../utils/specOrigin.js";
import { getSecondaryChannel } from "../encoder/channels.js";
import {
    isValueDef,
    isChannelDefWithScale,
    findChannelDefWithScale,
} from "../encoder/channelDef.js";

/** Resolve once per text geometry update, outside the row loop.
 * @param {import("./mark.js").default} mark
 */
export function getTextLineHeight(mark) {
    const { lineHeight = LINE_ADVANCE } =
        /** @type {import("../spec/mark.js").TextProps} */ (mark.properties);
    const value = isExprRef(lineHeight)
        ? mark.unitView.paramRuntime.evaluateAndGet(lineHeight)
        : lineHeight;
    if (!Number.isFinite(value) || value <= 0) {
        throw new Error("Text lineHeight must be a positive finite number.");
    }
    return value;
}

export const fillAndStrokeChannels = /** @type {const} */ ([
    "fill",
    "stroke",
    "fillOpacity",
    "strokeOpacity",
    "strokeWidth",
]);

// Enumerable symbol survives normalization copies without entering the grammar.
export const GAP_PEER = Symbol("half-open interval peer");

/** @param {import("../spec/channel.js").ChannelDef} def */
export function getGapPeer(def) {
    return /** @type {{[GAP_PEER]?: Channel}} */ (def)?.[GAP_PEER];
}

/** Annotate only explicit scaled intervals; implicit band coverage has no peer.
 * @param {Encoding} encoding
 * @param {import("../spec/channel.js").PrimaryPositionalChannel} channel
 */
export function annotateGapPeers(encoding, channel) {
    const secondary = getSecondaryChannel(channel);
    const primaryDef = findChannelDefWithScale(encoding[channel]);
    const secondaryDef = findChannelDefWithScale(encoding[secondary]);
    if (
        primaryDef &&
        secondaryDef &&
        endpointDirection(encoding, channel) ===
            endpointDirection(encoding, secondary) &&
        ["index", "locus"].includes(primaryDef.type)
    ) {
        setGapPeers(encoding, channel, secondary);
    }
}

/**
 * Each boundary needs its partner to resolve the correct side of an index gap.
 * @param {Encoding} encoding
 * @param {import("../spec/channel.js").PositionalChannel} start
 * @param {import("../spec/channel.js").PositionalChannel} end
 * @param {import("../spec/channel.js").BandMixins} [options]
 */
export function setGapPeers(encoding, start, end, options) {
    for (const channel of [start, end]) {
        const def = encoding[channel];
        Object.assign(encoding, {
            [channel]: inheritSpecOrigin(def, {
                ...def,
                ...options,
                [GAP_PEER]: channel === start ? end : start,
            }),
        });
    }
}

/**
 *
 * @typedef {import("../spec/channel.js").Encoding} Encoding
 * @typedef {import("../spec/channel.js").Channel} Channel
 */

/**
 * Validates that ranged positional channels do not mix a visual-domain primary
 * endpoint with a scaled secondary endpoint.
 *
 * @param {Encoding} encoding
 */
export function validatePositionalEndpointCoordinateSpaces(encoding) {
    for (const channel of /** @type {const} */ (["x", "y"])) {
        const secondaryChannel = getSecondaryChannel(channel);
        const primary = encoding[channel];
        const secondary = encoding[secondaryChannel];

        if (
            primary &&
            secondary &&
            isValueDef(primary) &&
            !findChannelDefWithScale(primary) &&
            findChannelDefWithScale(secondary)
        ) {
            throw new Error(
                `Cannot combine encoding.${channel}.value with scale-backed encoding.${secondaryChannel}. ` +
                    `Use encoding.${channel}.datum for a constant data-domain endpoint, ` +
                    `or use encoding.${secondaryChannel}.value for a visual-domain endpoint.`
            );
        }
    }
}

/**
 * Expands a primary positional channel into a coverage range.
 *
 * Rect-like marks use this to turn a discrete position into band coverage and
 * a quantitative position into a zero-anchored span.
 *
 * @param {Encoding} encoding
 * @param {import("../spec/channel.js").PrimaryPositionalChannel} channel
 * @param {boolean} [offsetDefinesCoverage] Whether an implicit secondary
 * endpoint must share the primary endpoint's band anchor so that the offset
 * scale alone determines the covered subgroup band.
 */
export function fixCoveragePositional(
    encoding,
    channel,
    offsetDefinesCoverage = false
) {
    const secondaryChannel = getSecondaryChannel(channel);
    annotateGapPeers(encoding, channel);

    // Must make copies because the definition may be shared with other views/marks
    let primary =
        encoding[channel] &&
        inheritSpecOrigin(encoding[channel], { ...encoding[channel] });
    let secondary =
        encoding[secondaryChannel] &&
        inheritSpecOrigin(encoding[secondaryChannel], {
            ...encoding[secondaryChannel],
        });

    if (isValueDef(primary) || isValueDef(secondary)) {
        return;
    }

    if (primary) {
        // TODO: fix. May not be a proper type guard.
        if (!isChannelDefWithScale(encoding[channel])) {
            // nop
            return;
        }

        if (!secondary) {
            if (primary.type == "quantitative") {
                // Bar plot, anchor the other end to zero
                secondary = { datum: 0, domainInert: true };
            } else {
                secondary = inheritSpecOrigin(primary, { ...primary });

                // Fill the bands (bar plot / heatmap)
                // We are following the Vega-Lite convention:
                // the band property works differently on rectangular marks, i.e., it adjusts the band coverage.
                const adjustment = (1 - (primary.band ?? 1)) / 2;
                primary.band = 0 + adjustment;
                secondary.band = offsetDefinesCoverage
                    ? primary.band
                    : 1 - adjustment;
            }
        } else if (primary.type != "quantitative") {
            const adjustment = (1 - (primary.band || 1)) / 2;
            primary.band = adjustment;
            if (primary.type === "nominal" || primary.type === "ordinal") {
                secondary.band ??= -adjustment;
            } else {
                secondary.band = -adjustment;
            }
        }
    } else {
        // Nothing specified, fill the whole viewport
        primary = { value: 0 };
        secondary = { value: 1 };
    }

    encoding[channel] = primary;
    encoding[secondaryChannel] = secondary;
}

/**
 * Rewrites explicit ranged text on zero-based half-open coordinate systems to
 * use interval edges instead of default band centers.
 *
 * With only `x`, text stays centered inside one band (`band = 0.5`). When both
 * `x` and `x2` are defined for `index`/`locus`, the pair is interpreted as
 * half-open interval edges, e.g. `[0, 1)`, so both endpoints use `band = 0`.
 *
 * @param {Encoding} encoding
 * @param {import("../spec/channel.js").PrimaryPositionalChannel} channel
 */
export function fixHalfOpenRangedText(encoding, channel) {
    annotateGapPeers(encoding, channel);
    const secondaryChannel = getSecondaryChannel(channel);

    const primary = encoding[channel];
    const secondary = encoding[secondaryChannel];

    if (
        !primary ||
        !secondary ||
        isValueDef(primary) ||
        isValueDef(secondary)
    ) {
        return;
    }

    if (
        !isChannelDefWithScale(primary) ||
        !isChannelDefWithScale(secondary) ||
        !["index", "locus"].includes(primary.type)
    ) {
        return;
    }

    const primaryBand = /** @type {import("../spec/channel.js").BandMixins} */ (
        primary
    ).band;
    const secondaryBand =
        /** @type {import("../spec/channel.js").BandMixins} */ (secondary).band;

    const band = primaryBand ?? secondaryBand ?? 0;

    encoding[channel] = inheritSpecOrigin(primary, { ...primary, band });
    encoding[secondaryChannel] = inheritSpecOrigin(secondary, {
        ...secondary,
        band: secondaryBand ?? band,
    });
}

/**
 *
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @param {import("../spec/channel.js").ChannelWithScale} resolutionChannel
 */
function setResolutionChannel(channelDef, resolutionChannel) {
    const def = findChannelDefWithScale(channelDef);
    if (def) {
        def.resolutionChannel = resolutionChannel;
    }
}

/**
 * Copies the color definition while retaining its scale and source identity.
 * @param {import("../spec/channel.js").Encoding} encoding
 * @param {"fill" | "stroke"} paint
 */
export function applyColorToPaintChannel(encoding, paint) {
    encoding[paint] = cloneWithSpecOrigin(encoding.color);
    setResolutionChannel(encoding[paint], "color");
}

/**
 * @param {import("../spec/channel.js").Encoding} encoding
 * @param {boolean} filled
 */
export function fixFillAndStroke(encoding, filled) {
    if (!encoding.stroke) {
        if (filled) {
            encoding.stroke = { value: null };
        } else {
            applyColorToPaintChannel(encoding, "stroke");
        }
    }

    if (isValueDef(encoding.stroke) && encoding.stroke.value === null) {
        encoding.strokeWidth = { value: 0 };
    }

    if (!encoding.strokeOpacity) {
        encoding.strokeOpacity = cloneWithSpecOrigin(encoding.opacity);
        setResolutionChannel(encoding.strokeOpacity, "opacity");
    }

    if (isValueDef(encoding.fill) && encoding.fill.value === null) {
        encoding.fillOpacity = { value: 0 };
    } else if (!encoding.fill) {
        applyColorToPaintChannel(encoding, "fill");
    }

    if (!encoding.fillOpacity) {
        if (filled) {
            encoding.fillOpacity = cloneWithSpecOrigin(encoding.opacity);
            setResolutionChannel(encoding.fillOpacity, "opacity");
        } else {
            encoding.fillOpacity = { value: 0 };
        }
    }
    delete encoding.color;
    delete encoding.opacity;
    return encoding;
}

/**
 * @param {import("./mark.js").default} mark
 * @param {"x" | "y"} axis
 */
export function isMarkClamped(mark, axis) {
    return mark.properties.clamp === true || mark.properties.clamp === axis;
}
