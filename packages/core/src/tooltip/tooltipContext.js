/**
 * @typedef {import("./tooltipHandler.js").TooltipContext} TooltipContext
 * @typedef {import("./tooltipHandler.js").TooltipGenomicDisplayMode} TooltipGenomicDisplayMode
 * @typedef {import("./tooltipHandler.js").TooltipRow} TooltipRow
 * @typedef {import("./tooltipHandler.js").TooltipHandlerParams} TooltipHandlerParams
 */

import {
    copyInteractionDatum,
    getPublicFields,
    projectDatum,
} from "../data/copyDatum.js";
import { isColorChannel } from "../encoder/channels.js";
import { asArray } from "../utils/arrayUtils.js";
import { splitAccessPath } from "vega-util";
import {
    getEncoderDataAccessor,
    isFieldDef,
    isExprDef,
} from "../encoder/encoder.js";
import { getConfiguredTooltipRows } from "./configuredTooltipRows.js";
import { flattenDatumRows } from "./flattenDatumRows.js";

/** @type {Record<"x" | "y", "x2" | "y2">} */
const SECONDARY_AXIS = {
    x: "x2",
    y: "y2",
};

/** @type {Set<string>} */
const GENOMIC_MODES = new Set([
    "auto",
    "locus",
    "interval",
    "endpoints",
    "disabled",
]);

/** @type {WeakMap<object, Map<string, {groupId: string, chrom: string, pos: string, offset: number, channel: "x" | "y", ambiguous: boolean}>>} */
const linearizationMappingCache = new WeakMap();

/**
 * Match direct fields only. An expression can read a field and produce a
 * completely different domain value.
 * @param {import("../marks/mark.js").default} mark
 * @param {TooltipRow[]} rows
 * @param {boolean} configured
 */
function labelRows(mark, rows, configured) {
    for (const row of rows) {
        if (row.formatted || (configured && !row.sourceField)) continue;
        const field = row.sourceField
            ? splitAccessPath(row.sourceField).join(".")
            : row.key;
        let label;
        for (const encoder of Object.values(mark.encoders)) {
            if (!encoder?.scale) continue;
            const accessor = getEncoderDataAccessor(encoder);
            if (
                !accessor?.scaleChannel ||
                !isFieldDef(accessor.channelDef) ||
                splitAccessPath(accessor.channelDef.field).join(".") !== field
            )
                continue;
            const candidate = mark.unitView
                .getEncodingScaleResolution(accessor.scaleChannel)
                .labels?.get(row.value);
            if (candidate === undefined) continue;
            if (label !== undefined && label !== candidate) {
                label = undefined;
                break;
            }
            label = candidate;
        }
        if (label !== undefined) {
            row.value = label;
            row.formatted = true;
        }
    }
    return rows;
}

/**
 * Only derive a default row when all inputs of the expression are public.
 * @param {import("../marks/mark.js").default} mark
 * @param {Record<string, any>} visible
 * @param {Record<string, any>} datum
 */
function defaultRows(mark, visible, datum) {
    const rows = labelRows(mark, flattenDatumRows(visible), false);
    for (const encoder of Object.values(mark.encoders)) {
        if (!encoder?.scale) continue;
        const accessor = getEncoderDataAccessor(encoder);
        if (!accessor?.scaleChannel || !isExprDef(accessor.channelDef))
            continue;
        const { datumRoots, scaleChannel, channelDef } = accessor;
        const labels =
            mark.unitView.getEncodingScaleResolution(scaleChannel).labels;
        if (
            !labels ||
            encoder.branches.find((branch) => branch.predicate(datum))
                ?.accessor !== accessor ||
            datumRoots === "*" ||
            !Array.from(datumRoots).every(
                (root) => !root.startsWith("_") && Object.hasOwn(visible, root)
            )
        )
            continue;

        const value = labels.get(accessor(visible));
        if (value !== undefined)
            rows.push({
                key: channelDef.title ?? scaleChannel,
                value,
                formatted: true,
            });
    }
    return rows;
}

