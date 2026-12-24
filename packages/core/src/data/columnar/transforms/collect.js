import { accessor, compare } from "vega-util";
import { physicalIndex, rowCount } from "../block.js";
import { bindSharedField, orderedOutput } from "../blockRows.js";
import {
    fieldPath,
    getColumn,
    getDenseFlatColumn,
    getDictionaryColumn,
    getRepeatedDictionaryColumn,
} from "../fields.js";
import { isValidCode } from "../dictionaryColumn.js";
import partitionRows, {
    getDictionaryGroup,
    internDates,
} from "../kernels/partitionRows.js";
import {
    decodedStringValues,
    isLazyStringColumn,
    materializeStringBacking,
} from "../lazyStringColumn.js";
import { isIndexed } from "../nestedColumns.js";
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
            const output = orderedOutput(ordered.length);
            for (let i = 0; i < ordered.length; i++) {
                const row = ordered[i];
                output.add(blocks[blockAt[row]], indexAt[row]);
            }
            return output.finish();
        },
    };
}

/**
 * Group a dictionary over one physical block. Resolve labels when a code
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
 * Only discard a leading key when every logical row in the facet ties.
 * Singleton dictionaries can prove this per block, even with a selection.
 * @param {readonly Block[]} blocks
 * @param {readonly string[]} path
 */
function isConstantKey(blocks, path) {
    if (path.length !== 1) return false;
    /** @type {unknown} */
    let first;
    for (const block of blocks) {
        const count = rowCount(block);
        if (!count) continue;
        const encoded = getDictionaryColumn(block, path[0]);
        let value;
        if (encoded) {
            if (encoded.validity || encoded.dictionary.length !== 1)
                return false;
            value = encoded.dictionary[0];
        } else {
            const column = getDenseFlatColumn(block, path[0]);
            if (!column) return false;
            value = column[physicalIndex(block, 0)];
            if (
                typeof value !== "string" &&
                typeof value !== "number" &&
                typeof value !== "boolean"
            )
                return false;
            for (let i = 1; i < count; i++) {
                if (column[physicalIndex(block, i)] !== value) return false;
            }
        }
        if (first !== undefined && value !== first) return false;
        first = value;
    }
    return true;
}

/**
 * Gather one unsigned radix key per logical occurrence, preserving selections.
 * @param {readonly Block[]} blocks
 * @param {string} name
 */
function radixKeys(blocks, name) {
    const length = blocks.reduce((sum, block) => sum + rowCount(block), 0);
    /** @type {Uint32Array | undefined} */
    let keys;
    let floatKeys = false;
    let offset = 0;
    for (const block of blocks) {
        const { selection } = block;
        const count = rowCount(block);
        if (!count) continue;
        const column = getColumn(block, name);

        // Encoded floats and raw unsigned integers have different orderings.
        const isFloat = column instanceof Float32Array;
        if (offset && isFloat !== floatKeys) return;
        floatKeys = isFloat;

        if (column instanceof Uint32Array && column.length === block.length) {
            if (blocks.length === 1 && !selection) return column;
            keys ??= new Uint32Array(length);
            if (selection) {
                for (const row of selection) keys[offset++] = column[row];
            } else {
                keys.set(column, offset);
                offset += count;
            }
        } else if (isFloat) {
            if (length < 64 || column.length !== block.length) return;
            const bits = new Uint32Array(
                column.buffer,
                column.byteOffset,
                column.length
            );
            keys ??= new Uint32Array(length);
            for (let j = 0; j < count; j++) {
                const row = physicalIndex(block, j);
                const value = column[row];
                if (!Number.isFinite(value)) return;

                // Tie signed zeros, reverse negative magnitudes and move
                // nonnegative values above them in unsigned order.
                const word = value === 0 ? 0 : bits[row];
                keys[offset++] = value < 0 ? ~word : word ^ 0x80000000;
            }
        } else if (Array.isArray(column) || column instanceof Float64Array) {
            // For short arrays, validation and radix setup cost more than sorting.
            if (length < 64) return;
            // Validate selected values before conversion can truncate or wrap
            // them. Fall back to the comparator for holes and non-uint32 keys.
            for (let j = 0; j < count; j++) {
                const row = physicalIndex(block, j);
                if (!Object.hasOwn(column, row)) return;
                const key = column[row];
                if (typeof key !== "number" || key !== key >>> 0) return;
                keys ??= new Uint32Array(length);
                keys[offset++] = key;
            }
        } else return;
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
        if (!isLazyStringColumn(column) && !isIndexed(column))
            return bind(block);

        if (
            bulk &&
            isLazyStringColumn(column) &&
            !column.selection &&
            rowCount(block) === block.length
        ) {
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
    const orders = sort.order === undefined ? [] : [sort.order].flat();
    const last = paths.length - 1;
    const numericKey =
        sort.numeric !== false &&
        last >= 0 &&
        paths[last].length === 1 &&
        !fields[last].includes(".")
            ? { path: paths[last], descending: orders[last] === "descending" }
            : undefined;
    const numericOrder = last === 0 ? numericKey : undefined;

    return {
        paths,
        numericOrder,
        /** @param {readonly Block[]} blocks */
        forFacet(blocks) {
            let skip = 0;
            while (skip < last && isConstantKey(blocks, paths[skip])) skip++;
            return { skip, numeric: skip === last ? numericKey : undefined };
        },
        numericReader: numericOrder && readers[0],
        /** @param {Bind} bind @param {number} [skip] */
        compare(bind, skip = 0) {
            const reads = readers.slice(skip).map(bind);
            if (numericOrder) {
                const read = reads[0];
                const sign = numericOrder.descending ? -1 : 1;
                return (/** @type {number} */ a, /** @type {number} */ b) =>
                    sign * (read(a) - read(b));
            }
            return compare(
                reads.map((read) => accessor(read, [])),
                orders.slice(skip)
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
        dictionaryKey,
        fieldOrigin: () => "input",
        inputFields(demand) {
            if (demand === "*") return "*";
            const paths = groupPaths.concat(order?.paths ?? []);
            return demand.union(new Set(paths.map((path) => path[0])));
        },
        run(table) {
            if (groupReaders.length) {
                const blocks = table.flatMap(({ blocks }) => blocks);
                if (dictionaryKey !== undefined && blocks.length === 1) {
                    const block = blocks[0];
                    const column = getRepeatedDictionaryColumn(
                        block,
                        dictionaryKey
                    );
                    if (column) {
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
                const groupKeys = internDates(groupReaders.map(input.bind));
                const sortGroup = order && bindGroupSort(order, input.bind);
                return partitionRows(input.rows, groupKeys).map((rows) => {
                    const key = groupKeys.map((read) => read(rows[0]));
                    sortGroup?.(rows);
                    return { key, blocks: input.select(rows) };
                });
            }
            if (!order) return table;
            return table.map((facet) => {
                const { skip, numeric } = order.forFacet(facet.blocks);
                if (numeric && hasNumericOrder(facet, numeric)) return facet;
                const keys =
                    numeric && radixKeys(facet.blocks, numeric.path[0]);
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
                              input.rows.sort(order.compare(input.bind, skip))
                          ),
                      };
            });
        },
    };
}
