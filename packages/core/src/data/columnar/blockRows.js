import { physicalIndex, rowCount } from "./block.js";
import { bindField, getDictionaryColumn, markDenseColumn } from "./fields.js";
import {
    allocateDictionaryCodes,
    dictionaryColumn,
    invalidateCode,
    isDictionaryColumn,
    isValidCode,
} from "./dictionaryColumn.js";
import { hasCell, isList, isStruct, readCell } from "./nestedColumns.js";

/** @typedef {import("./block.js").Block} Block */
/** @typedef {import("./block.js").Columns} Columns */
/** @typedef {import("./dictionaryColumn.js").Dictionary} Dictionary */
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
 * @param {import("./block.js").Facet} facet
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

/** @param {Block} block */
export function hasDictionaryColumns(block) {
    return Object.values(block.columns).some(isDictionaryColumn);
}

/**
 * Keep shared dictionaries of any size. For distinct dictionaries, keep
 * the union byte-sized and limit the number and total size of remap tables.
 * @param {Block} first
 * @param {Set<Block>} blocks
 * @param {string} name
 * @param {number} length
 * @returns {{dictionary: Dictionary, remaps?: Map<Dictionary, Uint8Array>} | undefined}
 */
function gatherDictionary(first, blocks, name, length) {
    const dictionary = getDictionaryColumn(first, name)?.dictionary;
    if (!dictionary) return;
    let shared = true;
    for (const block of blocks) {
        const source = getDictionaryColumn(block, name)?.dictionary;
        if (!source) return;
        if (source !== dictionary) shared = false;
    }
    if (shared) return { dictionary };

    /** @type {Map<Dictionary, Uint8Array>} */
    const remaps = new Map();
    /** @type {Map<string | null, number>} */
    const slots = new Map();
    let remaining = length;
    for (const block of blocks) {
        const source = getDictionaryColumn(block, name).dictionary;
        if (remaps.has(source)) continue;
        if (
            remaps.size === 256 ||
            source.length > 256 ||
            source.length > remaining
        )
            return;
        remaining -= source.length;
        const remap = new Uint8Array(source.length);
        for (let i = 0; i < source.length; i++) {
            const label = source[i];
            let code = slots.get(label);
            if (code === undefined) {
                if (slots.size === 256) return;
                code = slots.size;
                slots.set(label, code);
            }
            remap[i] = code;
        }
        remaps.set(source, remap);
    }
    return { dictionary: Array.from(slots.keys()), remaps };
}

/**
 * Arrow batches from one file may alternate row by row after a global sort.
 * Gather the logical values when selections would produce many tiny blocks.
 * @template Row
 * @param {ArrayLike<Row>} rows
 * @param {(row: Row) => Block} blockFor
 * @param {(row: Row) => number} indexFor
 * @param {boolean} [hasDictionaryCandidate] Whether any available block contains a dictionary.
 * @returns {Block | undefined}
 */
function gatherInterleavedDictionaryRows(
    rows,
    blockFor,
    indexFor,
    hasDictionaryCandidate
) {
    const { length } = rows;
    if (length < 32) return;
    const first = blockFor(rows[0]);
    if (
        first.file === undefined ||
        !(hasDictionaryCandidate ?? hasDictionaryColumns(first))
    )
        return;

    const blocks = new Set([first]);
    let previous = first;
    let runs = 1;
    for (let i = 1; i < length; i++) {
        const block = blockFor(rows[i]);
        if (block === previous) continue;
        if (block.file !== first.file) return;
        blocks.add(block);
        previous = block;
        runs++;
    }
    if (runs < 32 || runs * 32 < length) return;

    const names = Object.keys(first.columns);
    let hasDictionary = false;
    for (const block of blocks) {
        const entries = Object.entries(block.columns);
        if (block.root || entries.length !== names.length) return;
        for (const [i, [name, column]] of entries.entries()) {
            if (name !== names[i] || isList(column) || isStruct(column)) return;
            hasDictionary ||= isDictionaryColumn(column);
        }
    }
    if (!hasDictionary) return;

    /** @type {{name: string, values: unknown[], dense: boolean}[]} */
    const plain = [];
    const columns = Object.fromEntries(
        names.map((name) => {
            const encoding = gatherDictionary(first, blocks, name, length);
            if (encoding) {
                const { dictionary, remaps } = encoding;
                const codes = allocateDictionaryCodes(
                    length,
                    dictionary.length
                );
                /** @type {Uint8Array | undefined} */
                let validity;
                for (let i = 0; i < length; i++) {
                    const row = indexFor(rows[i]);
                    const lane =
                        /** @type {import("./dictionaryColumn.js").DictionaryColumn} */ (
                            blockFor(rows[i]).columns[name]
                        );
                    if (lane.validity && !isValidCode(lane.validity, row)) {
                        validity = invalidateCode(validity, length, i);
                    } else {
                        const code = lane.codes[row];
                        codes[i] = remaps
                            ? remaps.get(lane.dictionary)[code]
                            : code;
                    }
                }
                return [name, dictionaryColumn(codes, dictionary, validity)];
            }

            const values = new Array(length);
            plain.push({ name, values, dense: true });
            return [name, values];
        })
    );
    for (let i = 0; i < length; i++) {
        const { columns } = blockFor(rows[i]);
        const row = indexFor(rows[i]);
        for (const lane of plain) {
            const column = columns[lane.name];
            // Numeric sort keys in typed arrays have no holes or encoded cells.
            if (ArrayBuffer.isView(column) && row >= 0 && row < column.length)
                lane.values[i] = column[row];
            else if (hasCell(column, row))
                lane.values[i] = readCell(column, row);
            else lane.dense = false;
        }
    }
    for (const { dense, values } of plain) if (dense) markDenseColumn(values);
    return { length, file: first.file, columns };
}

/**
 * @param {readonly BlockRow[]} rows
 * @param {(block: Block) => Block} [outputBlock] Replaces the columns for a sorted run.
 * @param {boolean} [hasDictionaryCandidate] Whether any available block contains a dictionary.
 */
export function selectBlockRuns(rows, outputBlock, hasDictionaryCandidate) {
    return selectOrderedRows(
        rows,
        (row) => row.block,
        (row) => row.index,
        hasDictionaryCandidate,
        outputBlock
    );
}

/**
 * Publish ordered runs as selections over their original file blocks.
 * Coalesce highly interleaved dictionary batches when they share one file.
 * @template Row
 * @param {ArrayLike<Row>} rows
 * @param {(row: Row) => Block} blockFor
 * @param {(row: Row) => number} indexFor
 * @param {boolean} [hasDictionaryCandidate]
 * @param {(block: Block) => Block} [outputBlock]
 * @returns {Block[]}
 */
export function selectOrderedRows(
    rows,
    blockFor,
    indexFor,
    hasDictionaryCandidate,
    outputBlock
) {
    const gathered = gatherInterleavedDictionaryRows(
        rows,
        outputBlock ? (row) => outputBlock(blockFor(row)) : blockFor,
        indexFor,
        hasDictionaryCandidate
    );
    if (gathered) return [gathered];

    const indices = new Uint32Array(rows.length);
    /** @type {Block[]} */
    const blocks = [];
    let start = 0;
    while (start < rows.length) {
        const block = blockFor(rows[start]);
        let end = start;
        do {
            indices[end] = indexFor(rows[end]);
            end++;
        } while (end < rows.length && blockFor(rows[end]) === block);
        blocks.push({
            ...(outputBlock ? outputBlock(block) : block),
            selection: indices.subarray(start, end),
        });
        start = end;
    }
    return blocks;
}
