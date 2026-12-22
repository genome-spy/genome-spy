import { intervals, signal } from "@genome-spy/tracks";

// Use ENCODE's short class labels and the original BED item colors.
/** @type {import("@genome-spy/tracks").IntervalsOptions} */
export const ccres = {
    title: "ENCODE cCREs",
    url: "https://data.genomespy.app/sample-data/encodeCcreCombined.hg38.bb",
    label: "encodeLabel",
    color: { expr: "bedColor(datum.reserved)", scale: null },
    tooltip: [
        { field: "name", title: "Accession" },
        { field: "ccre", title: "Class" },
        { field: "score", title: "Score", type: "quantitative" },
    ],
};

// Compare candidate regulatory elements with histone acetylation in blood.
/** @satisfies {import("@genome-spy/core/spec/root.js").RootSpec} */
const example = {
    assembly: "hg38",
    scales: {
        x: {
            type: "locus",
            domain: [
                { chrom: "chr11", pos: 5222000 },
                { chrom: "chr11", pos: 5239000 },
            ],
        },
    },
    resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
    vconcat: [
        intervals(ccres),
        signal({
            title: "H3K27ac (blood)",
            url: "https://hgdownload.soe.ucsc.edu/gbdb/hg38/encode4/regulation/organAve/bloodH3K27ac.bw",
            color: "#9b59a6",
        }),
    ],
};

export default example;
