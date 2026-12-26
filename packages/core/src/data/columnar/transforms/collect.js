/**
 * Collect specializes grouping and sorting by column representation, input
 * order and block layout to avoid temporary arrays and repeated comparisons.
 *
 * Choose paths by data properties, never by source. Keep each optimization
 * local and removable. The general path and every applicable fast path must
 * agree on first-seen group order, stable ties and physical row indices,
 * including repeated selections.
 *
 * Benchmark new paths and changes that merge hot loops on representative
 * inputs. Sharing work through per-row callbacks can erase the gains.
 */
import { compare } from "../kernels/compare.js";
import { physicalIndex, rowCount } from "../block.js";
import { bindDictionaryField } from "../dictionaryColumn.js";
import { bindSharedField, orderedOutput } from "../blockRows.js";
import {
    fieldPath,
    getColumn,
    getDenseFlatColumn,
    getDictionaryColumn,
    getRepeatedDictionaryColumn,
} from "../fields.js";
import partitionRows, {
    bindDictionaryGroup,
    internDates,
} from "../kernels/partitionRows.js";
import {
    decodedStringValues,
    isLazyStringColumn,
    materializeStringBacking,
} from "../lazyStringColumn.js";
import { isIndexed } from "../nestedColumns.js";
import { hasNumericOrder } from "../ordering.js";
import { indexBlockRows } from "../rowIndex.js";
import ascending from "../../../utils/ascending.js";
import { radixSortIntoLookupArray } from "../../../utils/radixSort.js";

/** @typedef {import("../table.js").Block} Block */
/** @typedef {import("../table.js").DictionaryColumn} DictionaryColumn */
/** @typedef {import("../rowIndex.js").Read} Read */
/** @typedef {import("../rowIndex.js").Bind} Bind */
/** @typedef {import("../../../spec/transform.js").CompareParams} Sort */

/**
 * Keep a single block's selection directly, without allocating address arrays.
 * @param {readonly Block[]} blocks
 * @param {boolean} [includeOrdinals]
 */
function indexRows(blocks, includeOrdinals = true) {
    if (blocks.length !== 1) return indexBlockRows(blocks, includeOrdinals);

    const [block] = blocks;
    const { selection } = block;
    /** @type {number[]} */
    const rows = includeOrdinals ? new Array(rowCount(block)) : [];
    for (let i = 0; i < rows.length; i++) rows[i] = i;
    return {
        block,
        rows,
        /** @type {Bind} */
        bind(reader) {
            const read = reader(block);
            return selection ? (row) => read(selection[row]) : read;
        },
    };
}

/**
 * @param {ReturnType<typeof indexRows>} input
 * @param {number[] | Uint32Array} ordered Logical indices. A typed permutation
 * must be freshly allocated so we can map it to physical rows in place.
 */
function select(input, ordered) {
    if (!ordered.length) return [];
    if ("block" in input) {
        const { block } = input;
        const selection =
            ordered instanceof Uint32Array ? ordered : new Uint32Array(ordered);
        if (block.selection) {
            for (let i = 0; i < selection.length; i++) {
                selection[i] = block.selection[selection[i]];
            }
        }
        return [{ ...block, selection }];
    }

    const { blocks, blockIndices, physicalRows } = input;
    const output = orderedOutput(ordered.length);
    for (let i = 0; i < ordered.length; i++) {
        const row = ordered[i];
        output.add(blocks[blockIndices[row]], physicalRows[row]);
    }
    return output.finish();
}

/** @param {Block} block @param {string} name */
function uint32Column(block, name) {
    const values = getColumn(block, name);
    if (values instanceof Uint32Array && values.length === block.length)
        return values;
}

/** @param {Block} block @param {unknown} key @param {Uint32Array} selection */
function groupFacet(block, key, selection) {
    return { key: [key], blocks: [{ ...block, selection }] };
}

/**
 * Slice the identity selection into runs and sort only inverted runs.
 * Check labels at run boundaries so aliased codes and returning samples
 * fall back to grouping together, even across a position reset.
 * @param {Block} block
 * @param {ArrayLike<unknown> | undefined} keys
 * @param {Read} labelAt
 * @param {Uint32Array} positions
 */