/**
 * Creates a stable context object for tooltip handlers.
 *
 * @param {Record<string, any>} datum
 * @param {import("../marks/mark.js").default} mark
 * @param {import("./tooltipHandler.js").TooltipHandlerParams} [params]
 * @param {import("../spec/channel.js").Scalar[]} [facetId]
 * @param {Record<string, any>} [visible] Public fields for default rows.
 * @returns {TooltipContext}
 */
export default function createTooltipContext(
    datum,
    mark,
    params,
    facetId,
    visible = datum
) {
    const mappingByLinearizedField = getLinearizationMappings(mark);
    const tooltipRows = getConfiguredTooltipRows(datum, mark);

    const xGenomic = buildGenomicRowsForAxis(
        "x",
        datum,
        mark,
        mappingByLinearizedField,
        getConfiguredMode(params, "x")
    );
    const yGenomic = buildGenomicRowsForAxis(
        "y",
        datum,
        mark,
        mappingByLinearizedField,
        getConfiguredMode(params, "y")
    );

    const useAxisPrefixes =
        xGenomic.rows.length > 0 && yGenomic.rows.length > 0;

    /** @type {TooltipRow[]} */
    const genomicRows = [
        ...(useAxisPrefixes
            ? prefixGenomicRows("x", xGenomic.rows)
            : xGenomic.rows),
        ...(useAxisPrefixes
            ? prefixGenomicRows("y", yGenomic.rows)
            : yGenomic.rows),
    ];

    /** @type {Set<string>} */
    const hiddenRowKeys = new Set();
    for (const axisGenomic of [xGenomic, yGenomic]) {
        for (const field of axisGenomic.usedLinearizedFields) {
            const mapping = mappingByLinearizedField.get(field);
            if (!mapping || mapping.ambiguous) {
                continue;
            }

            const raw =
                mark.unitView.context.publicFieldPolicy === "named"
                    ? datum
                    : visible;
            if (verifyLinearizationMapping(raw, field, mapping, mark)) {
                if (!mapping.chrom.startsWith("_"))
                    hiddenRowKeys.add(mapping.chrom);
                if (!mapping.pos.startsWith("_"))
                    hiddenRowKeys.add(mapping.pos);
            }
        }
    }

    return {
        facetId: facetId?.slice(),
        tooltipRows: tooltipRows && labelRows(mark, tooltipRows, true),
        hiddenRowKeys: [...hiddenRowKeys],
        genomicRows,
        flattenDatumRows: () => defaultRows(mark, visible, datum),
        formatGenomicLocus: (axis, continuousPos) =>
            formatGenomicLocus(mark, axis, continuousPos),
        formatGenomicInterval: (axis, interval) =>
            formatGenomicInterval(mark, axis, interval),
    };
}

/**
 * @param {import("../types/viewContext.js").Hover} hover
 * @param {TooltipHandlerParams} [params]
 */
export function createPickedTooltip(
    { datum, mark, facetId, cellIndex },
    params
) {
    const cell =
        cellIndex === undefined
            ? undefined
            : mark.getCellTooltipData(datum, cellIndex);
    const internal = cell?.datum ?? datum;
    const policy = getPublicFields(mark.unitView);
    const fields = cell && datum.fields;
    const visible = copyInteractionDatum(internal, policy, fields);
    const tooltipPolicy = getPublicFields(mark.unitView, true);
    const rows =
        tooltipPolicy === policy
            ? visible
            : projectDatum(visible, tooltipPolicy, fields);
    const context = cell
        ? createCellTooltipContext(cell, mark, params, facetId, rows)
        : createTooltipContext(internal, mark, params, facetId, rows);

    // A selection predicate may need the private picking ID. Keep the
    // colors with the context so custom handlers can copy it safely.
    const colors = new Map();
    for (const [channel, encoder] of Object.entries(mark.encoders)) {
        if (
            isColorChannel(channel) &&
            encoder &&
            getEncoderDataAccessor(encoder)?.fields.length
        )
            colors.set(channel, encoder(internal));
    }
    context.swatches = colors;
    return { datum: visible, context };
}

