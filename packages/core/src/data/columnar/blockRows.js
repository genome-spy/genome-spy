import { physicalIndex, rowCount, sharesRowStorage } from "./block.js";
import { bindField } from "./fields.js";
import { combineColumns } from "./nestedColumns.js";

/** @typedef {import("./table.js").Block} Block */
/** @typedef {import("./table.js").Columns} Columns */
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
 * A real facet is one partition. Otherwise, each contiguous run from a
 * physical file is a partition, including multiple blocks from that file.
 * @param {import("./table.js").Facet} facet
 * @returns {Generator<{file: unknown, blocks: readonly Block[]}, void>}
 */
export function* iterateFilePartitions({ key, blocks }) {
    let start = 0;
    let file = key === null ? blocks[0]?.file : undefined;
    if (key === null) {
        for (let i = 1; i < blocks.length; i++) {
            const nextFile = blocks[i].file;
            if (nextFile === file) continue;
            yield { file, blocks: blocks.slice(start, i) };
            start = i;
            file = nextFile;
        }
    }
    yield { file, blocks: start ? blocks.slice(start) : blocks };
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

/** @param {Block} first @param {Block} next */
function canCombine(first, next) {
    if (
        first.file === undefined ||
        first.file !== next.file ||
        first.root ||
        next.root
    )
        return false;
    const names = Object.keys(first.columns);
    const other = Object.keys(next.columns);
    return (
        names.length === other.length &&
        names.every((name, i) => name === other[i])
    );
}

/**
 * Publish physical rows in the order supplied by a sort, sample or merge.
 * Selections over shared storage only need row indices. When sources mix,
 * share a second index across all fields in the same file and record layout.
 * @param {number} length
 */
export function orderedOutput(length) {
    const rows = new Uint32Array(length);
    /** @type {Uint32Array | undefined} */
    let slots;

    /** @type {Block[]} */
    const output = [];
    /** @type {Block[]} */
    const sources = [];
    /** @type {Map<Block, number>} */
    const indices = new Map();
    let start = 0;
    let end = 0;

    function publish() {
        const first = sources[0];
        const selection = rows.subarray(start, end);
        if (sources.length === 1) {
            output.push({ ...first, selection });
        } else {
            const owners = slots.subarray(start, end);
            const columns = Object.fromEntries(
                Object.keys(first.columns).map((name) => [
                    name,
                    combineColumns(
                        sources.map((b) => b.columns[name]),
                        owners,
                        selection
                    ),
                ])
            );
            output.push({
                length: selection.length,
                columns,
                file: first.file,
            });
        }
        sources.length = 0;
        indices.clear();
        start = end;
    }

    /** @param {Block} block */
    function register(block) {
        const first = sources[0];
        if (first) {
            if (sharesRowStorage(first, block)) return 0;
            if (canCombine(first, block)) slots ??= new Uint32Array(length);
            else publish();
        }
        const slot = sources.length;
        sources.push(block);
        indices.set(block, slot);
        return slot;
    }

    return {
        /** @param {Block} block @param {number} row */
        add(block, row) {
            const slot = indices.get(block) ?? register(block);
            if (slots) slots[end] = slot;
            rows[end++] = row;
        },
        finish() {
            if (sources.length) publish();
            return output;
        },
    };
}

/**
 * @param {readonly BlockRow[]} rows
 * @param {(block: Block) => Block} [outputBlock] Includes any columns written by the transform.
 */
export function selectBlockRuns(rows, outputBlock) {
    const output = orderedOutput(rows.length);
    for (const { block, index } of rows)
        output.add(outputBlock ? outputBlock(block) : block, index);
    return output.finish();
}
