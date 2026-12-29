import { signal, tracksTheme, gridTracksTheme } from "@genome-spy/tracks";

const ucsc = "https://hgdownload.soe.ucsc.edu";

/** @satisfies {import("@genome-spy/tracks").SignalOptions[]} */
export const signals = [
    {
        title: "GC content (%)",
        url: "https://data.genomespy.app/genomes/hg38/hg38.gc5Base.bw",
        domain: [0, 100],
    },
    {
        title: "H3K27ac",
        subtitle: "Blood",
        url: ucsc + "/gbdb/hg38/encode4/regulation/organAve/bloodH3K27ac.bw",
        color: "#416dc1",
    },
    {
        title: "470-way phyloP",
        domain: [-4.5, 7.5],
        url: ucsc + "/goldenPath/hg38/phyloP470way/hg38.phyloP470way.bw",
        color: "#3c3c8c",
        negativeColor: "#8c3c3c",
    },
];

// GC content inherits this color. The other signals set their own.
export const signalStyles = { "signal-bar": { color: "#287da1" } };

// The stack owns navigation. Each track keeps its own score and color scales.
/** @satisfies {import("@genome-spy/core/spec/root.js").RootSpec} */
const example = {
    assembly: "hg38",
    config: [tracksTheme, gridTracksTheme, { style: signalStyles }],
    scales: {
        x: {
            name: "genome",
            type: "locus",
            domain: [
                { chrom: "chr11", pos: 5222000 },
                { chrom: "chr11", pos: 5239000 },
            ],
        },
    },
    resolve: {
        scale: { x: "shared", color: "independent" },
        axis: { x: "shared" },
    },
    vconcat: signals.map(signal),
};

export default example;
