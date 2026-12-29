import { sequence, translation, tracksTheme } from "@genome-spy/tracks";

/** @satisfies {import("@genome-spy/core/spec/root.js").RootSpec} */
const example = {
    assembly: "hg38",
    theme: "dark",
    // Shorten the arrowheads without changing the start and stop colors.
    config: [
        tracksTheme,
        { style: { "translation-codon": { headAngle: 65 } } },
    ],
    params: [
        {
            name: "showTranslation",
            value: true,
            bind: { input: "checkbox", name: "Show six-frame translation" },
        },
    ],
    scales: {
        x: {
            name: "genome",
            type: "locus",
            zoom: true,
            domain: [
                { chrom: "chr7", pos: 20395929 },
                { chrom: "chr7", pos: 20395976 },
            ],
        },
    },
    resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
    // Both tracks inherit a single FASTA reader.
    data: {
        lazy: {
            type: "indexedFasta",
            url: "https://data.genomespy.app/genomes/hg38/hg38.fa",
        },
    },
    vconcat: [
        { ...sequence(), name: "bases" },
        {
            ...translation(),
            name: "frames",
            visible: { expr: "showTranslation" },
        },
    ],
};

export default example;
