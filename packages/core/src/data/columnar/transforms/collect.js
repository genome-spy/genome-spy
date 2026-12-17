import { accessor, compare } from "vega-util";
import { physicalIndex, rowCount } from "../block.js";
import {
    bindSharedField,
    hasDictionaryColumns,
    selectOrderedRows,
} from "../blockRows.js";
import {
    fieldPath,
    getColumn,
    getDenseFlatColumn,
    getDictionaryColumn,
} from "../fields.js";
import { isValidCode } from "../dictionaryColumn.js";
import partitionRows, { getDictionaryGroup } from "../kernels/partitionRows.js";
import {
    decodedStringValues,
    isLazyStringColumn,
    materializeStringBacking,
} from "../lazyStringColumn.js";
import { hasNumericOrder } from "../ordering.js";
import { radixSortIntoLookupArray } from "../../../utils/radixSort.js";

/** @typedef {import("../block.js").Block} Block */
/** @typedef {(row: number) => any} Read */
/** @typedef {(reader: (block: Block) => Read) => Read} Bind */
/** @typedef {"ascending" | "descending"} Order */
/** @typedef {{field: string | string[], order?: Order | Order[], numeric?: boolean}} Sort */

/**
 * Give each logical occurrence an ordinal and keep its physical address in
 * typed arrays. Repeated selections still have distinct ordinals.
 * @param {readonly Block[]} blocks
 * @param {boolean} [includeOrdinals]
 */
function indexRows(blocks, includeOrdinals = true) {
    const length = blocks.reduce((sum, block) => sum + rowCount(block), 0);
    /** @type {number[]} */
    const rows = includeOrdinals ? new Array(length) : [];
    if (blocks.length === 1) {
        const [block] = blocks;
        const sourceSelection = block.selection;
        for (let i = 0; i < rows.length; i++) rows[i] = i;
        return {
            rows,
            /** @type {Bind} */
            bind(reader) {
                const read = reader(block);
                return sourceSelection
                    ? (row) => read(sourceSelection[row])
                    : read;
            },
            /** @param {ArrayLike<number>} ordered */
            select(ordered) {
                if (!ordered.length) return [];
                const selection = new Uint32Array(ordered.length);
                if (sourceSelection) {
                    for (let i = 0; i < selection.length; i++) {
                        selection[i] = sourceSelection[ordered[i]];
                    }
                } else {
                    selection.set(ordered);
                }
                return [{ ...block, selection }];
            },
        };
    }

    const blockAt = new Uint32Array(length);
    const indexAt = new Uint32Array(length);
    const hasDictionaryCandidate = blocks.some(hasDictionaryColumns);
    let offset = 0;
    for (let blockIndex = 0; blockIndex < blocks.length; blockIndex++) {
        const block = blocks[blockIndex];
        const count = rowCount(block);
        blockAt.fill(blockIndex, offset, offset + count);
        for (let index = 0; index < count; index++, offset++) {
            if (includeOrdinals) rows[offset] = offset;
            indexAt[offset] = physicalIndex(block, index);
        }
    }

    return {
        rows,
        /** @type {Bind} */
        bind(reader) {
            const reads = blocks.map(reader);
            return (row) => reads[blockAt[row]](indexAt[row]);
        },
        /** @param {ArrayLike<number>} ordered */
        select(ordered) {
            return selectOrderedRows(
                ordered,
                (row) => blocks[blockAt[row]],
                (row) => indexAt[row],
                hasDictionaryCandidate
            );
        },
    };
}

/**
 * Group a small dictionary over one physical block. Resolve labels when a code
 * is first used so duplicate labels and nulls still share a logical group.
 * @param {Block} block
 * @param {import("../dictionaryColumn.js").DictionaryColumn} column
 * @param {(rows: number[]) => void} [sortGroup]
 */
