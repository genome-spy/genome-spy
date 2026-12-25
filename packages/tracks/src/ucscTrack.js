/** @import { BedIntervalsOptions, GenesOptions, SignalOptions } from "./index.js" */

import { bedStrand } from "./bigBed.js";

/**
 * @typedef {({kind:"signal", color?:string, negativeColor?:string} & Pick<SignalOptions, "url"|"domain">)
 * | ({kind:"bedIntervals"} & BedIntervalsOptions)
 * | ({kind:"genes"} & GenesOptions)} Options
 * @typedef {Options & {title:string}} HubPreset
 */

/**
 * Map declarations to the same options a JavaScript author would supply.
 * Keep schema assumptions local to explicitly declared file types.
 * @param {Record<string, string>} fields
 * @param {string | undefined} url
 * @param {string} visibility
 * @returns {{preset: HubPreset, warnings: string[]} | {reason: string}}
 */
export function trackPreset(fields, url, visibility) {
    const [format, count] = (fields.type || "unknown").split(/\s+/);
    if (!url) return { reason: "Missing bigDataUrl" };
    const title = fields.shortLabel;
    /** @type {string[]} */
    const warnings = [];

    // Report presentation and filtering options that would change interpretation.
    for (const key of [
        "itemRgb",
        "useScore",
        "transformFunc",
        "windowingFunction",
        "smoothingWindow",
        "graphType",
        "negateValues",
        "filter",
        "scoreFilter",
    ]) {
        if (fields[key] && fields[key] !== "off")
            warnings.push("Ignored " + key);
    }

    const color = rgb(fields.color);
    if (fields.color && !color) warnings.push("Invalid color");
    const type = format.toLowerCase();
    switch (type) {
        case "bigwig": {
            /** @type {HubPreset} */
            const preset = { kind: "signal", title, url };
            if (color) preset.color = color;
            const negativeColor = rgb(fields.altColor);
            if (fields.altColor && !negativeColor)
                warnings.push("Invalid altColor");
            if (negativeColor) preset.negativeColor = negativeColor;
            if (fields.autoScale === "group")
                warnings.push("Using per-track autoscaling");
            else if (fields.autoScale !== "on" && fields.viewLimits) {
                const domain = signalLimits(fields.viewLimits);
                if (domain) preset.domain = domain;
                else
                    warnings.push("Incompatible viewLimits, using autoscaling");
            } else if (fields.autoScale === "off") {
                warnings.push("No viewLimits, using autoscaling");
            }
            return { preset, warnings };
        }
        case "biggenepred":
            if (visibility === "dense")
                warnings.push("Showing individual transcripts");
            if (color) warnings.push("Using the host gene colors");
            return {
                preset: {
                    kind: "genes",
                    title,
                    url,
                    offsets: "chromStarts",
                    layout:
                        visibility === "squish" || visibility === "dense"
                            ? "squish"
                            : "pack",
                },
                warnings,
            };
        case "bigbed":
        case "bignarrowpeak": {
            const peak = type === "bignarrowpeak";
            const layout =
                visibility === "pack" || visibility === "full"
                    ? "pack"
                    : visibility === "squish"
                      ? "squish"
                      : "dense";
            /** @type {BedIntervalsOptions["color"]} */
            let fill = color;
            if (fields.colorByStrand) {
                const [plus, minus] = fields.colorByStrand
                    .split(/\s+/)
                    .map(rgb);
                if (plus && minus && (peak || Number(count) >= 6)) {
                    // Both BED decoders are supported. Keep hub values out of expressions.
                    fill = {
                        expr: bedStrand,
                        type: "nominal",
                        scale: {
                            domain: [1, -1, 0],
                            range: [plus, minus, color ?? "#888888"],
                        },
                        legend: null,
                    };
                } else warnings.push("Ignored colorByStrand");
            }
            return {
                preset: {
                    kind: "bedIntervals",
                    title,
                    url,
                    layout,
                    ...(fill && { color: fill }),
                    ...(peak
                        ? { summitOffset: "peak" }
                        : Number(count) >= 4 && { label: "name" }),
                },
                warnings,
            };
        }
        default:
            return { reason: "Unsupported track type: " + format };
    }
}

/** @param {string} value */
function rgb(value) {
    if (!/^\d{1,3},\d{1,3},\d{1,3}$/.test(value)) return;
    const channels = value.split(",").map(Number);
    if (channels.some((v) => v > 255)) return;
    return "#" + channels.map((v) => v.toString(16).padStart(2, "0")).join("");
}

/**
 * A bar chart needs a finite, increasing domain that includes zero.
 * @param {string} limits
 * @returns {[number, number] | undefined}
 */
function signalLimits(limits) {
    const parts = limits.split(":");
    if (parts.length !== 2 || parts.some((value) => !value.trim())) return;
    const [min, max] = parts.map(Number);
    if (
        Number.isFinite(min) &&
        Number.isFinite(max) &&
        min <= 0 &&
        max >= 0 &&
        min < max
    )
        return [min, max];
}
