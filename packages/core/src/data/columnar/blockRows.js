import { physicalIndex, rowCount } from "./block.js";
import { bindField, markDenseColumn } from "./fields.js";
import {
    allocateDictionaryCodes,
    dictionaryColumn,
    isDictionaryColumn,
    isValidCode,
} from "./dictionaryColumn.js";
import { hasCell, isList, isStruct, readCell } from "./nestedColumns.js";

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
        !(
            hasDictionaryCandidate ??
            Object.values(first.columns).some(isDictionaryColumn)
        )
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
    if (
        runs < 32 ||
        runs * 32 < length ||
        !blocks
            .values()
            .some((block) =>
                Object.values(block.columns).some(isDictionaryColumn)
            )
    )
        return;

    const names = Object.keys(first.columns);
    for (const block of blocks) {
        const entries = Object.entries(block.columns);
        if (
            block.root ||
            entries.length !== names.length ||
            entries.some(
                ([name, column], i) =>
                    name !== names[i] || isList(column) || isStruct(column)
            )
        )
            return;
    }

    const dictionaries = names.map((name) => {
        const column = first.columns[name];
        if (
            isDictionaryColumn(column) &&
            blocks.values().every((block) => {
                const lane = block.columns[name];
                return (
                    isDictionaryColumn(lane) &&
                    lane.dictionary === column.dictionary &&
                    lane.length === block.length
                );
            })
        )
            return column.dictionary;
    });
    const lanes = dictionaries.map((dictionary) =>
        dictionary ? undefined : new Array(length)
    );
    const dense = names.map(() => true);
    for (let i = 0; i < length; i++) {
        const { columns } = blockFor(rows[i]);
        const row = indexFor(rows[i]);
        for (let j = 0; j < names.length; j++) {
            if (!lanes[j]) continue;
            const column = columns[names[j]];
            if (hasCell(column, row)) lanes[j][i] = readCell(column, row);
            else dense[j] = false;
        }
    }
    const columns = Object.fromEntries(
        names.map((name, i) => {
            if (dictionaries[i]) {
                return [
                    name,
                    gatherSharedDictionary(
                        length,
                        (index) =>
                            /** @type {import("./dictionaryColumn.js").DictionaryColumn} */ (
                                blockFor(rows[index]).columns[name]
                            ),
                        (index) => indexFor(rows[index]),
                        dictionaries[i]
                    ),
                ];
            }
            if (dense[i]) markDenseColumn(lanes[i]);
            return [name, lanes[i]];
        })
    );
    return { length, file: first.file, columns };
}

/**
 * @param {number} length
 * @param {(index: number) => import("./dictionaryColumn.js").DictionaryColumn} columnAt
 * @param {(index: number) => number} rowAt
 * @param {import("./dictionaryColumn.js").Dictionary} dictionary
 */
function gatherSharedDictionary(length, columnAt, rowAt, dictionary) {
    const codes = allocateDictionaryCodes(length, dictionary.length);
    /** @type {Uint8Array | undefined} */
    let validity;
    for (let i = 0; i < length; i++) {
        const column = columnAt(i);
        const row = rowAt(i);
        if (!column.validity || isValidCode(column.validity, row)) {
            codes[i] = column.codes[row];
        } else {
            validity ??= new Uint8Array(Math.ceil(length / 8)).fill(255);
            validity[i >>> 3] &= ~(1 << (i & 7));
        }
    }
    return dictionaryColumn(codes, dictionary, validity);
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

    /** @type {Block[]} */
    const blocks = [];
    let start = 0;
    while (start < rows.length) {
        const block = blockFor(rows[start]);
        let end = start + 1;
        while (end < rows.length && blockFor(rows[end]) === block) end++;

        const selection = new Uint32Array(end - start);
        for (let i = start; i < end; i++)
            selection[i - start] = indexFor(rows[i]);
        blocks.push({
            ...(outputBlock ? outputBlock(block) : block),
            selection,
        });
        start = end;
    }
    return blocks;
}