function collectDictionaryGroups(
    block,
    { codes, dictionary, validity },
    sortGroup
) {
    /** @type {number[][]} */
    const slots = new Array(dictionary.length);
    /** @type {Map<import("../dictionaryColumn.js").DictionaryValue, number[]>} */
    const groups = new Map();
    const selection = block.selection;
    for (let i = 0, length = rowCount(block); i < length; i++) {
        const row = selection ? selection[i] : i;
        const code = !validity || isValidCode(validity, row) ? codes[row] : -1;
        let rows = slots[code];
        if (!rows)
            slots[code] = rows = getDictionaryGroup(
                dictionary,
                code,
                groups,
                () => /** @type {number[]} */ ([])
            );
        rows.push(row);
    }
    return Array.from(groups, ([label, rows]) => {
        sortGroup?.(rows);
        return {
            key: [label],
            blocks: [{ ...block, selection: Uint32Array.from(rows) }],
        };
    });
}

/**
 * Gather one key per logical occurrence, preserving selections.
 * @param {readonly Block[]} blocks
 * @param {string} name
 */
function unsignedKeys(blocks, name) {
    const columns = blocks.map((block) => getDenseFlatColumn(block, name));
    if (!columns.every((column) => column instanceof Uint32Array))
        return undefined;
    if (blocks.length === 1 && !blocks[0].selection) return columns[0];

    const keys = new Uint32Array(
        blocks.reduce((sum, block) => sum + rowCount(block), 0)
    );
    let offset = 0;
    for (let i = 0; i < blocks.length; i++) {
        const { selection } = blocks[i];
        const column = columns[i];
        if (selection) {
            for (const row of selection) keys[offset++] = column[row];
        } else {
            keys.set(column, offset);
            offset += column.length;
        }
    }
    return keys;
}

/** @param {Uint32Array} keys @param {boolean} descending */
function orderedKeys(keys, descending) {
    for (let i = 1; i < keys.length; i++)
        if (descending ? keys[i - 1] < keys[i] : keys[i - 1] > keys[i])
            return false;
    return true;
}

/** @param {number[]} rows @param {Read} read @param {boolean} descending */
function hasOrderedNumericRows(rows, read, descending) {
    let previous = descending ? Infinity : -Infinity;
    for (const row of rows) {
        const key = read(row);
        // Leave missing or coercible keys to the existing comparator.
        if (
            !Number.isFinite(key) ||
            (descending ? key > previous : key < previous)
        )
            return false;
        previous = key;
    }
    return true;
}

/** @param {readonly string[]} path @param {boolean} bulk */
function bindSortField(path, bulk) {
    const bind = bindSharedField(path);
    return (/** @type {Block} */ block) => {
        const column = getColumn(block, path[0]);
        if (!isLazyStringColumn(column)) return bind(block);

        if (bulk && !column.selection && rowCount(block) === block.length) {
            const values = materializeStringBacking(column);
            return (/** @type {number} */ row) => values[row];
        }

        // Sparse sorts revisit rows, and secondary keys may never be compared.
        const read = bind(block);
        if (decodedStringValues(column)) return read;
        const keys = new Map();
        return (/** @type {number} */ row) => {
            if (!keys.has(row)) keys.set(row, read(row));
            return keys.get(row);
        };
    };
}

/**
 * Compare the same keys as Core's Collector. The single top-level field path
 * uses its numeric subtraction rule, including comparisons that produce NaN.
 *
 * To certify groups from a sort, scan the sorted facet in logical order for
 * adjacent changes in the exact sort keys. Defer and cache the scan until a
 * consumer requests those keys. A value-only rewrite can share the proof.
 * Require comparator ties to agree with grouping equality. Accept only
 * finite numbers for subtraction, which would otherwise tie 1 and "1".
 * The lexicographic comparator can also use homogeneous string columns.
 * @param {Sort} sort
 * @param {import("../fields.js").LocateField} locate
 * @param {boolean} wholeFacet
 */
