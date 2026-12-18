/* global performance */
import {
    Graph,
    createCollect,
    createCoverage,
    createFilter,
    createFlattenCigar,
    createPileup,
} from "../src/data/columnar/index.js";
import { physicalIndex, rowCount } from "../src/data/columnar/block.js";
import { bindField } from "../src/data/columnar/fields.js";
import { compileExpression } from "../src/paramRuntime/expressionCompiler.js";

/** @typedef {{chrom:string,start:number,end:number}} Interval */
export const locus = { chrom: "chr6", start: 32581500, end: 32591500 };

/** @typedef {import("../src/data/columnar/block.js").Block} Block */
/** @typedef {import("../src/data/columnar/collector.js").Snapshot} Snapshot */

/** Copy the selected physical rows into independently transferable columns.
 * Both exports have the same interval fields. Clip spanning reads after lane
 * assignment and the depth sweep, preserving their true CIGAR boundaries.
 * @param {Snapshot} snapshot
 * @param {string[]} numeric
 * @param {Interval[]} intervals
 * @param {string[]} [labels]
 */
function compact(snapshot, numeric, intervals, labels = []) {
    const length = snapshot.rowCount;
    /** @type {Record<string, Uint32Array | unknown[]>} */
    const columns = {};
    for (const key of ["start", "end", ...numeric])
        columns[key] = new Uint32Array(length);
    for (const key of ["chrom", ...labels]) columns[key] = new Array(length);

    for (const [field, values] of Object.entries(columns)) {
        const name =
            field === "start"
                ? "cigarStart"
                : field === "end"
                  ? "cigarEnd"
                  : field;
        let offset = 0;
        for (const { blocks } of snapshot.facets)
            for (const block of blocks) {
                const n = rowCount(block);
                if (!n) continue;
                const read = bindField(block, [name]);
                for (let i = 0; i < n; i++)
                    values[offset++] = read(physicalIndex(block, i));
            }
    }
    const bounds = new Map(intervals.map((r) => [r.chrom, r]));
    const { chrom } = columns;
    const start = /** @type {Uint32Array} */ (columns.start);
    const end = /** @type {Uint32Array} */ (columns.end);
    for (let i = 0; i < length; i++) {
        const range = bounds.get(/** @type {string} */ (chrom[i]));
        if (start[i] < range.start) start[i] = range.start;
        if (end[i] > range.end) end[i] = range.end;
    }
    return { length, columns };
}

/** One source publication per graph. Quality is the only changing input.
 * @param {Block} block
 * @param {Interval[]} [intervals]
 */
export function createBamGraph(block, intervals = [locus]) {
    const graph = new Graph();
    const source = graph.source("alignments");
    const quality = graph.parameter("minMapq", 0);
    const filtered = graph.transform(
        source,
        createFilter(
            {
                expr: "!datum.isSecondary && (datum.mapq == null || datum.mapq >= minMapq)",
            },
            compileExpression
        ),
        { parameters: { minMapq: quality } }
    );
    const sorted = graph.transform(
        filtered,
        createCollect({ sort: { field: ["chrom", "start"] } })
    );
    const lanes = graph.transform(
        sorted,
        createPileup({ start: "start", end: "end" })
    );
    const expanded = graph.transform(
        lanes,
        createFlattenCigar({
            copyFields: ["chrom", "lane", "name", "strand", "mapq"],
        })
    );
    const overlaps = intervals
        .map(
            ({ chrom, start, end }) =>
                `(datum.chrom == ${JSON.stringify(chrom)} && datum.cigarStart < ${end} && datum.cigarEnd > ${start})`
        )
        .join(" || ");
    const aligned = graph.transform(
        expanded,
        createFilter(
            {
                expr: `datum.cigarType == 'aligned' && (${overlaps})`,
            },
            compileExpression
        )
    );
    const ordered = graph.transform(
        aligned,
        createCollect({ sort: { field: ["chrom", "cigarStart"] } })
    );
    const sweep = graph.transform(
        ordered,
        createCoverage({ chrom: "chrom", start: "cigarStart", end: "cigarEnd" })
    );

    const reads = graph.collect(aligned, "blocks");
    const depth = graph.collect(sweep, "depth");
    /** @param {symbol} handle */
    function read(handle) {
        const state = graph.read(handle);
        if (state.status === "failed") throw state.error;
        if (state.status !== "ready") throw new Error("Missing BAM output");
        return state.snapshot;
    }
    let initial = true;
    /** @param {number} minMapq */
    return (minMapq) => {
        const start = performance.now();
        graph.settle({
            sources: initial
                ? new Map([
                      [
                          source,
                          {
                              status: "ready",
                              table: [{ key: null, blocks: [block] }],
                          },
                      ],
                  ])
                : undefined,
            parameters: new Map([[quality, minMapq]]),
        });
        initial = false;
        const settled = performance.now();
        const tables = {
            depth: compact(read(depth), ["coverage"], intervals),
            reads: compact(read(reads), ["lane"], intervals, [
                "strand",
                "mapq",
                "name",
            ]),
        };
        return {
            minMapq,
            tables,
            computeMs: settled - start,
            exportMs: performance.now() - settled,
        };
    };
}

/** @typedef {ReturnType<ReturnType<typeof createBamGraph>>} BamResult */
/** @param {BamResult} result */
export function buffers({ tables }) {
    return Object.values(tables).flatMap((table) =>
        Object.values(table.columns)
            .filter((col) => col instanceof Uint32Array)
            .map((col) => col.buffer)
    );
}
