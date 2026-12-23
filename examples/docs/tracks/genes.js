import { genes, signal } from "@genome-spy/tracks";

// GENCODE stores the Ensembl transcript ID in name and the symbol in geneName.
/** @satisfies {import("@genome-spy/tracks").GenesOptions} */
export const gencode = {
    title: "GENCODE v49",
    url: "https://hgdownload.soe.ucsc.edu/gbdb/hg38/gencode/gencodeV49.bb",
    label: "geneName",
    offsets: "chromStarts",
};

// Compare each isoform with the same stretch of sequence.
/** @satisfies {import("@genome-spy/core/spec/root.js").RootSpec} */
const example = {
    assembly: "hg38",
    // Color the whole model, then lighten the untranslated segments.
    config: {
        style: {
            "track-label": { size: 12 },
            "gene-feature": { color: "#8165b2" },
            "gene-utr": { color: "#b198d4" },
            "zoom-hint": { opacity: 0.7 },
        },
    },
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
        genes(gencode),
        signal({
            title: "GC content (%)",
            url: "https://data.genomespy.app/genomes/hg38/hg38.gc5Base.bw",
            domain: [0, 100],
        }),
    ],
};

export default example;
