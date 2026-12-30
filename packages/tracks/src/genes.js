/** @import { LayerSpec } from "@genome-spy/core/spec/view.js" */
/** @import { ExprRef } from "@genome-spy/core/spec/parameter.js" */

import { buildBedIntervals } from "./bedIntervals.js";

/**
 * @typedef {object} GenesOptions
 * @property {string} url BigBed file with BED12 or bigGenePred transcript records.
 * @property {string} [title] Override the heading chosen by the theme. An empty string clears just the heading.
 * @property {import("./shared.js").TrackInfo} [trackInfo] Supply a local `trackInfo` parameter and select the `hub-track-title` style.
 * @property {string} [subtitle] Additional title text, such as a unit or sample name. Figure places it on a second line.
 * @property {"pack" | "squish"} [layout="pack"] Pack with labels (default) or squish into shorter, unlabeled lanes.
 * @property {string | ExprRef | null} [label="name"] Field name or expression returning text for each packed transcript. Set to null to hide labels.
 * @property {"blockStarts" | "chromStarts"} [offsets="blockStarts"] Relative exon starts field (default `blockStarts` for BED12).
 * @property {number} [laneHeight] Pixels per lane in pack (18) or squish (10) layout.
 * @property {number} [maxHeight=180] Maximum viewport height in pixels for packed or squished lanes.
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

    const labelDef = typeof label === "string" ? { field: label } : label;
    return buildBedIntervals(
        {
            ...options,
            label,
            blocks: offsets,
            connector: "arrow",
            thick: true,
            tooltip: [
                ...(labelDef && label !== "name"
                    ? [{ ...labelDef, title: "Label" }]
                    : []),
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
            connectorStyle: "gene-transcript",
            thickStyle: "gene-cds",
            thinStyle: "gene-utr",
        }
    );
}
