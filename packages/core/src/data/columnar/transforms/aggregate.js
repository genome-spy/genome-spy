import {
    count,
    InternMap,
    max,
    mean,
    median,
    min,
    quantile,
    sum,
    variance,
} from "d3-array";
import { physicalIndex, rowCount } from "../block.js";
import { getDictionaryGroup } from "../kernels/partitionRows.js";
import { isDictionaryColumn, isValidCode } from "../dictionaryColumn.js";
import {
    bindField,
    commonPrimitiveRunWidth,
    fieldPath,
    getColumn,
    getDenseFlatColumn,
    getDictionaryColumn,
} from "../fields.js";
import { getContiguousGroups } from "../ordering.js";

// Match Core's aggregateOps.js, including D3's missing-value and coercion rules.
/** @type {Record<"valid" | "sum" | "min" | "max" | "mean" | "q1" | "median" | "q3" | "variance", (values: any[]) => unknown>} */
const reducers = {
    valid: count,
    sum,
    min,
    max,
    mean,
    q1: (values) => quantile(values, 0.25),
    median,
    q3: (values) => quantile(values, 0.75),
    variance,
};

/** @typedef {keyof reducers | "count"} AggregateOp */
/** @typedef {{children: Map<unknown, Group>, count: number, values?: unknown[][], totals?: number[]}} Group */
/** @typedef {Float64Array | Int32Array | Uint32Array} NumericColumn */
/** @typedef {import("../block.js").Column} Column */
/** @typedef {{ends: Uint32Array, columns: unknown[][]}} OrderedRuns */
/** @typedef {{width: number, runs: OrderedRuns | undefined}} FixedRuns */
/** @type {any[]} */
const emptyValues = [];

/**
 * @param {import("../dictionaryColumn.js").DictionaryCodes} codes
 * @param {Uint32Array | undefined} selection
 * @param {import("../dictionaryColumn.js").Dictionary} [dictionary]
 */
function countCodes(codes, selection, dictionary) {
    const counts = new Uint32Array(dictionary?.length ?? 256);
    /** @type {number[]} */
    const used = [];
    for (let i = 0, count = selection?.length ?? codes.length; i < count; i++) {
        const code = codes[selection ? selection[i] : i];
        const previous = counts[code]++;
        if (previous) continue;
        // Use the general path for codes outside this histogram.
        if (previous !== 0) return;
        used.push(code);
    }
    if (!dictionary) return [used, used.map((code) => counts[code])];

    // Merge aliases in first-use order after counting the physical codes.
    /** @type {Map<string | null, number>} */
    const groups = new Map();
    for (const code of used) {
        const label = dictionary[code];
        groups.set(label, (groups.get(label) ?? 0) + counts[code]);
    }
    return [Array.from(groups.keys()), Array.from(groups.values())];
}

/**
 * @param {import("../block.js").Block} block
 * @param {string} key
 * @returns {{codes: import("../dictionaryColumn.js").DictionaryCodes, dictionary?: import("../dictionaryColumn.js").Dictionary} | undefined}
 */
function getCountCodes(block, key) {
    const column = getColumn(block, key);
    if (column?.length !== block.length) return;
    if (column instanceof Uint8Array) return { codes: column };
    if (isDictionaryColumn(column) && !column.validity) return column;
}

/**
 * Count compact code pairs in a bounded histogram to avoid two map lookups
 * per row. Record each pair once in nested first-use order so emitting the
 * labels gives the same order as the general aggregate.
 * @param {import("../block.js").Block} block
 * @param {string} outerKey
 * @param {string} innerKey
 */
function countPairs(block, outerKey, innerKey) {
    const outer = getCountCodes(block, outerKey);
    const inner = getCountCodes(block, innerKey);
    if (!outer || !inner) return;

    const outerWidth = outer.dictionary?.length ?? 256;
    const innerWidth = inner.dictionary?.length ?? 256;
    const size = outerWidth * innerWidth;
    const count = rowCount(block);
    if (!size || size > Math.min(65_536, count)) return;
    if (
        (outer.dictionary && new Set(outer.dictionary).size !== outerWidth) ||
        (inner.dictionary && new Set(inner.dictionary).size !== innerWidth)
    )
        return;

    const counts = new Uint32Array(size);
    /** @type {Map<number, number[]>} */
    const groups = new Map();
    const { selection } = block;
    for (let i = 0; i < count; i++) {
        const row = selection ? selection[i] : i;
        const a = outer.codes[row];
        const b = inner.codes[row];
        if (!(a >= 0 && a < outerWidth && b >= 0 && b < innerWidth)) return;
        if (counts[a * innerWidth + b]++) continue;

        let children = groups.get(a);
        if (!children) groups.set(a, (children = []));
        children.push(b);
    }

    /** @type {unknown[][]} */
    const columns = [[], [], []];
    for (const [a, children] of groups) {
        for (const b of children) {
            columns[0].push(outer.dictionary ? outer.dictionary[a] : a);
            columns[1].push(inner.dictionary ? inner.dictionary[b] : b);
            columns[2].push(counts[a * innerWidth + b]);
        }
    }
    return columns;
}

