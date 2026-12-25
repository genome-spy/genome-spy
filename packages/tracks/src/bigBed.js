/** @import { LayerSpec, UnitSpec } from "@genome-spy/core/spec/view.js" */
/** @import { LinearizeGenomicCoordinateParams, TransformParams } from "@genome-spy/core/spec/transform.js" */
/** @import { TooltipDef } from "@genome-spy/core/spec/channel.js" */

import { checkUrl, formula, trackTitle, zoomHint } from "./shared.js";

/**
 * Keep the zoom hint and lazy source on the same window limit. Attach
 * data only to the detail view so the hint can render without any records.
 * @param {object} options
 * @param {string} options.url
 * @param {string} [options.title]
 * @param {number} [options.windowSize]
 * @param {object} content
 * @param {"transcripts" | "intervals"} content.name
 * @param {string} content.description
 * @param {UnitSpec | LayerSpec} content.detail
 * @param {Pick<LayerSpec, "height" | "viewportHeight" | "params">} content.size
 * @returns {LayerSpec}
 */
export function bigBedTrack(
    { url, title, windowSize = 1000000 },
    { name, description, detail, size }
) {
    checkUrl(url, "BigBed");
    if (!Number.isSafeInteger(windowSize) || windowSize < 1) {
        throw new Error("windowSize must be a positive number of whole bases.");
    }

    const { params = [], ...dimensions } = size;
    return {
        description,
        ...trackTitle(title),
        params: [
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
 * Pack BigBed records before any per-layer expansion. Both generators
 * provide linearized _start and _end fields and draw on the resulting _lane.
 *
 * @param {object} options
 * @param {string} options.url
 * @param {string} [options.title]
 * @param {"pack" | "squish"} [options.layout]
 * @param {string} [options.label]
 * @param {number} [options.windowSize]
 * @param {object} content
 * @param {"transcripts" | "intervals"} content.name
 * @param {string} content.description
 * @param {LinearizeGenomicCoordinateParams} content.coordinates
 * @param {string} [content.tieBreaker]
 * @param {TooltipDef} [content.tooltip]
 * @param {LayerSpec["layer"]} content.layer
 * @returns {LayerSpec}
 */
export function packedBigBed(options, content) {
    const { layout = "pack" } = options;
    const { name, description, coordinates, tieBreaker, tooltip, layer } =
        content;

    if (layout !== "pack" && layout !== "squish") {
        throw new Error("Expected pack or squish layout.");
    }

    const packed = layout === "pack";
    const label = packed ? options.label : undefined;
    const step = packed ? 18 : 10;

    /** @type {LayerSpec} */
    const detail = {
        ...(label && {
            params: [
                {
                    name: "bpPerPixel",
                    expr: "min(spanBp, windowSize) / max(width, 1)",
                },
            ],
        }),
        transform: pileup(coordinates, label, tieBreaker),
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
        layer: label ? [...layer, labels(label)] : layer,
    };

    return bigBedTrack(options, {
        name,
        description,
        detail,
        size: {
            params: [
                // Collapse the scroll range when the hint replaces the features.
                // Otherwise the hint can be centered far outside the viewport.
                {
                    name: "contentHeight",
                    expr: `showDetail ? max(1, span(domain('y'))) * ${step} : 32`,
                },
            ],
            height: { expr: "contentHeight" },
            viewportHeight: { expr: "min(contentHeight, 180)" },
        },
    });
}

/**
 * Project only the trailing label into bases. The sort order is independent
 * of zoom and pan, so collect can cache both ordering and text measurements.
 * @param {LinearizeGenomicCoordinateParams} coordinates
 * @param {string | undefined} label
 * @param {string | undefined} tieBreaker
 * @returns {TransformParams[]}
 */
function pileup(coordinates, label, tieBreaker) {
    /** @type {TransformParams[]} */
    const transforms = [coordinates];
    if (label) {
        transforms.push({
            type: "measureText",
            field: label,
            style: "track-label",
            as: "_labelWidth",
        });
    }
    transforms.push({
        type: "collect",
        sort: {
            field: tieBreaker
                ? ["_start", "_end", tieBreaker]
                : ["_start", "_end"],
        },
    });
    if (label) {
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
        end: label ? "_occupiedEnd" : "_end",
        spacing: 0,
        as: "_lane",
    });
    return transforms;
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

// The fast reader returns symbols and the BED parser returns numbers.
// Use the same strand values for arrow directions and strand colors.
export const bedStrand =
    "datum.strand == '+' || datum.strand == 1 ? 1 : datum.strand == '-' || datum.strand == -1 ? -1 : 0";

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