/**
 * @param {import("../marks/mark.js").CellTooltipData} cell
 * @param {import("../marks/mark.js").default} mark
 * @param {TooltipHandlerParams} [params]
 * @param {import("../spec/channel.js").Scalar[]} [facetId]
 * @param {Record<string, any>} [visible]
 * @returns {TooltipContext}
 */
function createCellTooltipContext(
    { datum, cell, axes, scaleAxis },
    mark,
    params,
    facetId,
    visible = datum
) {
    /** @type {TooltipRow[]} */
    const indexRows = [];
    const tooltipRows = getConfiguredTooltipRows(datum, mark);
    /** @type {TooltipRow[]} */
    const genomicRows = [];
    for (const { axis, start, end } of axes) {
        const label = axis === "x" ? "Column" : "Row";
        const coordinateAxis = scaleAxis(axis);

        if (mark.encoders[coordinateAxis]?.scale?.type === "index") {
            const channel = mark.encoding[axis];
            const title = channel && "title" in channel ? channel.title : null;
            indexRows.push({ key: title || label, value: start });
            continue;
        }

        if (!getGenome(mark, coordinateAxis)) continue;
        const mode = getConfiguredMode(params, axis);
        if (mode === "disabled") continue;
        const format = (/** @type {number} */ position) =>
            formatGenomicLocus(mark, coordinateAxis, position);
        if (mode === "endpoints") {
            genomicRows.push(
                { key: label + " start", value: format(start) },
                { key: label + " end", value: format(end) }
            );
        } else {
            genomicRows.push({
                key: label,
                value:
                    mode === "locus"
                        ? format(start)
                        : formatGenomicInterval(mark, coordinateAxis, [
                              start,
                              end,
                          ]),
            });
        }
    }

    return {
        facetId: facetId?.slice(),
        rasterCell: cell,
        tooltipRows: tooltipRows && labelRows(mark, tooltipRows, true),
        genomicRows,
        flattenDatumRows: () => [
            ...indexRows,
            ...defaultRows(mark, visible, datum),
        ],
        formatGenomicLocus: (axis, position) =>
            formatGenomicLocus(mark, scaleAxis(axis), position),
        formatGenomicInterval: (axis, interval) =>
            formatGenomicInterval(mark, scaleAxis(axis), interval),
    };
}

/**
 * @param {import("../marks/mark.js").default} mark
 * @returns {Map<string, {groupId: string, chrom: string, pos: string, offset: number, channel: "x" | "y", ambiguous: boolean}>}
 */
export function getLinearizationMappings(mark) {
    const cached = linearizationMappingCache.get(mark);
    if (cached) {
        return cached;
    }

    const collected = collectLinearizationMappings(mark);
    linearizationMappingCache.set(mark, collected);
    return collected;
}

/**
 * @param {"x" | "y"} axis
 * @param {TooltipRow[]} rows
 * @returns {TooltipRow[]}
 */
function prefixGenomicRows(axis, rows) {
    const axisPrefix = axis.toUpperCase() + " ";
    return rows.map((row) => ({
        key: axisPrefix + row.key,
        value: row.value,
    }));
}

/**
 * @param {"x" | "y"} axis
 * @param {Record<string, any>} datum
 * @param {import("../marks/mark.js").default} mark
 * @param {Map<string, {groupId: string, chrom: string, pos: string, offset: number, channel: "x" | "y", ambiguous: boolean}>} mappingByLinearizedField
 * @param {TooltipGenomicDisplayMode} mode
 * @returns {{ rows: TooltipRow[], usedLinearizedFields: Set<string> }}
 */
