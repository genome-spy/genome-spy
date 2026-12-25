import { gatherColumn, gatherFields, readFields } from "./nestedColumns.js";

/** @typedef {import("./nestedColumns.js").List} List */
/** @typedef {ArrayBufferView & {readonly length: number, [row: number]: unknown}} TypedColumn */
// Arrow also returns iterable array-like objects. Columns must be valid WeakMap keys.
/** @typedef {object & ArrayLike<unknown> & Iterable<unknown>} ArrayColumn */
/** @typedef {(ArrayColumn | TypedColumn) & {readonly kind?: never}} FlatColumn */
/** @typedef {FlatColumn | import("./dictionaryColumn.js").DictionaryColumn | import("./lazyStringColumn.js").LazyStringColumn | import("./nestedColumns.js").Indexed | import("./nestedColumns.js").Struct | List} Column */
/** @typedef {Readonly<Record<string, Column>>} Columns */
/** @typedef {Readonly<{length: number, columns: Columns, unprojectedFields?: readonly string[], selection?: Uint32Array, file?: unknown, root?: List}>} Block */
/** @typedef {Readonly<{key: readonly unknown[] | null, blocks: readonly Block[], metadata?: Readonly<Record<string, unknown>>}>} Facet */
/** @typedef {readonly Facet[]} Table */

// Selection buffers are immutable after publication and can be shared by blocks.
/** @type {WeakSet<Uint32Array>} */
const uniqueSelections = new WeakSet();

/** @param {Block} block */
export function rowCount(block) {
    return block.selection?.length ?? block.length;
}

/** @param {Block} block @param {number} index */
export function physicalIndex(block, index) {
    return block.selection?.[index] ?? index;
}

/** @param {Block} block */
function recordColumnEntries(block) {
    if (block.root)
        throw new Error("Flatten a root list before reading record rows.");
    return Object.entries(block.columns);
}

/** @param {Block} block @param {number} row Physical row index. */
export function materializeRow(block, row) {
    return readFields(recordColumnEntries(block), row);
}

/** @param {Block} block */
export function bindRowMaterializer(block) {
    const entries = recordColumnEntries(block);
    return (/** @type {number} */ row) => readFields(entries, row);
}

/** @param {readonly Block[]} blocks */
export function* materializeRows(blocks) {
    for (const block of blocks) {
        const length = rowCount(block);
        if (!length) continue;
        const entries = recordColumnEntries(block);
        for (let i = 0; i < length; i++) {
            yield readFields(entries, physicalIndex(block, i));
        }
    }
}

/** @param {Table} table @param {(block: Block, facet: Facet) => Block} run */
export function mapBlocks(table, run) {
    return table.map((facet) => ({
        ...facet,
        blocks: facet.blocks.map((block) => run(block, facet)),
    }));
}

/** @param {Uint32Array} selection @param {number} physicalLength */
function hasRepeatedIndices(selection, physicalLength) {
    // Bound the bitmap to eight bytes per selected row.
    if (physicalLength > selection.length * 64) {
        return new Set(selection).size !== selection.length;
    }

    const seen = new Uint8Array(Math.ceil(physicalLength / 8));
    for (let i = 0; i < selection.length; i++) {
        const row = selection[i];
        const byte = row >>> 3;
        const bit = 1 << (row & 7);
        if (seen[byte] & bit) return true;
        seen[byte] |= bit;
    }
    return false;
}

/** @param {Block} block @returns {Block} */
export function separateRepeatedRows(block) {
    const selection = block.selection;
    if (!selection || uniqueSelections.has(selection)) return block;

    // A strictly increasing selection is already unique.
    let i = 1;
    while (i < selection.length && selection[i - 1] < selection[i]) i++;
    if (i >= selection.length || !hasRepeatedIndices(selection, block.length)) {
        uniqueSelections.add(selection);
        return block;
    }
    return gatherBlock(block, selection);
}

/**
 * A sort can split one physical file into many short runs. Before allocating
 * physical output columns per run, compact when the selected input cells
 * cost fewer slots than the unused cells in the new columns.
 * @param {Block} block
 * @param {number} outputs
 */
export function compactSparseBlock(block, outputs) {
    const { selection, columns } = block;
    if (!selection || selection.length >= block.length) return block;
    const holes = (block.length - selection.length) * outputs;
    return selection.length * Object.keys(columns).length < holes
        ? gatherBlock(block, selection)
        : block;
}

/**
 * Prepare one writable slot per logical occurrence when repeated rows can
 * receive different values. Bind readers against the returned block.
 * @param {Block} block
 * @param {number} outputs
 */
export function prepareRowOutputs(block, outputs) {
    return separateRepeatedRows(compactSparseBlock(block, outputs));
}

/** @param {Block} block @param {Uint32Array} selection @returns {Block} */
export function gatherBlock(block, selection) {
    const { root } = block;
    return {
        ...block,
        length: selection.length,
        selection: undefined,
        columns: gatherFields(block.columns, selection),
        root: root && /** @type {List} */ (gatherColumn(root, selection)),
    };
}

/** @param {Block} left @param {Block} right */
export function sharesRowStorage(left, right) {
    return (
        left.columns === right.columns &&
        left.length === right.length &&
        left.root === right.root &&
        left.file === right.file
    );
}
