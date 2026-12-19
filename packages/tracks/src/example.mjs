/** Compose a standalone GenomeSpy spec from the public catalogue. */
import catalogue from "./catalogue.json" with { type: "json" };

import hg38 from "./assemblies/hg38.json" with { type: "json" };
import bands from "./annotations/cytobands.json" with { type: "json" };
import genes from "./annotations/refseq-genes.json" with { type: "json" };

const { assembly } = hg38.reference;
const chromosomes = hg38.contigs.map(({ name }) => name);

function annotation(template, url) {
    const view = structuredClone(template);
    view.data.url = url;
    view.params[0].value = chromosomes;
    return view;
}

export const exampleSpec = {
    assembly,
    genomes: {
        [assembly]: { contigs: hg38.contigs },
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
    vconcat: [
        annotation(bands, hg38.cytobands),
        annotation(genes, hg38.genes.url),
        ...catalogue.tracks.map(({ id, template, url, indexUrl }) => ({
            name: id,
            import: { url: template },
            params: { trackUrl: url, ...(indexUrl ? { indexUrl } : {}) },
        })),
    ],
};