function buildGenomicRowsForAxis(
    axis,
    datum,
    mark,
    mappingByLinearizedField,
    mode
) {
    /** @type {TooltipRow[]} */
    const rows = [];
    /** @type {Set<string>} */
    const usedLinearizedFields = new Set();
    const result = { rows, usedLinearizedFields };
    if (mode === "disabled") return result;

    const secondAxis = SECONDARY_AXIS[axis];
    if (mark.encoders?.[`${axis}End`]) {
        for (const start of [axis, secondAxis]) {
            const end = /** @type {const} */ (`${start}End`);
            const first = readLocusCoordinate(mark, start, datum, true);
            const last = readLocusCoordinate(mark, end, datum, true);
            if (!first || !last) continue;
            if (first.field) usedLinearizedFields.add(first.field);
            if (last.field) usedLinearizedFields.add(last.field);
            const genome = getGenome(mark, start);
            const a = first.value,
                b = last.value;
            rows.push({
                key: start === axis ? "Source" : "Target",
                value:
                    a === b
                        ? genome.formatLocus(a)
                        : genome.formatInterval([
                              Math.min(a, b),
                              Math.max(a, b),
                          ]) + (a > b ? " ←" : " →"),
            });
        }
        return result;
    }
    const secondScale = mark.encoders?.[secondAxis]?.scale;
    const separate = secondScale && mark.encoders[axis]?.scale !== secondScale;
    const primary = readLocusCoordinate(mark, axis, datum);
    if (!primary && !separate) return result;

    const secondary = readLocusCoordinate(mark, secondAxis, datum);
    if (primary?.field) usedLinearizedFields.add(primary.field);
    if (secondary?.field) usedLinearizedFields.add(secondary.field);

    if (mode === "auto" && !separate) {
        mode = resolveAutoMode(primary, secondary, mappingByLinearizedField);
    }

    if (separate || (mode === "endpoints" && secondary)) {
        // Separate scales may use different genomes. Keep their channel order
        // even when only the second endpoint is genomic.
        const points = separate
            ? [primary, secondary]
            : orderEndpointsByFieldHints(
                  primary,
                  secondary,
                  mappingByLinearizedField
              );
        for (const [index, point] of points.entries()) {
            if (!point) continue;
            const channel = index === 0 ? axis : secondAxis;
            rows.push({
                key: "Endpoint " + (index + 1),
                value:
                    formatGenomicLocus(mark, channel, point.value) ??
                    String(point.value),
            });
        }
    } else if (mode === "interval" && secondary) {
        rows.push({
            key: "Interval",
            value:
                formatGenomicInterval(mark, axis, [
                    primary.value,
                    secondary.value,
                ]) ?? primary.value + " - " + secondary.value,
        });
    } else {
        rows.push({
            key: "Coordinate",
            value:
                formatGenomicLocus(mark, axis, primary.value) ??
                String(primary.value),
        });
    }
    return result;
}

/**
 * @param {{ value: number, field?: string }} primary
 * @param {{ value: number, field?: string } | undefined} secondary
 * @param {Map<string, {groupId: string, chrom: string, pos: string, offset: number, channel: "x" | "y", ambiguous: boolean}>} mappingByLinearizedField
 * @returns {TooltipGenomicDisplayMode}
 */
function resolveAutoMode(primary, secondary, mappingByLinearizedField) {
    if (!secondary) {
        return "locus";
    }

    if (primary.value === secondary.value) {
        return "locus";
    }

    const primaryGroup = getMappingGroup(
        primary.field,
        mappingByLinearizedField
    );
    const secondaryGroup = getMappingGroup(
        secondary.field,
        mappingByLinearizedField
    );

    if (primaryGroup && secondaryGroup && primaryGroup !== secondaryGroup) {
        return "endpoints";
    }

    // Default to interval when grouping cannot be inferred.
    return "interval";
}

/**
 * @param {string | undefined} field
 * @param {Map<string, {groupId: string, chrom: string, pos: string, offset: number, channel: "x" | "y", ambiguous: boolean}>} mappingByLinearizedField
 */
function getMappingGroup(field, mappingByLinearizedField) {
    const mapping = field ? mappingByLinearizedField.get(field) : undefined;
    return mapping && !mapping.ambiguous ? mapping.groupId : undefined;
}

/**
 * Heuristically preserves endpoint numbering from source fields. If one
 * endpoint is recognized as "2" (or the other as "1"), swap display order.
 *
 * @param {{ value: number, field?: string }} primary
 * @param {{ value: number, field?: string }} secondary
 * @param {Map<string, {groupId: string, chrom: string, pos: string, offset: number, channel: "x" | "y", ambiguous: boolean}>} mappingByLinearizedField
 */