function collectRuns(block, keys, labelAt, positions) {
    // Skip interleaved or unsupported keys before allocating.
    if (!keys || keys[0] !== keys[1] || typeof labelAt(0) !== "string") return;

    const sort = bindSingleKey((row) => positions[row], false);
    const seen = new Set();
    const groups = [];
    const rows = new Uint32Array(block.length);
    let i = 0;
    while (i < rows.length) {
        const start = i;
        const key = keys[i];
        const label = labelAt(i);
        if (typeof label !== "string" || seen.has(label)) return;
        seen.add(label);

        let ordered = true;
        rows[i] = i;
        while (++i < rows.length && keys[i] === key) {
            if (positions[i] < positions[i - 1]) ordered = false;
            rows[i] = i;
        }
        const selection = rows.subarray(start, i);
        if (!ordered) sort(selection);
        groups.push(groupFacet(block, label, selection));
    }
    return groups;
}

/**
 * Count before scattering so interleaved groups share one selection buffer.
 * Global numeric order implies order in every group, even after filtering.
 * Keep direct code indexing in both passes. Resolving each row through
 * bindDictionaryGroup substantially slowed grouping on interleaved inputs.
 * @param {Block} block
 * @param {DictionaryColumn} column
 * @param {Uint32Array} [positions]
 * @param {boolean} [descending]
 */
function scatterGroups(block, column, positions, descending = false) {
    const { codes, dictionary } = column;
    const { selection } = block;
    const length = rowCount(block);
    const offsets = new Uint32Array(dictionary.length);
    const used = [];
    let ordered = true;
    let previous = descending ? Infinity : -Infinity;
    for (let i = 0; i < length; i++) {
        const row = selection ? selection[i] : i;
        if (positions && ordered) {
            const value = positions[row];
            ordered = descending ? value <= previous : value >= previous;
            previous = value;
        }
        const code = codes[row];
        const count = offsets[code]++;
        if (count) continue;
        if (count !== 0) return; // Out-of-range code
        used.push(code);
    }

    // Preserve first-seen order and let the general path merge aliases.
    const groups = new Map();
    for (const code of used) groups.set(dictionary[code], code);
    if (groups.size !== used.length) return;

    const rows = new Uint32Array(length);
    let next = 0;
    const facets = Array.from(groups, ([key, code]) => {
        const start = next;
        next += offsets[code];
        offsets[code] = start;
        return groupFacet(block, key, rows.subarray(start, next));
    });
    for (let i = 0; i < length; i++) {
        const row = selection ? selection[i] : i;
        rows[offsets[codes[row]]++] = row;
    }

    if (!ordered) {
        const sort = bindSingleKey((row) => positions[row], descending);
        for (const facet of facets) sort(facet.blocks[0].selection);
    }
    return facets;
}

/**
 * Group and sort physical row indices directly when all rows share a block.
 * @param {Block} block
 * @param {string} field
 * @param {(block: Block) => Read} reader
 * @param {ReturnType<typeof compileSort>} [order]
 */
