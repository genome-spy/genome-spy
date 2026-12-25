import { inheritSpecOrigin } from "../utils/specOrigin.js";
import Mark from "./mark.js";
import { applyColorToPaintChannel } from "./markUtils.js";
import { isChannelDefWithScale } from "../encoder/channelDef.js";
import { fixRuleLikeEncoding } from "./ruleLikeEncoding.js";

const HORIZONTAL = "horizontal";
const VERTICAL = "vertical";

/**
 * @extends {Mark<import("../spec/mark.js").RuleProps | import("../spec/mark.js").TickProps>}
 */
export default class RuleMark extends Mark {
    /** @returns {import("../spec/channel.js").Channel[]} */
    getSupportedChannels() {
        return [
            ...super.getSupportedChannels(),
            "x2",
            "y2",
            "x2Offset",
            "y2Offset",
            "size",
            ...(this.getType() == "rule"
                ? /** @type {const} */ ([
                      "fill",
                      "fillOpacity",
                      "stroke",
                      "strokeWidth",
                      "strokeOpacity",
                  ])
                : []),
        ];
    }

    /**
     * @param {import("../spec/channel.js").Encoding} encoding
     * @returns {import("../spec/channel.js").Encoding}
     */
    fixEncoding(encoding) {
        if (this.getType() == "tick") {
            this.fixTickEncoding(encoding);
            applyColorToPaintChannel(encoding, "fill");
        } else {
            fixRuleLikeEncoding(encoding, "rule");
            const filled = /** @type {import("../spec/mark.js").RuleProps} */ (
                this.properties
            ).filled;
            if (!encoding.fill) {
                if (filled) applyColorToPaintChannel(encoding, "fill");
                else encoding.fill = { value: null };
            }
            if (!encoding.stroke && !filled) {
                applyColorToPaintChannel(encoding, "stroke");
            }
            encoding.stroke ??= { value: null };
            if (
                "value" in encoding.stroke &&
                encoding.stroke.value === null &&
                !("condition" in encoding.stroke)
            ) {
                encoding.strokeWidth = { value: 0 };
            }
        }
        delete encoding.color;
        return encoding;
    }

    /**
     * @param {import("../spec/channel.js").Encoding} encoding
     * @returns {import("../spec/channel.js").Encoding}
     */
    fixTickEncoding(encoding) {
        const props = /** @type {import("../spec/mark.js").TickProps} */ (
            this.properties
        );

        encoding.x ??= { value: 0.5 };
        encoding.y ??= { value: 0.5 };
        encoding.size = { value: props.thickness };

        const orient = props.orient ?? inferTickOrient(encoding);
        if (!orient) {
            throw new Error(
                "Cannot infer tick orientation from the encoding. Specify the tick mark's orient explicitly."
            );
        }

        applyTickSpan(encoding, orient);
        return encoding;
    }
}

/**
 * @param {import("../spec/channel.js").Encoding} encoding
 * @returns {"vertical" | "horizontal" | undefined}
 */
function inferTickOrient(encoding) {
    if (!encoding.y) {
        return VERTICAL;
    } else if (!encoding.x) {
        return HORIZONTAL;
    }

    const xCategorical = isCategoricalChannelDef(encoding.x);
    const yCategorical = isCategoricalChannelDef(encoding.y);
    if (!xCategorical && yCategorical) {
        return VERTICAL;
    } else if (xCategorical && !yCategorical) {
        return HORIZONTAL;
    } else {
        return undefined;
    }
}

/**
 * @param {import("../spec/channel.js").Encoding} encoding
 * @param {"vertical" | "horizontal"} orient
 */
function applyTickSpan(encoding, orient) {
    if (orient == VERTICAL) {
        encoding.x2 = encoding.x;
        if (isTickSpanChannelDef(encoding.y)) {
            [encoding.y, encoding.y2] = createBandCoverage(encoding.y);
        } else {
            encoding.y = { value: 0 };
            encoding.y2 = { value: 1 };
        }
    } else {
        encoding.y2 = encoding.y;
        if (isTickSpanChannelDef(encoding.x)) {
            [encoding.x, encoding.x2] = createBandCoverage(encoding.x);
        } else {
            encoding.x = { value: 0 };
            encoding.x2 = { value: 1 };
        }
    }
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 */
function isCategoricalChannelDef(channelDef) {
    return (
        isChannelDefWithScale(channelDef) &&
        (channelDef.type == "ordinal" || channelDef.type == "nominal")
    );
}

/**
 * Index and locus bands can determine the span without implying an orientation.
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @returns {channelDef is import("../spec/channel.js").ChannelDefWithScale}
 */
function isTickSpanChannelDef(channelDef) {
    return (
        isCategoricalChannelDef(channelDef) ||
        (isChannelDefWithScale(channelDef) &&
            (channelDef.type == "index" || channelDef.type == "locus"))
    );
}

/** @param {import("../spec/channel.js").ChannelDefWithScale} channelDef @param {number} band */
function withBand(channelDef, band) {
    return /** @type {import("../spec/channel.js").ChannelDefWithScale} */ (
        inheritSpecOrigin(channelDef, {
            ...channelDef,
            band,
        })
    );
}

/** @param {import("../spec/channel.js").ChannelDefWithScale} channelDef */
function createBandCoverage(channelDef) {
    const band = /** @type {import("../spec/channel.js").BandMixins} */ (
        channelDef
    ).band;
    const adjustment = (1 - (band ?? 1)) / 2;
    return [
        withBand(channelDef, adjustment),
        withBand(channelDef, 1 - adjustment),
    ];
}
