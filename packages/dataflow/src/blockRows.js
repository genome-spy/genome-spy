import { physicalIndex, rowCount } from "./block.js";
import { bindField } from "./fields.js";

/** @typedef {import("./block.js").Block} Block */
/** @typedef {Readonly<{block: Block, index: number}>} BlockRow */

/** @param {readonly Block[]} blocks @returns {IterableIterator<BlockRow>} */
export function* blockRows(blocks) {
    for (const block of blocks) {
        for (let i = 0, count = rowCount(block); i < count; i++) {
            yield { block, index: physicalIndex(block, i) };
        }
    }
}

/** @param {readonly string[]} path */
export function bindBlockRowField(path) {
    /** @type {WeakMap<Block, ReturnType<typeof bindField>>} */
    const readers = new WeakMap();
    return (/** @type {BlockRow} */ { block, index }) => {
        let read = readers.get(block);
        if (!read) {
            read = bindField(block, path);
            readers.set(block, read);
        }
        return read(index);
    };
}

/**
 * Publish ordered runs as selections over existing columns. Runs remember
 * their physical file, even when a logical ordering interleaves several files.
 * @param {readonly BlockRow[]} rows
 * @returns {Block[]}
 */
export function selectBlockRuns(rows) {
    /** @type {Block[]} */
    const blocks = [];
    let start = 0;
    while (start < rows.length) {
        const { block } = rows[start];
        let end = start + 1;
        while (end < rows.length && rows[end].block === block) end++;

        const selection = new Uint32Array(end - start);
        for (let i = start; i < end; i++) selection[i - start] = rows[i].index;
        blocks.push({ ...block, selection });
        start = end;
    }
    return blocks;
}
