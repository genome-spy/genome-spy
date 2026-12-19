import { physicalIndex, rowCount } from "../src/data/columnar/block.js";
import { bindField } from "../src/data/columnar/fields.js";
import { tableResult } from "../src/data/worker/region.js";

// These fields are nonnegative integers. Dictionary-code the other columns,
// including nullable quality and tag fields, to preserve null and undefined.
const integers = new Set([
    "start",
    "end",
    "coverage",
    "cigarStart",
    "cigarEnd",
    "cigarLength",
    "_lane",
    "count",
    "mismatchStart",
    "mismatchEnd",
    "mismatchCount0",
    "mismatchCount1",
    "_blockStart",
    "_span",
    "_mapqOrZero",
    "_clipBaseStart",
    "_clipBaseEnd",
    "_baseQualityForOpacity",
]);

/** @param {import("../src/data/columnar/collector.js").Snapshot} snapshot @param {string[]} fields */
function project(snapshot, fields) {
    const length = snapshot.rowCount;
    /** @type {Record<string,Uint32Array<ArrayBuffer>>} */
    const columns = {};
    /** @type {Record<string,unknown[]>} */
    const labels = {};
    for (const field of fields) {
        const values = (columns[field] = new Uint32Array(length));
        const codes = integers.has(field) ? undefined : new Map();
        let offset = 0;
        for (const { blocks } of snapshot.facets)
            for (const block of blocks) {
                const n = rowCount(block);
                if (!n) continue;
                const read = bindField(block, [field]);
                for (let i = 0; i < n; i++) {
                    const v = read(physicalIndex(block, i));
                    if (codes) {
                        if (!codes.has(v)) codes.set(v, codes.size);
                        values[offset++] = codes.get(v);
                    } else values[offset++] = v;
                }
            }
        if (codes) labels[field] = Array.from(codes.keys());
    }
    return { length, columns, labels };
}

/** @typedef {{length:number,columns:Record<string,Uint32Array>,labels:Record<string,unknown[]>}} ExportTable */

/** @typedef {ExportTable | import("../src/data/columnar/graph.js").StepFailure} PackedResult */

/** @param {ExportTable} table */
export function unpack({ length, columns, labels }) {
    /** @type {Record<string,Uint32Array|unknown[]>} */
    const decoded = { ...columns };
    for (const [name, values] of Object.entries(labels)) {
        const codes = columns[name];
        const column = (decoded[name] = new Array(length));
        for (let i = 0; i < codes.length; i++) column[i] = values[codes[i]];
    }
    return { length, columns: decoded };
}

/** Only transfer newly projected columns. The worker graph retains its inputs and results.
 * @param {import("../src/data/worker/region.js").Export[]} results
 * @param {string[][] | undefined} fields
 */
export function packRegion(results, fields) {
    /** @type {ArrayBuffer[]} */
    const transfer = [];
    if (!fields) {
        return {
            message: {
                outcome: { status: "batch", results: results.map(tableResult) },
            },
            transfer,
        };
    }

    const packed = results.map((item, i) => {
        if (item.status === "failed") return item;
        const { snapshot } = item;
        const table = snapshot.facets;
        if (table.length !== 1 || table[0].blocks.length > 1)
            throw Error("Expected one pileup facet and file.");
        const result = project(snapshot, fields[i]);
        for (const column of Object.values(result.columns))
            transfer.push(column.buffer);
        return result;
    });
    return { message: { packed }, transfer };
}
