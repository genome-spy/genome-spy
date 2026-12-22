/** @import { LayerSpec, MultiscaleSpec, UnitSpec } from "@genome-spy/core/spec/view.js" */
/** @import { FormulaParams, TransformParams } from "@genome-spy/core/spec/transform.js" */

/**
 * @typedef {object} GenesOptions
 * @property {string} url BigBed file with BED12 or bigGenePred transcript records.
 * @property {string} [title] Track label styled by `config.style["track-title"]`.
 * @property {"pack" | "squish"} [layout="pack"] Pack with labels (default) or squish into shorter, unlabeled lanes.
 * @property {string} [label="name"] Field to display. Defaults to the transcript name.
 * @property {"chromStarts" | "blockStarts"} [offsets="chromStarts"] Exon offsets field in the file's AutoSQL schema (default `chromStarts`).
 * @property {number} [windowSize=1000000] Largest visible span to load, in bases (default 1 Mb).
 */

const labelSize = 11;
const gap = 5;

/**
 * Each transcript occupies one lane. Its exons and coding blocks inherit
 * that assignment, even when two isoforms share most of their exons.
 *
 * @param {GenesOptions} options
 * @returns {MultiscaleSpec}
 */
export function genes({
    url,
    title,
    layout = "pack",
    label = "name",
    offsets = "chromStarts",
    windowSize = 1000000,
}) {
    if (typeof url !== "string" || !url.trim()) {
        throw new Error("A BigBed URL is required.");
    }
    if (!Number.isSafeInteger(windowSize) || windowSize < 1) {
        throw new Error("windowSize must be a positive number of whole bases.");
    }
    if (layout !== "pack" && layout !== "squish") {
        throw new Error("Expected pack or squish layout.");
    }

    const packed = layout === "pack";
    const step = packed ? 18 : 10;

    return {
        description:
            "Transcript models with strand arrows, thin untranslated regions and thick coding regions.",
        ...(title && { title: { text: title, style: "track-title" } }),
        params: [
            { name: "windowSize", value: windowSize },
            { name: "spanBp", expr: "abs(span(domain('x')))" },
            { name: "showDetail", expr: "spanBp <= windowSize" },
            // Collapse the scroll range when the hint replaces the models.
            // Otherwise the hint can be centered far outside the viewport.
            {
                name: "contentHeight",
                expr: `showDetail ? max(1, span(domain('y'))) * ${step} : 32`,
            },
        ],
        height: { expr: "contentHeight" },
        viewportHeight: { expr: "min(contentHeight, 180)" },
        stops: {
            channel: "x",
            // Transitioned stops use a strict comparison. Include the last
            // base without admitting fractional spans beyond the source limit.
            values: [
                {
                    expr: "(showDetail ? windowSize + 1 : windowSize) / max(width, 1)",
                },
            ],
            transition: { type: "lerp", halfLife: 50 },
        },
        multiscale: [
            {
                name: "zoomHint",
                data: { values: [{}] },
                mark: {
                    type: "text",
                    style: "zoom-hint",
                    opacity: 0.7,
                    text: {
                        expr: "'Zoom in to ' + formatUnit(windowSize, 'bp') + (width < 240 ? ' or closer.' : ' or closer to see transcripts.')",
                    },
                },
            },
            transcriptModels(url, label, offsets, packed),
        ],
    };
}

/**
 * @param {string} url
 * @param {string} label
 * @param {string} offsets
 * @param {boolean} packed
 * @returns {LayerSpec}
 */
function transcriptModels(url, label, offsets, packed) {
    return {
        name: "transcripts",
        ...(packed && {
            params: [
                {
                    name: "bpPerPixel",
                    expr: "min(spanBp, windowSize) / max(width, 1)",
                },
            ],
        }),
        data: {
            lazy: {
                type: "bigbed",
                url,
                windowSize: { expr: "windowSize" },
            },
        },
        transform: transcriptLayout(packed, label),
        encoding: {
            y: {
                field: "_lane",
                type: "index",
                // Only visible transcripts should contribute to the scroll range.
                scale: {
                    domain: { source: "viewport" },
                    zoom: false,
                    paddingInner: 0.3,
                    paddingOuter: 0.15,
                    reverse: true,
                },
                axis: null,
            },
            tooltip: [
                ...(label === "name" ? [] : [{ field: label, title: "Label" }]),
                { field: "name", title: "Transcript" },
                {
                    expr: "datum.strand > 0 ? '+' : datum.strand < 0 ? '−' : '.'",
                    title: "Strand",
                },
                {
                    expr: "datum.chrom + ':' + format(datum.chromStart + 1, ',d') + '–' + format(datum.chromEnd, ',d')",
                    title: "Transcript span",
                },
            ],
        },
        layer: [
            transcriptBodies(packed),
            exonBlocks(offsets),
            ...(packed ? [transcriptLabels(label)] : []),
        ],
    };
}