function compileSort(sort, locate, wholeFacet) {
    const fields = Array.isArray(sort.field) ? sort.field : [sort.field];
    const paths = fields.map((field, i) => locate(field, "field", i, sort));
    const readers = paths.map((path, i) =>
        bindSortField(path, wholeFacet && i === 0 && path.length === 1)
    );
    const firstOrder = Array.isArray(sort.order) ? sort.order[0] : sort.order;
    const numericOrder =
        sort.numeric !== false &&
        paths.length === 1 &&
        paths[0].length === 1 &&
        !fields[0].includes(".")
            ? { path: paths[0], descending: firstOrder === "descending" }
            : undefined;

    return {
        numericOrder,
        numericReader: numericOrder && readers[0],
        /** @param {Bind} bind */
        compare(bind) {
            const reads = readers.map(bind);
            if (numericOrder) {
                const read = reads[0];
                const sign = numericOrder.descending ? -1 : 1;
                return (/** @type {number} */ a, /** @type {number} */ b) =>
                    sign * (read(a) - read(b));
            }
            return compare(
                reads.map((read) => accessor(read, [])),
                sort.order
            );
        },
    };
}

/** @param {ReturnType<typeof compileSort>} order @param {Bind} bind */
function bindGroupSort(order, bind) {
    const compareRows = order.compare(bind);
    const readKey = order.numericReader && bind(order.numericReader);
    const descending = order.numericOrder?.descending ?? false;
    return (/** @type {number[]} */ rows) => {
        if (!readKey || !hasOrderedNumericRows(rows, readKey, descending))
            rows.sort(compareRows);
    };
}

/**
 * @param {{groupby?: readonly string[], sort?: Sort}} [spec]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
 */
export function createCollect({ groupby = [], sort } = {}, locate = fieldPath) {
    const order = sort && compileSort(sort, locate, !groupby.length);
    const groupPaths = groupby.map((name, i) => locate(name, "groupby", i));
    const groupReaders = groupPaths.map(bindSharedField);
    const dictionaryKey =
        groupPaths.length === 1 && groupPaths[0].length === 1
            ? groupPaths[0][0]
            : undefined;

    return {
        name: "collect",
        run(table) {
            if (groupReaders.length) {
                const blocks = table.flatMap(({ blocks }) => blocks);
                if (dictionaryKey !== undefined && blocks.length === 1) {
                    const block = blocks[0];
                    const column = getDictionaryColumn(block, dictionaryKey);
                    if (column && column.dictionary.length <= 256) {
                        const sortGroup =
                            order &&
                            bindGroupSort(order, (reader) => reader(block));
                        return collectDictionaryGroups(
                            block,
                            column,
                            sortGroup
                        );
                    }
                }
                const input = indexRows(blocks);
                const groupKeys = groupReaders.map(input.bind);
                const sortGroup = order && bindGroupSort(order, input.bind);
                /** @type {Map<string, {key: unknown[], rows: number[]}>} */
                const groups = new Map();
                for (const group of partitionRows(input.rows, groupKeys)) {
                    const key = groupKeys.map((read) => read(group[0]));
                    const identity = JSON.stringify(key);
                    const previous = groups.get(identity);
                    groups.set(identity, {
                        key: previous?.key ?? key,
                        rows: group,
                    });
                }
                return Array.from(groups.values(), ({ key, rows }) => {
                    sortGroup?.(rows);
                    return { key, blocks: input.select(rows) };
                });
            }
            if (!order) return table;
            return table.map((facet) => {
                if (
                    order.numericOrder &&
                    hasNumericOrder(facet, order.numericOrder)
                )
                    return facet;
                const numeric = order.numericOrder;
                const keys =
                    numeric && unsignedKeys(facet.blocks, numeric.path[0]);
                if (keys && keys.length >= 2) {
                    if (orderedKeys(keys, numeric.descending)) return facet;
                    const input = indexRows(facet.blocks, false);
                    return {
                        ...facet,
                        blocks: input.select(
                            radixSortIntoLookupArray(keys, numeric.descending)
                        ),
                    };
                }
                const input = indexRows(facet.blocks);
                return input.rows.length < 2
                    ? facet
                    : {
                          ...facet,
                          blocks: input.select(
                              input.rows.sort(order.compare(input.bind))
                          ),
                      };
            });
        },
    };
}
