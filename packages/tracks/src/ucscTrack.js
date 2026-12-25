/** @import { BigBedSchema } from "./inspectBigBed.js" */
/** @import { BedIntervalsOptions, GenesOptions, SignalOptions } from "./index.js" */

import { bedStrand } from "./bigBed.js";

/**
 * @typedef {({kind:"signal", color?:string, negativeColor?:string} & Pick<SignalOptions, "url"|"domain">)
 * | ({kind:"bedIntervals"} & BedIntervalsOptions)
 * | ({kind:"genes"} & GenesOptions)} Options
 * @typedef {Options & {title:string}} HubPreset
 */

const ignoredSettings = [
    "itemRgb",
    "useScore",
    "transformFunc",
    "windowingFunction",
    "smoothingWindow",
    "graphType",
    "negateValues",
    "filter",
    "scoreFilter",
];
const bedKeys = ["color", "colorByStrand", ...ignoredSettings];

/**
 * Keep the inherited settings needed to recompute a provisional preset.
 * For example, strand coloring may have replaced the fixed color.
 * @param {Record<string, string>} fields
 */
export function bedSettings(fields) {
    /** @type {Record<string, string>} */
    const settings = {};
    for (const key of bedKeys) {
        if (fields[key] !== undefined) settings[key] = fields[key];
    }
    return settings;
}

/**
 * Resolve a catalogue entry against its file header. Apply author overrides
 * to the resulting preset before calling the generator.
 * @param {{title:string, type:string, url:string, visibility:string, bed:Record<string,string>}} track
 * @param {BigBedSchema} schema
 */
export function resolveBigBed(track, schema) {
    return trackPreset(
        { ...track.bed, type: track.type, shortLabel: track.title },
        track.url,
        track.visibility,
        schema
    );
}

/**
 * Map declarations to the same options a JavaScript author would supply.
 * Keep schema assumptions local to explicitly declared file types.
 * @param {Record<string, string>} fields
 * @param {string | undefined} url
 * @param {string} visibility
 * @param {BigBedSchema} [schema]
 * @returns {{preset: HubPreset, warnings: string[]} | {reason: string}}
 */
export function trackPreset(fields, url, visibility, schema) {
    const [format] = (fields.type || "unknown").split(/\s+/);
    if (!url) return { reason: "Missing bigDataUrl" };
    const title = fields.shortLabel;
    /** @type {string[]} */
    const warnings = [];

    // Report presentation and filtering options that would change interpretation.
    for (const key of ignoredSettings) {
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
        case "biggenepred": {
            const offsets = schema ? geneOffsets(schema) : "chromStarts";
            if (!offsets)
                return {
                    reason: "Missing required bigGenePred transcript fields",
                };
            if (visibility === "dense")
                warnings.push("Showing individual transcripts");
            if (color) warnings.push("Using the host gene colors");
            return {
                preset: {
                    kind: "genes",
                    title,
                    url,
                    offsets,
                    layout:
                        visibility === "squish" || visibility === "dense"
                            ? "squish"
                            : "pack",
                },
                warnings,
            };
        }
        case "bigbed":
        case "bignarrowpeak": {
            const peak = type === "bignarrowpeak";
            // The marker describes configurability, never extra standard fields.
            const match = /^bigBed(?:\s+([3-9]|1[0-2])(?:\s*[+.])?)?$/i.exec(
                fields.type
            );
            if (!peak && !match)
                return { reason: "Invalid BigBed declaration: " + fields.type };
            const declared = peak ? 6 : Number(match[1] ?? 0);
            const count = schema?.definedFieldCount ?? declared;
            if (declared && count !== declared)
                warnings.push(`Declared BED${declared}, found BED${count}`);
            const columns = schema?.fields;
            const offset = columns?.[9];
            if (
                peak &&
                schema &&
                (count !== 6 || offset?.name !== "peak" || !offset.isNumeric)
            )
                return {
                    reason: "Expected bigNarrowPeak with a numeric peak offset in column 10",
                };
            if (count === 12)
                warnings.push("Showing spans without BED12 blocks");

            const hasName =
                count >= 4 && (!columns || textField(columns[3], "name"));
            if (count >= 4 && !hasName)
                warnings.push("Missing standard name field");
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
                if (
                    plus &&
                    minus &&
                    count >= 6 &&
                    (!columns || textField(columns[5], "strand"))
                ) {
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
                        : hasName && { label: "name" }),
                },
                warnings,
            };
        }
        default:
            return { reason: "Unsupported track type: " + format };
    }
}

/** @param {NonNullable<BigBedSchema["fields"]>[number]} field @param {string} name */
function textField(field, name) {
    return field.name === name && !field.isArray && !field.isNumeric;
}

/** @param {BigBedSchema} schema */
function geneOffsets({ definedFieldCount, fields }) {
    if (definedFieldCount !== 12 || !fields) return;
    const offsets = fields[11].name;
    if (
        textField(fields[3], "name") &&
        textField(fields[5], "strand") &&
        fields[6].name === "thickStart" &&
        fields[6].isNumeric &&
        fields[7].name === "thickEnd" &&
        fields[7].isNumeric &&
        fields[9].name === "blockCount" &&
        fields[9].isNumeric &&
        fields[10].name === "blockSizes" &&
        (offsets === "chromStarts" || offsets === "blockStarts") &&
        [fields[10], fields[11]].every(
            (field) => field.arrayIsNumeric && field.size === "blockCount"
        )
    )
        return offsets;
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
