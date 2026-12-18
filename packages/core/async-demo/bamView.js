import { createViewMutationApi } from "../src/view/viewMutationApi.js";
import { borrowColumns } from "../src/data/columnar/fromColumns.js";
import { locus } from "./bamGraph.js";

/** @param {number} start @param {number} end */
export const domain = (start, end) =>
    [start, end].map((pos) => ({ chrom: locus.chrom, pos }));
export const extent = domain(locus.start, locus.end);
export const detail = domain(32586400, 32586800);

/** @returns {import("../src/spec/root.js").RootSpec} */
export function bamSpec() {
    const x = /** @type {const} */ ({
        chrom: "chrom",
        pos: "start",
        type: "locus",
        band: 0,
    });
    const x2 = /** @type {const} */ ({ chrom: "chrom", pos: "end", band: 0 });
    return {
        assembly: "hg38",
        padding: 10,
        datasets: { depth: [], reads: [] },
        scales: { x: { domain: detail, zoom: { extent } } },
        resolve: { axis: { x: "shared" } },
        spacing: 6,
        vconcat: [
            {
                name: "depth",
                data: { name: "depth" },
                height: 78,
                mark: { type: "rect", color: "#536eb4" },
                encoding: {
                    x,
                    x2,
                    y: {
                        field: "coverage",
                        type: "quantitative",
                        axis: { title: "Depth", tickCount: 3 },
                    },
                    tooltip: [{ field: "coverage", title: "Depth" }],
                },
            },
            {
                name: "reads",
                data: { name: "reads" },
                mark: "rect",
                encoding: {
                    x,
                    x2,
                    y: {
                        field: "lane",
                        type: "index",
                        axis: null,
                        scale: { reverse: true, zoom: false, padding: 0.18 },
                    },
                    color: {
                        field: "strand",
                        type: "nominal",
                        scale: {
                            domain: ["+", "-"],
                            range: ["#177f7c", "#cb7040"],
                        },
                        legend: null,
                    },
                    tooltip: [
                        { field: "name", title: "Read" },
                        { field: "mapq", title: "Mapping quality" },
                        { field: "strand", title: "Strand" },
                        { field: "lane", title: "Lane" },
                    ],
                },
            },
        ],
    };
}

/** @param {import("../src/view/view.js").default} root */
export function bindOutputs(root) {
    const { datasets } = createViewMutationApi({ viewRoot: root }).root();
    /** @param {import("./bamGraph.js").BamResult["tables"]} tables */
    return ({ reads, depth }) => {
        // A runtime transaction delays propagation but cannot undo the first
        // write on a malformed second payload. Check both shapes up front.
        borrowColumns(depth);
        borrowColumns(reads);
        root.paramRuntime.runInTransaction(() => {
            datasets.setColumns("depth", withChrom(depth));
            datasets.setColumns("reads", withChrom(reads));
        });
    };
}

/** @param {import("../src/types/embedApi.js").ColumnarDataset} table */
function withChrom({ length, columns }) {
    return {
        length,
        columns: { ...columns, chrom: new Array(length).fill(locus.chrom) },
    };
}
