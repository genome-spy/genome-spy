import { tableFromIPC } from "@uwdata/flechette";
import { markDenseColumn } from "../columnar/fields.js";
import { packRows } from "../columnar/fromRows.js";

/**
 * @param {ArrayBuffer | Uint8Array | Uint8Array[]} data
 */
export function readArrow(data) {
    // Flechette creates typed-array views over the input. Copy misaligned views
    // so Arrow's 8-byte alignment does not depend on the caller's byte offset.
    if (data instanceof Uint8Array && data.byteOffset % 8 !== 0) {
        data = new Uint8Array(data);
    }

    return tableFromIPC(data).toArray();
}

/**
 * Decode a URL response owned by the source. Flechette can use typed views
 * into that buffer for columns with matching layout.
 * @param {ArrayBuffer} buffer
 * @returns {import("../columnar/block.js").Block}
 */
export function readArrowColumns(buffer) {
    const table = tableFromIPC(buffer);
    const length = table.numRows;
    if (!length) return { length, columns: {} };

    // Flechette assigns fields onto an ordinary object in both materializers.
    // Keep the existing row boundary behavior for this special property name.
    if (table.names.includes("__proto__")) return packRows(table.toArray());

    const columns = table.toColumns();
    for (const column of Object.values(columns)) markDenseColumn(column);
    return { length, columns };
}