function orderEndpointsByFieldHints(
    primary,
    secondary,
    mappingByLinearizedField
) {
    const firstHint = inferEndpointOrdinal(
        primary.field,
        mappingByLinearizedField
    );
    const secondHint = inferEndpointOrdinal(
        secondary.field,
        mappingByLinearizedField
    );

    if (firstHint === 2 && secondHint !== 2) {
        return [secondary, primary];
    }

    if (secondHint === 1 && firstHint !== 1) {
        return [secondary, primary];
    }

    if (firstHint === 2 && secondHint === 1) {
        return [secondary, primary];
    }

    return [primary, secondary];
}

/**
 * @param {string | undefined} linearizedField
 * @param {Map<string, {groupId: string, chrom: string, pos: string, offset: number, channel: "x" | "y", ambiguous: boolean}>} mappingByLinearizedField
 * @returns {1 | 2 | undefined}
 */
function inferEndpointOrdinal(linearizedField, mappingByLinearizedField) {
    const mapping = linearizedField
        ? mappingByLinearizedField.get(linearizedField)
        : undefined;
    /** @type {(string | undefined)[]} */
    const candidates = [mapping?.pos, mapping?.chrom, linearizedField];

    /** @type {1 | 2 | undefined} */
    let ordinal;
    for (const candidate of candidates) {
        const detected = detectEndpointOrdinal(candidate);
        if (detected === undefined) {
            continue;
        }
        if (ordinal === undefined) {
            ordinal = detected;
        } else if (ordinal !== detected) {
            return undefined;
        }
    }

    return ordinal;
}

/**
 * @param {string | undefined} fieldName
 * @returns {1 | 2 | undefined}
 */
function detectEndpointOrdinal(fieldName) {
    if (!fieldName) {
        return undefined;
    }

    const normalized = fieldName.toLowerCase();

    const trailing = normalized.match(/(?:^|[^0-9])(1|2)$/);
    if (trailing) {
        return trailing[1] === "1" ? 1 : 2;
    }

    const word = normalized.match(/(?:^|[_-])(first|second)(?:[_-]|$)/);
    if (word) {
        return word[1] === "first" ? 1 : 2;
    }

    return undefined;
}

/**
 * @param {import("../marks/mark.js").default} mark
 * @param {import("../spec/channel.js").PositionalChannel} channel
 * @param {Record<string, any>} datum
 * @param {boolean} [includeConstant] A fixed ribbon boundary still defines its interval.
 * @returns {{ value: number, field?: string } | undefined}
 */
function readLocusCoordinate(mark, channel, datum, includeConstant = false) {
    const encoder = mark.encoders?.[channel];
    if (encoder?.scale?.type !== "locus") {
        return;
    }

    const accessor = includeConstant
        ? encoder.branches[0].accessor
        : getEncoderDataAccessor(encoder);
    if (!accessor) {
        return;
    }

    const value = +accessor(datum);
    if (!Number.isFinite(value)) {
        return;
    }

    return {
        value,
        field: accessor.fields?.length === 1 ? accessor.fields[0] : undefined,
    };
}

/**
 * @param {import("../marks/mark.js").default} mark
 * @returns {Map<string, {groupId: string, chrom: string, pos: string, offset: number, channel: "x" | "y", ambiguous: boolean}>}
 */
function collectLinearizationMappings(mark) {
    /** @type {Map<string, {groupId: string, chrom: string, pos: string, offset: number, channel: "x" | "y", ambiguous: boolean}>} */
    const mappingByField = new Map();

    let group = 0;
    const view = mark.unitView;
    /** @type {Iterable<import("../spec/transform.js").LinearizeGenomicCoordinateParams>} */
    const linearized =
        view?.context?.columnarBinding?.linearizedCoordinates(view) ?? [];
    for (const params of linearized) {
        const as = asArray(params.as);
        const pos = asArray(params.pos);
        const offsets = normalizeOffsets(params.offset, pos.length);
        const groupId = "g" + group++;
        const channel = params.channel === "y" ? "y" : "x";

        for (let i = 0; i < as.length; i++) {
            if (i >= pos.length) {
                continue;
            }

            const existing = mappingByField.get(as[i]);
            if (existing) {
                existing.ambiguous = true;
            } else {
                mappingByField.set(as[i], {
                    groupId,
                    chrom: params.chrom,
                    pos: pos[i],
                    offset: offsets[i],
                    channel,
                    ambiguous: false,
                });
            }
        }
    }

    return mappingByField;
}

