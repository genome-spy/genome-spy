/** @import { LayerSpec } from "@genome-spy/core/spec/view.js" */

import { buildBedIntervals } from "./bedIntervals.js";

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
 * @returns {LayerSpec}
 */
export function genes({ label = "name", offsets = "blockStarts", ...options }) {
    if (!["pack", "squish"].includes(options.layout ?? "pack"))
        throw new Error("Expected pack or squish layout.");

    return buildBedIntervals(
        {
            ...options,
            label,
            blocks: offsets,
            connector: "arrow",
            thick: true,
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
        {
            name: "transcripts",
            description:
                "Transcript models with strand arrows, thin untranslated regions and thick coding regions.",
            // Several isoforms can have the same displayed gene symbol.
            tieBreaker: "name",
            connectorName: "introns",
            featureName: "exons",
            segments: ["untranslatedLeft", "coding", "untranslatedRight"],
            empty: "thin",
            axis: { title: null },
            connectorStyle: ["gene-feature", "gene-transcript"],
            thickStyle: ["gene-feature", "gene-exon", "gene-cds"],
            thinStyle: ["gene-feature", "gene-exon", "gene-utr"],
        }
    );
}
