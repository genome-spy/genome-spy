import { createViewMutationApi } from "../src/view/viewMutationApi.js";
import { borrowColumns } from "../src/data/columnar/fromColumns.js";
import { locus } from "./bamGraph.js";

/** @param {number} start @param {number} end */
export const domain = (start, end) =>
    [start, end - 1].map((pos) => ({ chrom: locus.chrom, pos }));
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
        params: [{ name: "minMapq", value: 0 }],
        datasets: { depth: [], reads: [] },
        scales: { x: { domain: detail, zoom: true } },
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

/** @typedef {{length:number,columns:Record<string,Uint32Array|unknown[]>,labels?:Record<string,unknown[]>}} ExportTable */

/** @param {ExportTable} table */
function unpack({ length, columns, labels }) {
    if (!labels) return { length, columns };
    const decoded = { ...columns };
    for (const [name, values] of Object.entries(labels)) {
        const codes = /** @type {Uint32Array} */ (columns[name]);
        const column = (decoded[name] = new Array(length));
        for (let i = 0; i < codes.length; i++) column[i] = values[codes[i]];
    }
    return { length, columns: decoded };
}

/**
 * Coalesce derived parameters and viewport changes, then invalidate before
 * the graph's rank-zero settlement can join live inputs to the previous table.
 * @param {import("../src/paramRuntime/viewParamRuntime.js").default} runtime
 * @param {import("../src/scales/scaleResolution.js").default} scale
 * @param {string[]} inputs
 * @param {() => void} refresh
 */
export function watchDemand(runtime, scale, inputs, refresh) {
    const schedule = () => runtime.requestUpdate(refresh, -1);
    const unsubscribes = inputs.map((name) =>
        runtime.getParamRef(name).subscribe(schedule)
    );
    // The domain event runs as an effect, after dependent formulas settle.
    unsubscribes.push(scale.getDomainRef().subscribe(schedule));
    return () => {
        for (const unsubscribe of unsubscribes) unsubscribe();
        runtime.cancelUpdate(refresh);
    };
}

/** @param {import("../src/view/view.js").default} root @param {string[]} [names] */
export function bindOutputs(root, names = ["depth", "reads"]) {
    const { datasets } = createViewMutationApi({ viewRoot: root }).root();
    const { setPending, fail } =
        root.context.columnarBinding.trackNamedData(names);

    /** @param {Record<string,ExportTable>} tables @param {boolean} [current] */
    function publish(tables, current = true) {
        // Check every column set before the first irreversible write.
        const batch = names.map((name) => {
            const table = tables[name];
            borrowColumns(table);
            return { name, data: unpack(table) };
        });
        root.paramRuntime.runInTransaction(() => {
            setPending(!current);
            for (const { name, data } of batch) datasets.setColumns(name, data);
        });
    }
    return { publish, setPending, fail };
}
