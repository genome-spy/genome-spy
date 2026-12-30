/** @import { LayerSpec, UnitSpec } from "@genome-spy/core/spec/view.js" */
/** @import { LinearizeGenomicCoordinateParams, TransformParams } from "@genome-spy/core/spec/transform.js" */
/** @import { BedIntervalsOptions, BedPresentation } from "./bedIntervals.js" */

import { checkUrl, formula, trackTitle, zoomHint } from "./shared.js";

/**
 * Keep the zoom hint and lazy source on the same window limit. Attach
 * data only to the detail view so the hint can render without any records.
 * @param {BedIntervalsOptions} options
 * @param {object} content
 * @param {"transcripts" | "intervals"} content.name
 * @param {string} content.description
 * @param {UnitSpec | LayerSpec} content.detail
 * @param {Pick<LayerSpec, "view" | "height" | "viewportHeight" | "params">} content.size
 * @returns {LayerSpec}
 */
export function bigBedTrack(options, { name, description, detail, size }) {
    const { url, windowSize = 1000000 } = options;
    checkUrl(url, "BigBed");
    if (!Number.isSafeInteger(windowSize) || windowSize < 1) {
        throw new Error("windowSize must be a positive number of whole bases.");
    }

    const { params = [], ...dimensions } = size;
    const heading = trackTitle(options);
    return {
        description,
        ...heading,
        params: [
            ...(heading.params ?? []),
            { name: "windowSize", value: windowSize },
            { name: "spanBp", expr: "abs(span(domain('x')))" },
            { name: "showDetail", expr: "spanBp <= windowSize" },
            // Layout switches at the reader's exact limit. Only the paint fades.
            {
                name: "detailOpacity",
                expr: "showDetail ? 1 : 0",
                transition: { type: "lerp", halfLife: 50 },
            },
            ...params,
        ],
        ...dimensions,
        layer: [
            {
                ...zoomHint({
                    expr: `'Zoom in to ' + formatUnit(windowSize, 'bp') + (width < 240 ? ' or closer.' : ' or closer to see ${name}.')`,
                }),
                opacity: { expr: "1 - detailOpacity" },
            },
            {
                name,
                opacity: { expr: "detailOpacity" },
                data: {
                    lazy: {
                        type: "bigbed",
                        url,
                        windowSize: { expr: "windowSize" },
                    },
                },
                ...detail,
            },
        ],
    };
}

// Leave the same gap before and after each label when packing.
const gap = 5;

/**
 * Assign one lane to the whole record, before any per-layer expansion.
 * @param {BedIntervalsOptions} options
 * @param {BedPresentation} preset
 * @param {LayerSpec["layer"]} layer
 * @returns {LayerSpec}
 */
export function packedBigBed(options, preset, layer) {
    const { layout = "pack", tooltip, thick } = options;
    const { name, description, tieBreaker } = preset;

    if (layout !== "pack" && layout !== "squish") {
        throw new Error("Expected pack or squish layout.");
    }

    const packed = layout === "pack";
    const label = packed ? options.label : undefined;
    const { field, transforms } = pileup(
        bedCoordinates(!!thick),
        label,
        tieBreaker
    );
    const { laneHeight = packed ? 18 : 10, maxHeight = 180 } = options;
    if (
        !Number.isFinite(laneHeight) ||
        laneHeight <= 0 ||
        !Number.isFinite(maxHeight) ||
        maxHeight <= 0
    ) {
        throw new Error(
            "laneHeight and maxHeight must be positive finite numbers."
        );
    }

    /** @type {LayerSpec} */
    const detail = {
        ...(field && {
            params: [
                {
                    name: "bpPerPixel",
                    expr: "min(spanBp, windowSize) / max(width, 1)",
                },
            ],
        }),
        transform: transforms,
        encoding: {
            y: {
                field: "_lane",
                type: "index",
                // Only visible features should contribute to the scroll range.
                scale: {
                    domain: { source: "viewport" },
                    zoom: false,
                    paddingInner: 0.3,
                    paddingOuter: 0.15,
                    reverse: true,
                },
                axis: null,
            },
            ...(tooltip !== undefined && { tooltip }),
        },
        layer: field ? [...layer, labels(field)] : layer,
    };

    return bigBedTrack(options, {
        name,
        description,
        detail,
        size: {
            view: { style: "track" },
            params: [
                // Collapse the scroll range when the hint replaces the features.
                // Otherwise the hint can be centered far outside the viewport.
                {
                    name: "contentHeight",
                    expr: `showDetail ? max(1, span(domain('y'))) * ${laneHeight} : 32`,
                },
            ],
            height: { expr: "contentHeight" },
            viewportHeight: { expr: `min(contentHeight, ${maxHeight})` },
        },
    });
}

/**
 * Keep sorting upstream of label expressions. A change to a parameter can
 * then resize and repack labels without sorting the intervals again.
 * @param {LinearizeGenomicCoordinateParams} coordinates
 * @param {BedIntervalsOptions["label"]} label
 * @param {string | undefined} tieBreaker
 */
