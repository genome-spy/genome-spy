/** @typedef {ReadonlyArray<unknown> | ArrayLike<number | bigint>} Column */
/** @typedef {Readonly<Record<string, Column>>} Columns */
/** @typedef {Readonly<{length: number, columns: Columns, selection?: Uint32Array, file?: unknown}>} Block */
/** @typedef {Readonly<{key: readonly unknown[] | null, blocks: readonly Block[]}>} Facet */
/** @typedef {readonly Facet[]} Table */

/** @param {Block} block */
export function rowCount(block) {
    return block.selection?.length ?? block.length;
}

/** @param {Block} block @param {number} index */
export function physicalIndex(block, index) {
    return block.selection?.[index] ?? index;
}

/** @param {Block} block @param {number} row Physical row index. */
export function materializeRow(block, row) {
    return Object.fromEntries(
        Object.entries(block.columns)
            .filter(([, column]) => Object.hasOwn(column, row))
            .map(([name, column]) => [name, column[row]])
    );
}

/** @param {Table} table @param {(block: Block) => Block} run */
export function mapBlocks(table, run) {
    return table.map(({ key, blocks }) => ({ key, blocks: blocks.map(run) }));
}