/**
 * Continue from a numeric prefix. D3 coerces each buffered value in emission
 * order, and combining two partial sums would change rounding.
 * @param {any[]} values
 * @param {number} total
 */
function finishSum(values, total) {
    for (const value of values) {
        const number = +value;
        if (number) total += number;
    }
    return total;
}

/**
 * @param {NumericColumn} column
 * @param {Uint32Array} ends
 */
function sumOrderedRuns(column, ends) {
    const totals = new Array(ends.length);
    let start = 0;
    for (let run = 0; run < ends.length; run++) {
        const end = ends[run];
        let total = 0;
        for (let row = start; row < end; row++) {
            const value = column[row];
            if (value) total += value;
        }
        totals[run] = total;
        start = end;
    }
    return totals;
}

/**
 * Strict lexicographic order guarantees that runs are distinct and already
 * in the nested map's emission order.
 * @param {Column} outer
 * @param {Column} inner
 * @param {number} width
 * @returns {OrderedRuns | undefined}
 */
function readFixedRuns(outer, inner, width) {
    /** @type {number[]} */
    const outerKeys = [];
    /** @type {number[]} */
    const innerKeys = [];
    let previousOuter = -Infinity;
    let previousInner = -Infinity;
    for (let row = 0; row < outer.length; row += width) {
        const a = /** @type {number} */ (outer[row]);
        const b = /** @type {number} */ (inner[row]);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return;
        if (a < previousOuter || (a === previousOuter && b <= previousInner))
            return;

        previousOuter = a;
        previousInner = b;

        // Map canonicalizes negative zero when storing a key.
        outerKeys.push(a === 0 ? 0 : a);
        innerKeys.push(b === 0 ? 0 : b);
    }
    return {
        ends: Uint32Array.from(outerKeys, (_, index) => (index + 1) * width),
        columns: [outerKeys, innerKeys],
    };
}

/**
 * @param {{groupby?: readonly string[], fields?: readonly string[], ops?: readonly AggregateOp[], as?: readonly string[]}} spec
 * @param {(property: "groupby" | "fields", index: number) => import("../../../types/embedApi.js").SpecLocation} [location]
 * @returns {import("../graph.js").Operator}
 */