/**
 * Draw one arrow across the full transcript. The exon layers cover the
 * stem and heads within each exon, leaving direction visible in introns.
 * @param {boolean} packed
 * @returns {UnitSpec}
 */
function transcriptBodies(packed) {
    return {
        name: "introns",
        mark: {
            type: "arrow",
            style: "arrow-transcript",
            headSpacing: 16,
            headWidth: packed ? 6 : 4,
            clip: true,
        },
        encoding: {
            x: {
                field: "_start",
                type: "locus",
                band: 0,
                axis: { title: null },
            },
            x2: { field: "_end", band: 0 },
            // The BED decoder returns numeric strands.
            direction: {
                field: "strand",
                type: "nominal",
                scale: {
                    domain: [-1, 0, 1],
                    range: ["reverse", "none", "forward"],
                },
            },
        },
    };
}

/**
 * Project only the trailing label into bases. The sort order is independent
 * of zoom and pan, so collect can cache both ordering and text measurements.
 * @param {boolean} packed
 * @param {string} label
 * @returns {TransformParams[]}
 */
function transcriptLayout(packed, label) {
    /** @type {TransformParams[]} */
    const transforms = [
        {
            type: "linearizeGenomicCoordinate",
            chrom: "chrom",
            pos: ["chromStart", "chromEnd", "thickStart", "thickEnd"],
            as: ["_start", "_end", "_cdsStart", "_cdsEnd"],
        },
    ];
    if (packed) {
        transforms.push({
            type: "measureText",
            field: label,
            fontSize: labelSize,
            as: "_labelWidth",
        });
    }
    transforms.push({
        type: "collect",
        sort: { field: ["_start", "_end", "name"] },
    });
    if (packed) {
        // Keep the previous lanes during zoom. A pan at constant scale
        // changes neither the projected width nor the label anchor.
        transforms.push({
            type: "formula",
            expr: `datum._end + (datum._labelWidth + ${2 * gap}) * bpPerPixel`,
            as: "_occupiedEnd",
            debounce: 120,
        });
    }
    transforms.push({
        type: "pileup",
        start: "_start",
        end: packed ? "_occupiedEnd" : "_end",
        spacing: 0,
        as: "_lane",
    });
    return transforms;
}

/**
 * Split each exon at its coding boundaries. Drawing a thin rectangle under
 * the coding region would darken the center of subpixel exons.
 * @param {string} offsets
 * @returns {LayerSpec}
 */
function exonBlocks(offsets) {
    return {
        name: "exons",
        transform: [
            {
                type: "flatten",
                fields: [offsets, "blockSizes"],
                as: ["_offset", "_size"],
            },
            formula("_exonStart", "datum._start + datum._offset"),
            formula("_exonEnd", "datum._exonStart + datum._size"),
            // Keep a noncoding exon whole even if the empty CDS lies inside it.
            formula(
                "_codingStart",
                "datum._cdsStart == datum._cdsEnd ? datum._exonEnd : clamp(datum._cdsStart, datum._exonStart, datum._exonEnd)"
            ),
            formula(
                "_codingEnd",
                "clamp(datum._cdsEnd, datum._codingStart, datum._exonEnd)"
            ),
        ],
        // Left and right refer to genomic position on either strand.
        layer: [
            exonSegment("untranslatedLeft", "_exonStart", "_codingStart", 0.55),
            exonSegment("coding", "_codingStart", "_codingEnd", 1),
            exonSegment("untranslatedRight", "_codingEnd", "_exonEnd", 0.55),
        ],
    };
}

/**
 * @param {string} name
 * @param {string} start
 * @param {string} end
 * @param {number} band
 * @returns {UnitSpec}
 */
function exonSegment(name, start, end, band) {
    return {
        name,
        transform: [{ type: "filter", expr: `datum.${start} < datum.${end}` }],
        mark: { type: "rect", style: "gene-exon", clip: true, minOpacity: 0.5 },
        encoding: {
            x: { field: start, type: "locus" },
            x2: { field: end },
            y: { field: "_lane", type: "index", band, axis: null },
        },
    };
}

/**
 * @param {string} as
 * @param {string} expr
 * @returns {FormulaParams}
 */
function formula(as, expr) {
    return { type: "formula", expr, as };
}

/** @param {string} label @returns {UnitSpec} */
function transcriptLabels(label) {
    return {
        name: "labels",
        mark: {
            type: "text",
            size: labelSize,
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
