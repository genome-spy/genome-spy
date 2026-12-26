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
    "spectrum",
    "useScore",
    "transformFunc",
    "windowingFunction",
    "smoothingWindow",
    "graphType",
    "negateValues",
];
const bedKeys = new Set([
    "color",
    "colorByStrand",
    "itemRgb",
    "labelFields",
    "defaultLabelFields",
    "labelSeparator",
    ...ignoredSettings,
]);

// A list of choices or limits alone does not filter records. Never interpret
// remote text or regular expressions. Report the defaults we cannot apply.
const filterKey =
    /^(?:filter(?:Text|ValuesDefault)?\..+|filter|(?:score|pValue|qValue|signal)Filter)$/;

/** @param {Record<string, string>} fields */
function unappliedFilters(fields) {
    const filters = [];
    for (const key in fields) {
        if (!filterKey.test(key)) continue;
        const value = fields[key];
        if (!value || (key === "filter" && value === "off")) continue;
        if (key.startsWith("filterText.") && value === "*") continue;
        if (
            (key === "scoreFilter" || key === "filter.score") &&
            /^0(?:\.0+)?(?::1000(?:\.0+)?)?$/.test(value)
        )
            continue;
        filters.push(key + " " + value);
    }
    return filters;
}

/**
 * Keep the inherited settings needed to recompute a provisional preset.
 * For example, strand coloring may have replaced the fixed color.
 * @param {Record<string, string>} fields
 */