function collectBlockGroups(block, field, reader, order) {
    const column = getRepeatedDictionaryColumn(block, field);
    const length = rowCount(block);
    // Amortize setup over enough rows and keep offsets within Uint32 range.
    if (!column?.validity && length >= 256 && length <= 0xffffffff) {
        const single = order?.single;
        const positions = single && uint32Column(block, single.path[0]);
        const descending = single?.descending;
        if (positions && !descending && !block.selection) {
            const keys = column?.codes ?? getDenseFlatColumn(block, field);
            const runs = collectRuns(block, keys, reader(block), positions);
            if (runs) return runs;
        }
        if (column && (!order || positions)) {
            const groups = scatterGroups(block, column, positions, descending);
            if (groups) return groups;
        }
    }

    const read = column ? undefined : internDates([reader(block)])[0];
    const sortGroup = order?.bindSort((reader) => reader(block));
    /** @type {Map<unknown, number[]>} */
    const groups = new Map();
    const groupAt = column
        ? bindDictionaryGroup(column, groups, Array)
        : plainGroup;

    /** @param {number} row */
    function plainGroup(row) {
        const key = read(row);
        let rows = groups.get(key);
        if (!rows) groups.set(key, (rows = []));
        return rows;
    }

    for (let i = 0; i < length; i++) {
        const row = physicalIndex(block, i);
        groupAt(row).push(row);
    }

    return Array.from(groups, ([label, rows]) => {
        // Map normalizes -0 to +0. Keep the first logical key before sorting.
        const key = read ? read(rows[0]) : label;
        sortGroup?.(rows);
        return groupFacet(block, key, Uint32Array.from(rows));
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
 * Positions may restart at each chromosome. Check the complete order before
 * spending a radix pass on positions that are already sorted within labels.
 * @param {Block} block
 * @param {DictionaryColumn} column
 * @param {boolean} descending
 * @param {Uint32Array} values
 * @param {boolean} reverseValues
 */
function orderedPairs(block, column, descending, values, reverseValues) {
    const label = bindDictionaryField(column);
    const primary = descending ? -1 : 1;
    const secondary = reverseValues ? -1 : 1;
    let previous = physicalIndex(block, 0);
    for (let i = 1, n = rowCount(block); i < n; i++) {
        const row = physicalIndex(block, i);
        const delta =
            primary * ascending(label(previous), label(row)) ||
            secondary * (values[previous] - values[row]);
        if (delta > 0) return false;
        previous = row;
    }
    return true;
}

/**
 * Count logical occurrences by label. Equal dictionary entries share a bucket,
 * as do explicit nulls and invalid codes. Visiting the selection in input order
 * keeps ties stable even when a physical row occurs more than once.
 * @param {import("../table.js").Facet} facet
 * @param {import("../ordering.js").NumericOrder} key
 * @param {import("../ordering.js").NumericOrder} [secondary]
 */
function sortDictionary(facet, { path, descending }, secondary) {
    const [block] = facet.blocks;
    const column = getRepeatedDictionaryColumn(block, path[0]);
    // Numeric and string labels can compare equal despite occupying different buckets.
    if (!column || column.dictionary.some((label) => typeof label === "number"))
        return;

    const length = rowCount(block);
    /** @type {Uint32Array | undefined} */
    let permutation;
    if (secondary) {
        // Radix histogram setup costs more than comparing a small facet.
        if (length < 64) return;
        const {
            path: [name],
            descending: reverse,
        } = secondary;
        const values = uint32Column(block, name);
        if (!values) return;
        if (orderedPairs(block, column, descending, values, reverse))
            return facet;

        // Sort the less significant field first. Stable counting by label then
        // preserves position order within each label and input order on exact
        // ties, without comparing strings per row or running radix per label.
        permutation = radixSortIntoLookupArray(
            radixKeys(facet.blocks, name),
            reverse
        );
    }

    /** @type {Map<string | null, {offset:number}>} */
    const buckets = new Map();
    const bucketAt = bindDictionaryGroup(column, buckets, () => ({
        offset: 0,
    }));
    for (let i = 0; i < length; i++) bucketAt(physicalIndex(block, i)).offset++;
    if (!permutation && buckets.size < 2) return facet;

    const labels = Array.from(buckets.keys()).sort(ascending);
    if (descending) labels.reverse();
    let next = 0;
    for (const label of labels) {
        const bucket = buckets.get(label);
        const count = bucket.offset;
        bucket.offset = next;
        next += count;
    }

    const selection = new Uint32Array(length);
    for (let i = 0; i < length; i++) {
        const row = physicalIndex(block, permutation ? permutation[i] : i);
        selection[bucketAt(row).offset++] = row;
    }
    return { ...facet, blocks: [{ ...block, selection }] };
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
            const dense = getDenseFlatColumn(block, name);
            // Validate selected values before conversion can truncate or wrap
            // them. Fall back to the comparator for holes and non-uint32 keys.
            for (let j = 0; j < count; j++) {
                const row = physicalIndex(block, j);
                if (!dense && !Object.hasOwn(column, row)) return;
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

/**
 * An inversion rules out skipping the sort, but a later non-number can
 * still rule out subtraction. Check the entire group before using it.
 * @param {Read} read
 * @param {boolean} descending
 */
function bindSingleKey(read, descending) {
    /** @type {(a:number,b:number)=>number} */
    const numeric = descending
        ? (a, b) => read(b) - read(a)
        : (a, b) => read(a) - read(b);
    const sign = descending ? -1 : 1;
    /** @param {number} a @param {number} b */
    const general = (a, b) => sign * ascending(read(a), read(b));

    return (/** @type {number[] | Uint32Array} */ rows) => {
        let previous = descending ? Infinity : -Infinity;
        let ordered = true;
        for (let i = 0; i < rows.length; i++) {
            const key = read(rows[i]);
            if (!Number.isFinite(key)) return rows.sort(general);
            ordered &&= descending ? key <= previous : key >= previous;
            previous = key;
        }
        if (ordered) return rows;
        if (Array.isArray(rows)) return rows.sort(numeric);

        // Ordinary arrays use an adaptive sort for nearly ordered groups.
        const copy = new Array(rows.length);
        for (let i = 0; i < rows.length; i++) copy[i] = rows[i];
        rows.set(copy.sort(numeric));
        return rows;
    };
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
 * @param {Sort} sort
 * @param {import("../fields.js").LocateField} locate
 * @param {boolean} wholeFacet
 */
function compileSort(sort, locate, wholeFacet) {
    const fields = Array.isArray(sort.field) ? sort.field : [sort.field];
    const paths = fields.map((field, i) => locate(field, "field", i, "sort"));
    const readers = paths.map((path, i) =>
        bindSortField(path, wholeFacet && i === 0 && path.length === 1)
    );
    const orders = sort.order === undefined ? [] : [sort.order].flat();
    const last = paths.length - 1;

    /** @param {number} i */
    function flatKey(i) {
        if (i >= 0 && paths[i].length === 1 && !fields[i].includes("."))
            return { path: paths[i], descending: orders[i] === "descending" };
    }
    const numericKey = flatKey(last);
    const penultimate = numericKey && flatKey(last - 1);

    return {
        paths,
        single: last === 0 ? numericKey : undefined,
        /** @param {readonly Block[]} blocks */
        forFacet(blocks) {
            let skip = 0;
            while (skip < last && isConstantKey(blocks, paths[skip])) skip++;
            const numeric = skip === last ? numericKey : undefined;
            const pair = skip === last - 1 ? penultimate : undefined;
            return {
                skip,
                numeric,
                dictionary: numeric || pair,
                secondary: pair && numericKey,
            };
        },
        /** @param {Bind} bind @param {number} [skip] */
        bindSort(bind, skip = 0) {
            if (numericKey && skip === last)
                return bindSingleKey(
                    bind(readers[last]),
                    numericKey.descending
                );

            const compareRows = compare(
                readers.slice(skip).map(bind),
                orders.slice(skip)
            );
            return (/** @type {number[]} */ rows) => rows.sort(compareRows);
        },
    };
}

/**
 * @param {{groupby?: readonly string[], sort?: Sort}} [spec]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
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
                if (blocks.length === 1 && dictionaryKey !== undefined)
                    return collectBlockGroups(
                        blocks[0],
                        dictionaryKey,
                        groupReaders[0],
                        order
                    );

                const input = indexRows(blocks);
                const groupKeys = internDates(groupReaders.map(input.bind));
                const sortGroup = order?.bindSort(input.bind);
                return partitionRows(input.rows, groupKeys).map((rows) => {
                    const key = groupKeys.map((read) => read(rows[0]));
                    sortGroup?.(rows);
                    return { key, blocks: select(input, rows) };
                });
            }
            if (!order) return table;
            return table.map((facet) => {
                const { skip, numeric, dictionary, secondary } = order.forFacet(
                    facet.blocks
                );
                if (numeric && hasNumericOrder(facet, numeric)) return facet;
                const keys =
                    numeric && radixKeys(facet.blocks, numeric.path[0]);
                if (keys && orderedKeys(keys, numeric.descending)) return facet;

                if (!keys && dictionary && facet.blocks.length === 1) {
                    const sorted = sortDictionary(facet, dictionary, secondary);
                    if (sorted) return sorted;
                }

                const input = indexRows(facet.blocks, !keys);
                if (!keys && input.rows.length < 2) return facet;
                const ordered = keys
                    ? radixSortIntoLookupArray(keys, numeric.descending)
                    : order.bindSort(input.bind, skip)(input.rows);

                // Rebuilding runs would drop empty files separating two runs
                // of the same file. Preserve them on an identity permutation.
                if (
                    !keys &&
                    facet.blocks.length > 1 &&
                    facet.blocks.some((block) => !rowCount(block)) &&
                    ordered.every((row, i) => row === i)
                )
                    return facet;
                return { ...facet, blocks: select(input, ordered) };
            });
        },
    };
}