/**
 * @param {number | number[] | undefined} offset
 * @param {number} count
 * @returns {number[]}
 */
function normalizeOffsets(offset, count) {
    const offsets = asArray(offset);

    if (offsets.length === 0) {
        return new Array(count).fill(0);
    }
    if (offsets.length === 1) {
        return new Array(count).fill(offsets[0]);
    }
    if (offsets.length === count) {
        return offsets;
    }

    return new Array(count).fill(0);
}

/**
 * @param {import("../marks/mark.js").default} mark
 * @param {"x" | "x2" | "y" | "y2"} axis
 * @param {number} continuousPos
 * @returns {string | undefined}
 */
function formatGenomicLocus(mark, axis, continuousPos) {
    const genome = getGenome(mark, axis);
    return genome?.formatLocus(continuousPos);
}

/**
 * @param {import("../marks/mark.js").default} mark
 * @param {"x" | "y"} axis
 * @param {[number, number]} interval
 * @returns {string | undefined}
 */
function formatGenomicInterval(mark, axis, interval) {
    const genome = getGenome(mark, axis);
    return genome?.formatInterval(interval);
}

/**
 * @param {import("../marks/mark.js").default} mark
 * @param {"x" | "x2" | "y" | "y2"} axis
 */
function getGenome(mark, axis) {
    const scale = mark.encoders?.[axis]?.scale;
    return scale?.type === "locus" && "genome" in scale
        ? scale.genome()
        : undefined;
}

/**
 * @param {import("./tooltipHandler.js").TooltipHandlerParams | undefined} params
 * @param {"x" | "y"} axis
 * @returns {TooltipGenomicDisplayMode}
 */
function getConfiguredMode(params, axis) {
    const configured = params?.genomicCoordinates?.[axis];
    const mode =
        typeof configured === "string"
            ? configured
            : (configured?.mode ?? "auto");

    if (!GENOMIC_MODES.has(mode)) {
        throw new Error(
            'Unknown genomic coordinate display mode: "' + mode + '"'
        );
    }

    return /** @type {TooltipGenomicDisplayMode} */ (mode);
}

/**
 * @param {Record<string, any>} datum
 * @param {string} linearizedField
 * @param {{ chrom: string, pos: string, offset: number, channel: "x" | "y", ambiguous: boolean }} mapping
 * @param {import("../marks/mark.js").default} mark
 */
function verifyLinearizationMapping(datum, linearizedField, mapping, mark) {
    const other = SECONDARY_AXIS[mapping.channel];
    const onTarget = /** @type {const} */ ([other, `${other}End`]).some(
        (channel) =>
            mark.encoders?.[channel] &&
            getEncoderDataAccessor(mark.encoders[channel])?.fields?.includes(
                linearizedField
            )
    );
    const genome = getGenome(mark, onTarget ? other : mapping.channel);
    if (!genome) {
        return false;
    }

    const chrom = datum[mapping.chrom];
    const pos = datum[mapping.pos];
    const linearized = datum[linearizedField];

    if (chrom === undefined || pos === undefined || linearized === undefined) {
        return false;
    }

    const numericPos = +pos;
    const numericLinearized = +linearized;

    if (!Number.isFinite(numericPos) || !Number.isFinite(numericLinearized)) {
        return false;
    }

    let expected;
    try {
        expected = genome.toContinuous(chrom, numericPos - mapping.offset);
    } catch {
        return false;
    }

    return Math.abs(expected - numericLinearized) < 1e-6;
}
