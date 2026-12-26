import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";

/** @param {import("../table.js").Table} table */
export function readRows(table) {
    const output = snapshot(table, 1);
    return Array.from({ length: output.rowCount }, (_, index) =>
        output.readRow(index)
    );
}

/**
 * @param {import("../operator.js").Operator} operator
 * @param {readonly Record<string, unknown>[]} rows
 * @param {import("../operator.js").Values} [values]
 */
export function runRows(operator, rows, values = {}) {
    return readRows(
        operator.run([{ key: null, blocks: [packRows(rows)] }], values, {})
    );
}
