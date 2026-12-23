/** @import { LayerSpec, MultiscaleSpec, UnitSpec } from "@genome-spy/core/spec/view.js" */
/** @import { FormulaParams } from "@genome-spy/core/spec/transform.js" */

import { packedBigBed } from "./bigBed.js";

/**
 * @typedef {object} GenesOptions
 * @property {string} url BigBed file with BED12 or bigGenePred transcript records.
 * @property {string} [title] Track label styled by `config.style["track-title"]`.
 * @property {"pack" | "squish"} [layout="pack"] Pack with labels (default) or squish into shorter, unlabeled lanes.
 * @property {string} [label="name"] Field to display. Defaults to the transcript name.
 * @property {"blockStarts" | "chromStarts"} [offsets="blockStarts"] Relative exon starts field (default `blockStarts` for BED12).
 * @property {number} [windowSize=1000000] Largest visible span to load, in bases (default 1 Mb).
 */

/**
 * Each transcript occupies one lane. Its exons and coding blocks inherit
 * that assignment, even when two isoforms share most of their exons.
 *
 * @param {GenesOptions} options
 * @returns {MultiscaleSpec}
 */
export function genes({ label = "name", offsets = "blockStarts", ...options }) {
    return packedBigBed(
        { ...options, label },
        {
            name: "transcripts",
            description:
                "Transcript models with strand arrows, thin untranslated regions and thick coding regions.",
            coordinates: {
                type: "linearizeGenomicCoordinate",
                chrom: "chrom",
                pos: ["chromStart", "chromEnd", "thickStart", "thickEnd"],
                as: ["_start", "_end", "_cdsStart", "_cdsEnd"],
            },
            tieBreaker: "name",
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
            layer: [
                transcriptBodies(options.layout !== "squish"),
                exonBlocks(offsets),
            ],
        }
    );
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
            style: ["arrow-transcript", "gene-feature", "gene-transcript"],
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
            exonSegment("untranslatedLeft", "_exonStart", "_codingStart"),
            exonSegment("coding", "_codingStart", "_codingEnd"),
            exonSegment("untranslatedRight", "_codingEnd", "_exonEnd"),
        ],
    };
}

/**
 * @param {"untranslatedLeft" | "coding" | "untranslatedRight"} name
 * @param {string} start
 * @param {string} end
 * @returns {UnitSpec}
 */
function exonSegment(name, start, end) {
    const coding = name === "coding";
    return {
        name,
        transform: [{ type: "filter", expr: `datum.${start} < datum.${end}` }],
        mark: {
            type: "rect",
            style: [
                "gene-feature",
                "gene-exon",
                coding ? "gene-cds" : "gene-utr",
            ],
            clip: true,
            minOpacity: 0.5,
        },
        encoding: {
            x: { field: start, type: "locus" },
            x2: { field: end },
            y: {
                field: "_lane",
                type: "index",
                band: coding ? 1 : 0.55,
                axis: null,
            },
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
