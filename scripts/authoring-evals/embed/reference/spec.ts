import type { RootSpec } from "@genome-spy/core/spec/root.js";
import { cohorts } from "./cohorts.js";

export const spec = {
    name: "variants",
    assembly: "hg38",
    width: 720,
    height: 280,
    datasets: { variants: cohorts.a },
    data: { name: "variants" },
    mark: { type: "point", shape: "circle", size: 120 },
    scales: {
        x: { domain: [{ chrom: "chr1" }, { chrom: "chr2", pos: 230_000_000 }] },
        y: { domain: [0, 10] },
    },
    encoding: {
        x: {
            type: "locus",
            chrom: "chrom",
            pos: "pos",
            axis: { title: "GRCh38 position" },
        },
        y: { type: "quantitative", field: "score", axis: { title: "Score" } },
    },
} satisfies RootSpec;
