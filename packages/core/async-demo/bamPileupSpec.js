import pileup from "../../../examples/core/lazy-data/na12878-ont-pileup.json" with { type: "json" };

/** @typedef {import("../src/spec/transform.js").TransformParams} Transform */
/** @typedef {{name?:string, transform?:Transform[],layer?:Track[],vconcat?:Track[],data?:{name:string},encoding?:{tooltip?:{field?:string,expr?:string}[]}}} Track */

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

export const controls = [
    "minBaseQuality",
    "includeSecondary",
    "includeSupplementary",
    "showSoftClippedBases",
    "readNameFilter",
    "minIndelLength",
    "showMismatchSummary",
    "showReadMismatches",
];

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

/** Split only this example. Retain the authored transform ancestry while
 * replacing its outputs with named datasets at their original consumers.
 */
function splitPileup() {
    const spec = globalThis.structuredClone(pileup);
    /** @type {{name:string,parent:string,steps:Transform[]}[]} */
    const branches = [];
    /** @param {Track} track @param {string} parent */
    function visit(track, parent) {
        if (track.name === "zoom-message") return;
        const steps = track.transform ?? [];
        delete track.transform;
        if (steps.length) {
            const name = track.name ?? "source";
            branches.push({ name, parent, steps });
            parent = name;
        }
        if (projections.has(track.name)) track.data = { name: track.name };
        for (const child of track.layer ?? track.vconcat ?? [])
            visit(child, parent);
    }
    const root = /** @type {Track} */ (/** @type {unknown} */ (spec));
    preparePileupPreview(root);
    visit(root, "bam");
    const { data, ...host } = spec;
    const minMapq = host.params.find((p) => p.name === "minMapq");
    delete minMapq.bind;
    // The live zoom level can change before the matching summary arrives.
    host.vconcat[0].title.text = "Depth and variant support";
    const datasets = Object.fromEntries(
        Array.from(projections.keys(), (name) => [
            name,
            /** @type {never[]} */ ([]),
        ])
    );
    return {
        host: /** @type {import("../src/spec/root.js").RootSpec} */ (
            /** @type {unknown} */ ({ ...host, datasets })
        ),
        branches,
        tags: data.lazy.tags,
        palette: host.params.find((p) => p.name === "basePalette").value,
    };
}
export const recipe = splitPileup();