function pileup(coordinates, label, tieBreaker) {
    /** @type {TransformParams[]} */
    const transforms = [
        coordinates,
        {
            type: "collect",
            sort: {
                field: tieBreaker
                    ? ["_start", "_end", tieBreaker]
                    : ["_start", "_end"],
            },
        },
    ];

    // Measure and draw the same string, once per parent record.
    /** @type {string | undefined} */
    let field;
    if (label) {
        if (typeof label === "string") {
            field = label;
        } else {
            field = "_label";
            transforms.push({ type: "formula", ...label, as: field });
        }
        transforms.push({
            type: "measureText",
            field,
            style: "track-label",
            as: "_labelWidth",
        });

        // Keep the previous lanes during zoom. A pan at constant scale
        // changes neither the projected width nor the label anchor.
        transforms.push({
            type: "formula",
            expr: `datum._labelWidth > 0 ? datum._end + (datum._labelWidth + ${2 * gap}) * bpPerPixel : datum._end`,
            as: "_occupiedEnd",
            debounce: 120,
        });
    }
    transforms.push({
        type: "pileup",
        start: "_start",
        end: field ? "_occupiedEnd" : "_end",
        spacing: 0,
        as: "_lane",
    });
    return { field, transforms };
}

/** @param {string} label @returns {UnitSpec} */
function labels(label) {
    return {
        name: "labels",
        mark: {
            type: "text",
            style: "track-label",
            align: "left",
            baseline: "middle",
            dx: gap,
            clip: true,
        },
        encoding: {
            x: { field: "_end", type: "locus", band: 0 },
            text: { field: label },
        },
    };
}

/** Use dot notation for identifiers and quote other field names as literals.
 * @param {string} field
 */
export function datumField(field) {
    return /^[A-Za-z_]\w*$/.test(field)
        ? "datum." + field
        : `datum[${JSON.stringify(field)}]`;
}

const strandDescription =
    "The fast BigBed reader returns +, - or . for strand. Files with array fields use a reader that returns 1, -1 or 0 instead. See https://github.com/genome-spy/genome-spy/issues/459";
const forward = "datum.strand == '+' || datum.strand == 1";
const reverse = "datum.strand == '-' || datum.strand == -1";
export const bedStrand = {
    description: "Use 0 for unknown strand. " + strandDescription,
    expr: `${forward} ? 1 : ${reverse} ? -1 : 0`,
};
export const bedStrandLabel = {
    description:
        "Convert unknown strand to null so compact() omits it but keeps zero scores. " +
        strandDescription,
    expr: `${forward} ? '+' : ${reverse} ? '-' : null`,
};

/** @param {string} field @returns {import("@genome-spy/core/spec/channel.js").DirectionDef} */
export function bedDirection(field) {
    return {
        field,
        type: "nominal",
        scale: {
            domain: [-1, 0, 1],
            range: ["reverse", "none", "forward"],
        },
    };
}

/** @param {boolean} thick @returns {LinearizeGenomicCoordinateParams} */
export function bedCoordinates(thick) {
    return {
        type: "linearizeGenomicCoordinate",
        chrom: "chrom",
        pos: thick
            ? ["chromStart", "chromEnd", "thickStart", "thickEnd"]
            : ["chromStart", "chromEnd"],
        as: thick
            ? ["_start", "_end", "_thickStart", "_thickEnd"]
            : ["_start", "_end"],
    };
}

/**
 * Expand paired arrays only on the feature layer, after assigning the
 * parent's lane. Offsets always run left to right, even on the minus strand.
 * @param {string} offsets
 * @returns {TransformParams[]}
 */
export function expandBlocks(offsets) {
    if (offsets !== "blockStarts" && offsets !== "chromStarts") {
        throw new Error(
            "Expected blockStarts or chromStarts for BED12 offsets."
        );
    }
    return [
        {
            type: "flatten",
            fields: [offsets, "blockSizes"],
            as: ["_offset", "_size"],
        },
        formula("_blockStart", "datum._start + datum._offset"),
        formula("_blockEnd", "datum._blockStart + datum._size"),
    ];
}

/**
 * Partition a block (or the whole interval) without overpainting it. Empty
 * CDS means a thin exon, but a peak with no emphasis stays full height.
 * @param {string} start
 * @param {string} end
 * @param {"thin" | "thick"} empty
 */
export function splitAtThickRange(start, end, empty) {
    const valid = "datum._thickStart < datum._thickEnd";
    return [
        formula(
            "_middleStart",
            `${valid} ? clamp(datum._thickStart, datum.${start}, datum.${end}) : datum.${empty === "thin" ? end : start}`
        ),
        formula(
            "_middleEnd",
            `${valid} ? clamp(datum._thickEnd, datum.${start}, datum.${end}) : datum.${end}`
        ),
    ];
}