export function bedSettings(fields) {
    /** @type {Record<string, string>} */
    const settings = {};
    for (const key in fields) {
        if (bedKeys.has(key) || filterKey.test(key))
            settings[key] = fields[key];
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
 * @returns {{preset: HubPreset, warnings: string[], unfiltered?: boolean} | {reason: string}}
 */
export function trackPreset(fields, url, visibility, schema) {
    const [format] = (fields.type || "unknown").split(/\s+/);
    if (!url) return { reason: "Missing bigDataUrl" };
    const title = fields.shortLabel;
    /** @type {string[]} */
    const warnings = [];

    // Report presentation and filtering options that would change interpretation.
    for (const key of ignoredSettings) {
        if (fields[key] && fields[key].toLowerCase() !== "off")
            warnings.push("Ignored " + key);
    }

    const color = rgb(fields.color);
    if (fields.color && !color) warnings.push("Invalid color");
    const type = format.toLowerCase();
    const filters = type === "bigwig" ? [] : unappliedFilters(fields);
    if (filters.length)
        warnings.push("Filters omitted · " + filters.join(", "));
    if (visibility === "full" && type !== "bigwig")
        warnings.push("Using packed lanes for full visibility");

    const label =
        type === "bigwig" ? undefined : hubLabel(fields, schema, warnings);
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
            const offsets = schema ? blockOffsets(schema) : "chromStarts";
            if (
                !offsets ||
                (schema &&
                    (!hasThickRange(schema) ||
                        !textField(schema.fields[3], "name") ||
                        !textField(schema.fields[5], "strand")))
            )
                return {
                    reason: "Missing required bigGenePred transcript fields",
                };
            if (visibility === "dense")
                warnings.push("Showing individual transcripts");
            if (color || fields.itemRgb?.toLowerCase() === "on")
                warnings.push("Using the host gene colors");
            return {
                preset: {
                    kind: "genes",
                    title,
                    url,
                    offsets,
                    ...(label !== undefined && { label }),
                    layout:
                        visibility === "squish" || visibility === "dense"
                            ? "squish"
                            : "pack",
                },
                warnings,
                ...(filters.length && { unfiltered: true }),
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
            // Only a checked file can select geometry. In particular, a
            // gappedPeak label or a BED12 declaration alone is insufficient.
            const blocks = schema && blockOffsets(schema);
            const thick = schema && hasThickRange(schema);
            if (count === 12 && !blocks) {
                if (schema)
                    return {
                        reason: "BED12 requires paired blockSizes and blockStarts or chromStarts arrays",
                    };
                warnings.push("Inspect the file to resolve BED12 blocks");
            }
            if (schema && count >= 8 && !thick)
                warnings.push("Missing numeric thickStart or thickEnd");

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
            const fill = intervalColor(fields, color, count, columns, warnings);
            return {
                preset: {
                    kind: "bedIntervals",
                    title,
                    url,
                    layout,
                    ...(blocks && { blocks }),
                    ...(thick && { thick }),
                    ...(fill && { color: fill }),
                    ...(peak && { summitOffset: "peak" }),
                    ...(label !== undefined
                        ? { label }
                        : !peak && hasName && { label: "name" }),
                },
                warnings,
                ...(filters.length && { unfiltered: true }),
            };
        }
        default:
            return { reason: "Unsupported track type: " + format };
    }
}

/**
 * UCSC lists the available fields in display order. Defaults select a
 * subset of that list, even when they are listed in a different order.
 * @param {Record<string, string>} settings
 * @param {BigBedSchema | undefined} schema
 * @param {string[]} warnings
 * @returns {BedIntervalsOptions["label"]}
 */
function hubLabel(
    { labelFields, defaultLabelFields, labelSeparator },
    schema,
    warnings
) {
    if (!labelFields) return undefined;
    if (labelFields === "none" || defaultLabelFields === "none") return null;
    // Do not infer custom fields from the trackDb declaration alone.
    if (!schema) return null;

    // Without AutoSQL the reader only guarantees these positional names.
    const columns =
        schema.fields ??
        ["chrom", "chromStart", "chromEnd", "name", "score"]
            .slice(0, schema.definedFieldCount)
            .map((name) => ({
                name,
                isArray: false,
                isNumeric: name !== "chrom" && name !== "name",
            }));
    const choices = new Set(labelFields.split(/\s*,\s*/));
    const defaults = defaultLabelFields?.split(/\s*,\s*/);
    for (const name of defaults ?? []) {
        if (!choices.has(name))
            warnings.push("Unknown default label field: " + name);
    }

    const selected = [];
    for (const name of choices) {
        const field = columns.find((field) => field.name === name);
        if (!field || field.isArray) {
            warnings.push("Unavailable label field: " + name);
        } else if (defaults ? defaults.includes(name) : !selected.length) {
            selected.push(field);
        }
    }

    if (!selected.length) return null;
    const [first] = selected;
    // The BED reader may decode strand as a number even for a char column.
    if (selected.length === 1 && !first.isNumeric && first.name !== "strand")
        return first.name;

    const separator = (labelSeparator ?? "/").replace(/^"(.*)"$/, "$1");
    return joinLabelFields(selected, selected.length === 1 ? "" : separator);
}

/**
 * Prefix each present value, then remove the first separator. This skips
 * missing parts without growing the expression quadratically. Quote both
 * field names and separators because they come from remote files.
 * @param {{ name: string }[]} fields
 * @param {string} separator
 */
function joinLabelFields(fields, separator) {
    const parts = fields.map(({ name }) => {
        const field = `datum[${JSON.stringify(name)}]`;
        return `(isValid(${field}) && ${field} !== '' && ${field} !== '.' ? ${JSON.stringify(separator)} + ${field} : '')`;
    });
    const text = parts.join(" + ");
    return { expr: separator ? `slice(${text}, ${separator.length})` : text };
}

/**
 * The hub controls when file colors apply. The schema controls whether
 * Core exposes a usable ninth field. BED6+ extras have no standard RGB role.
 * @param {Record<string, string>} settings
 * @param {string | undefined} color Validated fixed color.
 * @param {number} count Standard BED columns.
 * @param {BigBedSchema["fields"] | undefined} columns Undefined before inspection.
 * @param {string[]} warnings
 * @returns {BedIntervalsOptions["color"]}
 */
function intervalColor(settings, color, count, columns, warnings) {
    const itemRgb = settings.itemRgb?.toLowerCase();
    const byStrand = settings.colorByStrand;
    const field = columns?.[8];
    const automatic = itemRgb === undefined && !color && !byStrand;
    if (itemRgb === "on" || automatic) {
        // Only these scalar names preserve RGB triples on both BigBed paths.
        if (
            count >= 9 &&
            field &&
            !field.isArray &&
            /^(reserved|itemRgb)$/i.test(field.name)
        ) {
            if (byStrand)
                warnings.push("Using itemRgb instead of colorByStrand");
            return {
                expr: `bedColor(datum.${field.name}, '${color ?? "#000000"}')`,
                scale: null,
            };
        }
        if (itemRgb === "on" || (count >= 9 && columns !== undefined)) {
            warnings.push(
                columns === undefined
                    ? "Inspect the file to resolve itemRgb"
                    : "No confirmed BED item color in column 9"
            );
        }
    } else if (itemRgb !== undefined && itemRgb !== "off") {
        warnings.push("Invalid itemRgb setting");
    }

    if (byStrand) {
        const [plus, minus] = byStrand.split(/\s+/).map(rgb);
        if (
            plus &&
            minus &&
            count >= 6 &&
            (!columns || textField(columns[5], "strand"))
        ) {
            return {
                expr: bedStrand,
                type: "nominal",
                scale: {
                    domain: [1, -1, 0],
                    range: [plus, minus, color ?? "#888888"],
                },
                legend: null,
            };
        }
        warnings.push("Ignored colorByStrand");
    }

    return color ?? (itemRgb === "off" && count >= 9 ? "#000000" : undefined);
}

/** @param {NonNullable<BigBedSchema["fields"]>[number]} field @param {string} name */
function textField(field, name) {
    return field.name === name && !field.isArray && !field.isNumeric;
}

/** @param {BigBedSchema} schema */
function hasThickRange({ definedFieldCount, fields }) {
    return (
        definedFieldCount >= 8 &&
        !!fields &&
        fields[6].name === "thickStart" &&
        fields[6].isNumeric &&
        fields[7].name === "thickEnd" &&
        fields[7].isNumeric
    );
}

/** @param {BigBedSchema} schema */
function blockOffsets({ definedFieldCount, fields }) {
    if (definedFieldCount !== 12 || !fields) return;
    const offsets = fields[11].name;
    if (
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
