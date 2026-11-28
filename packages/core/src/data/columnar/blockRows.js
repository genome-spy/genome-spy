import { physicalIndex, rowCount } from "./block.js";
import { bindField } from "./fields.js";

/** @typedef {import("./block.js").Block} Block */
/** @typedef {import("./block.js").Columns} Columns */
/** @typedef {Readonly<{block: Block, index: number}>} BlockRow */

/** @param {readonly Block[]} blocks @returns {IterableIterator<BlockRow>} */
export function* blockRows(blocks) {
    for (const block of blocks) {
        for (let i = 0, count = rowCount(block); i < count; i++) {
            yield { block, index: physicalIndex(block, i) };
        }
    }
}

/**
 * Bind readers once for each column set. Sorted runs can share that set while
 * carrying distinct selections, so the logical block is not the cache key.
 * @template T
 * @param {(block: Block) => T} bind
 */
function bindByColumnSet(bind) {
    /** @type {WeakMap<Columns, T>} */
    const readers = new WeakMap();
    return (/** @type {Block} */ block) => {
        let read = readers.get(block.columns);
        if (read === undefined) {
            read = bind(block);
            readers.set(block.columns, read);
        }
        return read;
    };
}

/** @param {readonly string[]} path */
export function bindSharedField(path) {
    return bindByColumnSet((block) => bindField(block, path));
}

/** @param {readonly (readonly string[] | undefined)[]} paths */
export function bindSharedFields(paths) {
    return bindByColumnSet((block) =>
        paths.map((path) => path && bindField(block, path))
    );
}

/** @param {readonly string[]} path */
export function bindBlockRowField(path) {
    const bind = bindSharedField(path);
    return (/** @type {BlockRow} */ { block, index }) => bind(block)(index);
}

/**
 * Publish ordered runs as selections over existing columns. Runs remember
 * their physical file, even when a logical ordering interleaves several files.
 * @param {readonly BlockRow[]} rows
 * @param {(block: Block) => Block} [outputBlock] Replaces the columns for a sorted run.
 * @returns {Block[]}
 */
export function selectBlockRuns(rows, outputBlock) {
    /** @type {Block[]} */
    const blocks = [];
    let start = 0;
    while (start < rows.length) {
        const { block } = rows[start];
        let end = start + 1;
        while (end < rows.length && rows[end].block === block) end++;

        const selection = new Uint32Array(end - start);
        for (let i = start; i < end; i++) selection[i - start] = rows[i].index;
        blocks.push({
            ...(outputBlock ? outputBlock(block) : block),
            selection,
        });
        start = end;
    }
    return blocks;
}