export function createAggregate({ groupby = [], fields, ops, as }, location) {
    if (fields && fields.length !== ops?.length) {
        throw new Error("Fields and ops must have the same length.");
    }
    if (fields && as && as.length !== fields.length) {
        throw new Error("Fields and as must have the same length.");
    }

    const keys = groupby.map(fieldPath);
    const operations = fields ? ops : /** @type {const} */ (["count"]);
    const sumOnly =
        operations.length > 0 && operations.every((op) => op === "sum");
    const names = fields
        ? (as ?? fields.map((field, i) => `${ops[i]}_${field}`))
        : ["count"];
    /** @type {Map<string, number>} */
    const inputs = new Map();
    const groupLocations = groupby.map((_, index) =>
        location?.("groupby", index)
    );
    /** @type {import("../../../types/embedApi.js").SpecLocation[]} */
    const inputLocations = [];
    const reductions = operations.map((op, i) => {
        if (op === "count") return (/** @type {Group} */ group) => group.count;
        if (!Object.hasOwn(reducers, op))
            throw new Error(`Unknown aggregate operation "${op}".`);
        const field = fields[i];
        if (!inputs.has(field)) {
            inputs.set(field, inputs.size);
            inputLocations.push(location?.("fields", i));
        }
        const slot = inputs.get(field);
        return (/** @type {Group} */ group) => {
            const values = group.values?.[slot] ?? emptyValues;
            return group.totals
                ? finishSum(values, group.totals[slot])
                : reducers[op](values);
        };
    });
    const paths = Array.from(inputs.keys(), fieldPath);
    const countKeys =
        paths.length === 0 && keys.every((key) => key.length === 1)
            ? keys.map(([key]) => key)
            : [];
    const countKey = countKeys.length === 1 ? countKeys[0] : undefined;
    const fieldNames = [...groupby, ...names];
    /** @type {WeakMap<Column, WeakMap<Column, FixedRuns>> | undefined} */
    let fixedRuns;

    /**
     * Cross can reuse both immutable key columns when its measures change.
     * @param {Column} outer
     * @param {Column} inner
     * @param {number} width
     */
    function getFixedRuns(outer, inner, width) {
        fixedRuns ??= new WeakMap();
        let byInner = fixedRuns.get(outer);
        if (!byInner) fixedRuns.set(outer, (byInner = new WeakMap()));
        let entry = byInner.get(inner);
        if (entry?.width !== width) {
            entry = { width, runs: readFixedRuns(outer, inner, width) };
            byInner.set(inner, entry);
        }
        return entry.runs;
    }

    /**
     * @param {import("../block.js").Facet} facet
     * @param {import("../block.js").Block} block
     * @param {number} width
     * @returns {OrderedRuns | undefined}
     */
    function getOrderedRuns(facet, block, width) {
        const groups = getContiguousGroups(facet, keys);
        if (groups?.ends && (keys.length === 1 || groups.prefixContiguous)) {
            const ends = groups.ends;
            const inputs = keys.map((path) =>
                path.length === 1
                    ? getDenseFlatColumn(block, path[0])
                    : undefined
            );
            if (inputs.every((column) => column !== undefined)) {
                const columns = inputs.map((column) => {
                    const values = new Array(ends.length);
                    for (let i = 0; i < ends.length; i++) {
                        const value = column[i ? ends[i - 1] : 0];
                        values[i] = value === 0 ? 0 : value;
                    }
                    return values;
                });
                return { ends, columns };
            }
        }

        if (width > 1 && keys.length === 2 && block.length <= 0xffffffff) {
            return getFixedRuns(
                getColumn(block, keys[0][0]),
                getColumn(block, keys[1][0]),
                width
            );
        }
    }

    /**
     * @param {import("../block.js").Facet} facet
     * @param {unknown[][]} columns
     * @param {number} length
     */
    function publish(facet, columns, length) {
        const columnsByName = Object.fromEntries(
            fieldNames.map((name, i) => [name, columns[i]])
        );
        return { ...facet, blocks: [{ length, columns: columnsByName }] };
    }

    /** @returns {Group} */
    function newGroup() {
        return {
            children: new Map(),
            count: 0,
            values: undefined,
            totals: undefined,
        };
    }

    return {
        name: "aggregate",
        dictionaryKey: countKey,
        run(table) {
            return table.map((facet) => {
                const block = facet.blocks[0];
                // Preserve the existing shortcuts that can count whole runs.
                if (
                    (countKey !== undefined || countKeys.length === 2) &&
                    names.length === 1 &&
                    facet.blocks.length === 1 &&
                    rowCount(block) <= 0xffffffff &&
                    commonPrimitiveRunWidth(block, keys) === 1 &&
                    !getContiguousGroups(facet, keys)?.ends
                ) {
                    let columns;
                    if (countKey !== undefined) {
                        const column = getCountCodes(block, countKey);
                        if (
                            column &&
                            (column.dictionary?.length ?? 0) <= 65_536
                        )
                            columns = countCodes(
                                column.codes,
                                block.selection,
                                column.dictionary
                            );
                    } else {
                        columns = countPairs(block, countKeys[0], countKeys[1]);
                    }
                    if (columns)
                        return publish(facet, columns, columns[0].length);
                }

                const root = newGroup();
                /** @type {Map<import("../dictionaryColumn.js").Dictionary, Group[]> | undefined} */
                let codeGroups;
                for (const block of facet.blocks) {
                    const encoded =
                        countKey !== undefined &&
                        getDictionaryColumn(block, countKey);
                    if (encoded) {
                        const { codes, dictionary, validity } = encoded;
                        const selection = block.selection;
                        codeGroups ??= new Map();
                        let slots = codeGroups.get(dictionary);
                        if (!slots) codeGroups.set(dictionary, (slots = []));
                        const width = commonPrimitiveRunWidth(block, keys);
                        for (
                            let i = 0, count = rowCount(block);
                            i < count;
                            i += width
                        ) {
                            const row = selection ? selection[i] : i;
                            const code =
                                validity && !isValidCode(validity, row)
                                    ? -1
                                    : codes[row];
                            let group = slots[code];
                            if (!group)
                                slots[code] = group = getDictionaryGroup(
                                    dictionary,
                                    code,
                                    root.children,
                                    newGroup
                                );
                            group.count += width;
                        }
                        continue;
                    }
                    const groupReaders = keys.map((path, index) =>
                        bindField(block, path, groupLocations[index])
                    );
                    const valueReaders = paths.map((path, index) =>
                        bindField(block, path, inputLocations[index])
                    );
                    const numeric = sumOnly
                        ? paths.map((path) =>
                              path.length === 1
                                  ? getColumn(block, path[0])
                                  : undefined
                          )
                        : undefined;
                    const numericColumns = numeric?.every(
                        (column) =>
                            (column instanceof Float64Array ||
                                column instanceof Int32Array ||
                                column instanceof Uint32Array) &&
                            ArrayBuffer.isView(column) &&
                            column.length === block.length
                    )
                        ? /** @type {NumericColumn[]} */ (numeric)
                        : undefined;
                    const width = commonPrimitiveRunWidth(block, keys);
                    // Certified group ends are logical offsets across the facet.
                    // The direct reducers use them to index one unselected block,
                    // so selected or multi-block facets use the map path.
                    // A general reducer can intersect each run with the blocks
                    // it spans, using physicalIndex to visit every occurrence.
                    // Carry running sums across blocks in visit order to preserve
                    // rounding. If any block is ineligible, fall back for the
                    // whole facet before publishing an output.
                    if (
                        facet.blocks.length === 1 &&
                        !block.selection &&
                        keys.length > 0 &&
                        (!fields ||
                            numericColumns?.length === operations.length)
                    ) {
                        const runs = getOrderedRuns(facet, block, width);
                        if (runs) {
                            const { ends, columns } = runs;
                            const measures = numericColumns
                                ? numericColumns.map((column) =>
                                      sumOrderedRuns(column, ends)
                                  )
                                : [
                                      Array.from(
                                          ends,
                                          (end, i) => end - (ends[i - 1] ?? 0)
                                      ),
                                  ];
                            return publish(
                                facet,
                                [...columns, ...measures],
                                ends.length
                            );
                        }
                    }
                    for (
                        let i = 0, count = rowCount(block);
                        i < count;
                        i += width
                    ) {
                        const row = physicalIndex(block, i);
                        let group = root;
                        for (const read of groupReaders) {
                            const value = read(row);
                            if (
                                value !== null &&
                                typeof value === "object" &&
                                !(group.children instanceof InternMap)
                            ) {
                                group.children = new InternMap(group.children);
                            }
                            let child = group.children.get(value);
                            if (!child)
                                group.children.set(value, (child = newGroup()));
                            group = child;
                        }
                        group.count += width;
                        if (!valueReaders.length) continue;
                        const end = row + width;
                        if (
                            numericColumns &&
                            !group.values &&
                            end <= block.length
                        ) {
                            const totals = (group.totals ??= new Array(
                                numericColumns.length
                            ).fill(0));
                            for (let j = 0; j < numericColumns.length; j++) {
                                const column = numericColumns[j];
                                let total = totals[j];
                                for (let r = row; r < end; r++) {
                                    const value = column[r];
                                    if (value) total += value;
                                }
                                totals[j] = total;
                            }
                        } else {
                            const values = (group.values ??= paths.map(
                                () => /** @type {unknown[]} */ ([])
                            ));
                            for (let r = row; r < end; r++) {
                                for (let j = 0; j < valueReaders.length; j++) {
                                    values[j].push(valueReaders[j](r));
                                }
                            }
                        }
                    }
                }

                /** @type {unknown[][]} */
                const columns = fieldNames.map(
                    () => /** @type {unknown[]} */ ([])
                );
                let length = 0;
                /** @param {Group} group @param {unknown[]} path @param {number} [depth] */
                function emit(group, path, depth = 0) {
                    if (depth < keys.length) {
                        for (const [key, child] of group.children) {
                            path[depth] = key;
                            emit(child, path, depth + 1);
                        }
                    } else {
                        for (let i = 0; i < depth; i++)
                            columns[i].push(path[i]);
                        for (let i = 0; i < reductions.length; i++)
                            columns[depth + i].push(reductions[i](group));
                        length++;
                    }
                }
                emit(root, []);

                return publish(facet, columns, length);
            });
        },
    };
}
