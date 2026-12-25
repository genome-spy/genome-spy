import { compactSparseBlock, mapBlocks, prepareRowOutputs } from "./block.js";
import { bindField, markDenseColumn } from "./fields.js";
import { preserveOrdering } from "./ordering.js";

/**
 * The callback returns a fresh column of block.length and writes every selected
 * physical index. Set perOccurrence if repeated visits need different values.
 * A selection without repeated indices can stay in place in either mode.
 * @param {import("./block.js").Table} table
 * @param {import("./fields.js").FieldPath} path
 * @param {string} as
 * @param {(block: import("./block.js").Block, read: ReturnType<typeof bindField>) => import("./block.js").Column} compute
 * @param {{perOccurrence?: boolean}} [options]
 */
export function mapBlockField(table, path, as, compute, options = {}) {
    const prepare = options.perOccurrence
        ? prepareRowOutputs
        : compactSparseBlock;
    const output = mapBlocks(table, (source) => {
        const block = prepare(source, 1);
        const column = compute(block, bindField(block, path));
        if (Array.isArray(column)) markDenseColumn(column, block.selection);
        return { ...block, columns: { ...block.columns, [as]: column } };
    });
    return preserveOrdering(table, output, { writtenFields: [as] });
}
