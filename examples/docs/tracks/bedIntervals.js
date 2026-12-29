import { bedIntervals, signal, tracksTheme } from "@genome-spy/tracks";

// Fix the class order and colors so the legend stays the same as you pan.
/** @type {import("@genome-spy/tracks").BedIntervalsOptions} */
export const ccres = {
    title: "ENCODE cCREs",
    url: "https://data.genomespy.app/sample-data/encodeCcreCombined.hg38.bb",
    layout: "dense",
    color: {
        field: "encodeLabel",
        title: "cCRE class",
        type: "nominal",
        scale: {
            domain: ["PLS", "pELS", "dELS", "DNase-H3K4me3", "CTCF-only"],
            range: ["#ff0000", "#ffa700", "#ffcd00", "#ffaaaa", "#00b0f0"],
        },
    },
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
    config: tracksTheme,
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
        bedIntervals(ccres),
        signal({
            title: "H3K27ac (blood)",
            url: "https://hgdownload.soe.ucsc.edu/gbdb/hg38/encode4/regulation/organAve/bloodH3K27ac.bw",
            color: "#9b59a6",
        }),
    ],
};

export default example;
