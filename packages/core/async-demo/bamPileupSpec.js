/** @typedef {import("../src/spec/transform.js").TransformParams} Transform */
/** @typedef {{name?:string, transform?:Transform[],layer?:Track[],vconcat?:Track[],encoding?:{tooltip?:{field?:string,expr?:string}[]}}} Track */

// The two mismatch marks share a table, as do the soft-clip cells and letters.
// List only fields used by this example. Never repeat whole read sequences
// across tens of thousands of insertion tooltips.
const lane = ["chrom", "_lane"];
const operation = [...lane, "cigarStart", "cigarLength", "name"];
// Implicit tooltips show projected fields. Leave raw sequence and working
// columns behind, retaining read identity, quality and strand.
const event = [...operation, "strand", "mapq", "cigarType"];
export const projections = new Map([
    ["depth", ["chrom", "start", "end", "coverage"]],
    ["insertion-summary", ["chrom", "cigarStart", "count"]],
    [
        "mismatch-summary",
        [
            "chrom",
            "mismatchStart",
            "mismatchEnd",
            "base",
            "refBase",
            "count",
            "mismatchCount0",
            "mismatchCount1",
        ],
    ],
    [
        "read-backbone",
        [
            ...lane,
            "_blockStart",
            "cigarEnd",
            "_bodyDirection",
            "_mapqOrZero",
            "name",
            "_span",
            "strand",
            "_haplotype",
            "tag_PS",
            "mapq",
            "tag_NM",
            "isSecondary",
            "isSupplementary",
        ],
    ],
    ["deletions", [...event, "cigarEnd"]],
    ["skips", [...event, "cigarEnd"]],
    ["insertions", [...operation, "preview"]],
    ["soft-clip-symbols", event],
    [
        "soft-clip-bases",
        [
            ...lane,
            "_clipBaseStart",
            "_clipBaseEnd",
            "_clipDirection",
            "_clipColorBase",
            "name",
            "_clippedBase",
            "cigarLength",
        ],
    ],
    [
        "mismatches",
        [
            ...lane,
            "mismatchStart",
            "mismatchEnd",
            "base",
            "refBase",
            "name",
            "_haplotype",
            "baseQuality",
            "_baseQualityForOpacity",
        ],
    ],
]);

/** Compute the authored tooltip expression before projecting the read sequence away.
 * @param {Track} track
 */
export function preparePileupPreview(track) {
    if (track.name === "insertions") {
        const tip = track.encoding.tooltip.find((item) => item.expr);
        track.transform.push({
            type: "formula",
            expr: tip.expr,
            as: "preview",
        });
        delete tip.expr;
        tip.field = "preview";
    }
    for (const child of track.layer ?? track.vconcat ?? [])
        preparePileupPreview(child);
}
