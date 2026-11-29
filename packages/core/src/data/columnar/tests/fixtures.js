import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";

/** @param {import("../block.js").Table} table */
export function readRows(table) {
    const output = snapshot(table, 1);
    return Array.from({ length: output.rowCount }, (_, index) =>
        output.readRow(index)
    );
}

/**
 * @param {import("../graph.js").Operator} operator
 * @param {readonly Record<string, unknown>[]} rows
 * @param {import("../graph.js").Values} [values]
 */
export function runRows(operator, rows, values = {}) {
    return readRows(
        operator.run([{ key: null, blocks: [packRows(rows)] }], values, {})
    );
}
