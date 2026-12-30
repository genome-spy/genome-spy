/** @import { LayerSpec, MultiscaleSpec } from "@genome-spy/core/spec/view.js" */

import geneticCode from "./geneticCode.js";
import { checkUrl, formula, trackTitle, zoomHint } from "./shared.js";

/**
 * @typedef {Partial<Record<"A" | "C" | "G" | "T" | "N", string>>} BaseColors
 * @typedef {Partial<Record<"M" | "*" | "other" | "?", string>>} CodonColors
 *
 * @typedef {object} SequenceOptions
 * @property {string} [url] Reference sequence file. Omit to use the parent's sequence data.
 * @property {"indexedFasta" | "twobit"} [format="indexedFasta"] Indexed FASTA (default) or UCSC 2bit.
 * @property {string} [indexUrl] FASTA index. Defaults to the FASTA URL followed by `.fai`.
 * @property {string} [title] Track label styled by `config.style["track-title"]`.
 * @property {string} [subtitle] Additional title text, such as a unit or sample name. Figure places it on a second line.
 * @property {BaseColors} [baseColors] Override individual colors for A, C, G, T or N in `sequence()`.
 * @property {CodonColors} [codonColors] Override `M`, `*` (stop), `other` or `?` (unknown) in `translation()`.
 */

/**
 * Show reference bases, preserving the original case of masked sequence.
 * Omit the URL to inherit sequence chunks from the parent view.
 * @param {SequenceOptions} [options]
 * @returns {MultiscaleSpec}
 */
export function sequence(options) {
    const colors = options?.baseColors;
    return referenceTrack(options, "bases", {
        description: "Reference bases with lowercase letters for soft masking.",
        view: { style: "sequence-track" },
        encoding: { x: { chrom: "chrom", pos: "pos", type: "locus" } },
        layer: [
            {
                mark: { type: "rect", style: "sequence-base", tooltip: null },
                encoding: {
                    color: {
                        // Only the background treats lowercase and uppercase alike.
                        expr: "indexof('ACGT', upper(datum.base)) >= 0 ? upper(datum.base) : 'N'",
                        type: "nominal",
                        scale: {
                            domain: ["A", "C", "G", "T", "N"],
                            range: [
                                colors?.A ?? "#7BD56C",
                                colors?.C ?? "#FF9B9B",
                                colors?.G ?? "#FFC56C",
                                colors?.T ?? "#86BBF1",
                                colors?.N ?? "#E0E0E0",
                            ],
                        },
                        legend: null,
                    },
                },
            },
            {
                name: "baseLabels",
                mark: {
                    type: "text",
                    style: "sequence-label",
                    fitToBand: true,
                    flushX: false,
                    tooltip: null,
                },
                encoding: { text: { field: "base" } },
            },
        ],
    });
}

/**
 * Translate both strands with the standard genetic code. Omit the URL
 * to inherit the same sequence chunks as a sibling sequence track.
 * @param {SequenceOptions} [options]
 * @returns {MultiscaleSpec}
 */
export function translation(options) {
    const colors = options?.codonColors;
    return referenceTrack(options, "translation", {
        description:
            "All six reading frames of the reference sequence using the standard genetic code.",
        view: { style: "translation-track" },
        transform: [
            // Never join chromosomes or bridge gaps between inherited chunks.
            {
                type: "window",
                groupby: ["chrom"],
                sort: { field: "pos" },
                ops: ["lead", "lead", "lead"],
                fields: ["base", "base", "pos"],
                params: [1, 2, 2],
                as: ["base1", "base2", "lastPos"],
            },
            { type: "filter", expr: "datum.lastPos == datum.pos + 2" },
            formula("end", "datum.pos + 3"),
            formula("codon", "upper(datum.base + datum.base1 + datum.base2)"),
            {
                type: "lookup",
                from: { values: geneticCode() },
                key: "codon",
                default: "?",
            },
            // Each lookup yields both readings. Expand only what the marks use.
            {
                type: "fold",
                fields: ["forward", "reverse"],
                as: ["strand", "aminoAcid"],
            },
            {
                type: "project",
                fields: ["chrom", "pos", "end", "strand", "aminoAcid"],
            },
            // Anchor both strands to the leftmost genomic base, independent of panning.
            // String signs keep the two phase-zero lanes distinct.
            formula(
                "lane",
                "(datum.strand == 'forward' ? '+' : '−') + (datum.pos % 3)"
            ),
        ],
        encoding: {
            x: { chrom: "chrom", pos: "pos", type: "locus", band: 0 },
            x2: { chrom: "chrom", pos: "end", band: 0 },
            y: {
                field: "lane",
                type: "ordinal",
                scale: {
                    domain: ["+2", "+1", "+0", "−0", "−1", "−2"],
                },
                axis: {
                    title: null,
                    ticks: false,
                    domain: false,
                    labelSqueeze: true,
                },
            },
        },
        layer: [
            {
                mark: {
                    type: "arrow",
                    style: ["arrow-block-notch", "translation-codon"],
                    strokeWidth: {
                        expr: "1 - smoothstep(0.2, 1, unitsPerPixel('x'))",
                    },
                    tooltip: null,
                },
                encoding: {
                    direction: { field: "strand", type: "nominal" },
                    color: {
                        expr: "indexof('M*?', datum.aminoAcid) >= 0 ? datum.aminoAcid : 'other'",
                        type: "nominal",
                        scale: {
                            domain: ["M", "*", "other", "?"],
                            range: [
                                colors?.M ?? "#40B050",
                                colors?.["*"] ?? "#F06060",
                                colors?.other ?? "#F8F8F8",
                                colors?.["?"] ?? "#E0E0E0",
                            ],
                        },
                        legend: null,
                    },
                },
            },
            {
                name: "aminoAcids",
                mark: {
                    type: "text",
                    style: "translation-label",
                    paddingX: 1.5,
                    tooltip: null,
                    opacity: {
                        expr: "1 - smoothstep(0.2, 0.4, unitsPerPixel('x'))",
                    },
                },
                encoding: { text: { field: "aminoAcid" } },
            },
        ],
    });
}

/**
 * Both formats emit {chrom, start, sequence} chunks. A parent can own the
 * lazy reader so switching either track off leaves its sibling independent.
 * @param {SequenceOptions | undefined} options
 * @param {string} name
 * @param {LayerSpec} detail
 * @returns {MultiscaleSpec}
 */
function referenceTrack(options, name, { description, view, ...detail }) {
    const { url, format, indexUrl } = options ?? {};
    if (url !== undefined || format !== undefined || indexUrl !== undefined) {
        checkUrl(url, "reference sequence");
        if (
            format !== undefined &&
            format !== "indexedFasta" &&
            format !== "twobit"
        ) {
            throw new Error("Expected indexedFasta or twobit.");
        }
        if (format === "twobit" && indexUrl !== undefined) {
            throw new Error("Only indexed FASTA accepts an index URL.");
        }
        detail.data = {
            lazy: {
                type: format ?? "indexedFasta",
                url,
                ...(indexUrl !== undefined && { indexUrl }),
            },
        };
    }

    return {
        description,
        ...trackTitle(options),
        view,
        // A short spatial fade keeps the detail and hint from overlapping
        // through a long stretch of the zoom range.
        stops: { channel: "x", values: [1], fade: 0.02 },
        multiscale: [
            zoomHint("Zoom in to see " + name + "."),
            {
                name,
                ...detail,
                transform: [
                    {
                        type: "flattenSequence",
                        start: "start",
                        as: ["pos", "base"],
                    },
                    ...(detail.transform ?? []),
                ],
            },
        ],
    };
}
