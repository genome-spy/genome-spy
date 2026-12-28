import { compactSparseBlock, mapBlocks } from "./block.js";
import { bindField, markDenseColumn } from "./fields.js";
import { preserveOrdering } from "./ordering.js";

/**
 * The callback returns a fresh column of block.length and writes every selected
 * physical index. Repeated visits to the same row share the result.
 * @param {import("./table.js").Table} table
 * @param {import("./fields.js").FieldPath} path
 * @param {string} as
 * @param {(block: import("./table.js").Block, read: ReturnType<typeof bindField>) => import("./table.js").Column} compute
 */
export function mapBlockField(table, path, as, compute) {
    const output = mapBlocks(table, (source) => {
        const block = compactSparseBlock(source, 1);
        const column = compute(block, bindField(block, path));
        if (Array.isArray(column)) markDenseColumn(column, block.selection);
        return { ...block, columns: { ...block.columns, [as]: column } };
    });
    return preserveOrdering(table, output, { writtenFields: [as] });
}
