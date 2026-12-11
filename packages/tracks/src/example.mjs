/** Compose a standalone GenomeSpy spec from the public catalogue. */
import catalogue from "./catalogue.json" with { type: "json" };

const [track] = catalogue.tracks;

export const exampleSpec = {
    assembly: track.assembly,
    genomes: {
        [track.assembly]: { contigs: [{ name: "chr1", size: 248956422 }] },
    },
    resolve: { scale: { x: "shared" } },
    scales: {
        x: {
            type: "locus",
            domain: [
                { chrom: "chr1", pos: 999800 },
                { chrom: "chr1", pos: 1000300 },
            ],
        },
    },
    vconcat: catalogue.tracks.map(({ id, template, url, indexUrl }) => ({
        name: id,
        import: { url: template },
        params: { trackUrl: url, ...(indexUrl ? { indexUrl } : {}) },
    })),
};
