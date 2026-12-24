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
import { countCompactKeys } from "../kernels/compactCounts.js";
import { pearsonMatrix } from "../kernels/pearsonMatrix.js";
import { getDictionaryGroup } from "../kernels/partitionRows.js";
import { isValidCode } from "../dictionaryColumn.js";
import {
    bindField,
    closedSchema,
    commonPrimitiveRunWidth,
    getColumn,
    getDenseFlatColumn,
    getDictionaryColumn,
    locatedFieldPath,
    markDenseColumn,
} from "../fields.js";
import { getContiguousGroups } from "../ordering.js";

/** @typedef {import("../../../spec/transform.js").AggregateParams["ops"][number]} AggregateOp */
/** @type {Record<Exclude<AggregateOp, "count">, (values: any[]) => unknown>} */
const reducers = {
    values: (values) => values,
    pearsonRMatrix: (values) => pearsonMatrix(values, false),
    pearsonR2Matrix: (values) => pearsonMatrix(values, true),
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

/** @typedef {{children: Map<unknown, Group> | undefined, count: number, values?: unknown[][], totals?: number[]}} Group */
/** @typedef {Float64Array | Int32Array | Uint32Array} NumericColumn */
/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../block.js").Column} Column */
/** @typedef {import("../block.js").Facet} Facet */
/** @typedef {import("../dictionaryColumn.js").Dictionary} Dictionary */
/** @typedef {import("../dictionaryColumn.js").DictionaryColumn} DictionaryColumn */
/** @typedef {import("../fields.js").FieldPath} FieldPath */
/** @typedef {{ends: Uint32Array, columns: unknown[][]}} OrderedRuns */
/** @typedef {{width: number, runs: OrderedRuns | undefined}} FixedRuns */
/** @type {any[]} */
const emptyValues = [];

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
 * @param {Block} block
 * @param {readonly FieldPath[]} keys
 * @param {Uint32Array} ends
 * @returns {OrderedRuns | undefined}
 */
function readCertifiedRuns(block, keys, ends) {
    const inputs = keys.map((path) =>
        path.length === 1 ? getDenseFlatColumn(block, path[0]) : undefined
    );
    if (inputs.some((column) => column === undefined)) return;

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
 * Only intermediate groups need a map for the next grouping key.
 * @param {boolean} [hasChildren]
 * @returns {Group}
 */
function newGroup(hasChildren = false) {
    return {
        children: hasChildren ? new Map() : undefined,
        count: 0,
        values: undefined,
        totals: undefined,
    };
}

/**
 * Keep the count-only loop tight for nullable or mixed dictionaries that
 * cannot share a histogram. Other reductions use the same per-code slots.
 * @param {Block} block
 * @param {DictionaryColumn} encoded
 * @param {number} width
 * @param {Map<unknown, Group>} groups
 * @param {Group[]} slots
 */
function countDictionaryBlock(
    block,
    { codes, dictionary, validity },
    width,
    groups,
    slots
) {
    const { selection } = block;
    for (let i = 0, count = rowCount(block); i < count; i += width) {
        const row = selection ? selection[i] : i;
        const code = validity && !isValidCode(validity, row) ? -1 : codes[row];
        const group = (slots[code] ??= getDictionaryGroup(
            dictionary,
            code,
            groups,
            newGroup
        ));
        group.count += width;
    }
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

    const keys = groupby.map((field, i) =>
        locatedFieldPath(field, location?.("groupby", i))
    );
    const operations = fields ? ops : /** @type {const} */ (["count"]);
    const sumOnly =
        operations.length > 0 && operations.every((op) => op === "sum");
    const names = fields
        ? (as ?? fields.map((field, i) => `${ops[i]}_${field}`))
        : ["count"];
    /** @type {Map<string, number>} */
    const inputs = new Map();
    /** @type {FieldPath[]} */
    const paths = [];
    const reductions = operations.map((op, i) => {
        if (op === "count") return (/** @type {Group} */ group) => group.count;
        if (!Object.hasOwn(reducers, op))
            throw new Error(`Unknown aggregate operation "${op}".`);
        const field = fields[i];
        let slot = inputs.get(field);
        if (slot === undefined) {
            slot = paths.length;
            inputs.set(field, slot);
            paths.push(locatedFieldPath(field, location?.("fields", i)));
        }
        return (/** @type {Group} */ group) => {
            const values = group.values?.[slot] ?? emptyValues;
            return group.totals
                ? finishSum(values, group.totals[slot])
                : reducers[op](values);
        };
    });
    const flatCount = !paths.length && keys.every((key) => key.length === 1);
    const compactCount = flatCount && names.length === 1 && keys.length <= 2;

    // A code identifies the outer group. Inner groups also depend on their parent.
    const dictionaryKey = keys[0]?.length === 1 ? keys[0][0] : undefined;
    const innerKeys = keys.slice(1);
    const newOuterGroup = () => newGroup(innerKeys.length > 0);

    const fieldNames = [...groupby, ...names];
    /** @type {WeakMap<Column, WeakMap<Column, FixedRuns>> | undefined} */
    let fixedRuns;

    /**
     * Cross can reuse both immutable key columns when its measures change.
     * @param {Block} block
     * @param {number} width
     */
    function getFixedRuns(block, width) {
        const outer = getColumn(block, keys[0][0]);
        const inner = getColumn(block, keys[1][0]);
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

    /** @param {Block} block */
    function getNumericColumns(block) {
        if (!sumOnly) return;
        const columns = paths.map((path) =>
            path.length === 1 ? getColumn(block, path[0]) : undefined
        );
        if (
            columns.every(
                (column) =>
                    (column instanceof Float64Array ||
                        column instanceof Int32Array ||
                        column instanceof Uint32Array) &&
                    ArrayBuffer.isView(column) &&
                    column.length === block.length
            )
        )
            return /** @type {NumericColumn[]} */ (columns);
    }

    /** @param {Facet} facet */
    function aggregateColumns(facet) {
        const { blocks } = facet;
        const groups = getContiguousGroups(facet, keys);
        if (compactCount && !groups?.ends) {
            const columns = countCompactKeys(blocks, keys);
            if (columns) return columns;
        }

        // Certified ends are logical offsets. Only an unselected block can
        // use them directly as physical row boundaries.
        if (blocks.length !== 1 || blocks[0].selection) return;
        const [block] = blocks;
        const width = commonPrimitiveRunWidth(block, keys);
        const certifiedEnds =
            keys.length === 1 || groups?.prefixContiguous
                ? groups?.ends
                : undefined;
        const fixed =
            width > 1 && keys.length === 2 && block.length <= 0xffffffff;
        if (!certifiedEnds && !fixed) return;

        const numeric = getNumericColumns(block);
        if (fields && numeric?.length !== operations.length) return;
        const runs =
            (certifiedEnds && readCertifiedRuns(block, keys, certifiedEnds)) ??
            (fixed && getFixedRuns(block, width));
        if (!runs) return;

        const { columns, ends } = runs;
        const measures = numeric
            ? numeric.map((column) => sumOrderedRuns(column, ends))
            : [Array.from(ends, (end, i) => end - (ends[i - 1] ?? 0))];
        return [...columns, ...measures];
    }

    /**
     * @param {Facet} facet
     * @param {unknown[][]} columns
     * @param {number} length
     */
    function publish(facet, columns, length) {
        for (const column of columns) markDenseColumn(column);
        const columnsByName = Object.fromEntries(
            fieldNames.map((name, i) => [name, columns[i]])
        );
        return { ...facet, blocks: [{ length, columns: columnsByName }] };
    }

    /** @param {Facet} facet */
    function aggregateFacet(facet) {
        if (keys.length && facet.blocks.length) {
            const columns = aggregateColumns(facet);
            if (columns) return publish(facet, columns, columns[0].length);
        }

        const root = newGroup(keys.length > 0);
        /** @type {Map<Dictionary, Group[]> | undefined} */
        let codeGroups;
        for (const block of facet.blocks) {
            const width = commonPrimitiveRunWidth(block, keys);
            const encoded =
                dictionaryKey !== undefined &&
                getDictionaryColumn(block, dictionaryKey);

            /** @type {Group[]} */
            let slots;
            if (encoded) {
                codeGroups ??= new Map();
                slots = codeGroups.get(encoded.dictionary);
                if (!slots) codeGroups.set(encoded.dictionary, (slots = []));

                if (!innerKeys.length && !paths.length) {
                    countDictionaryBlock(
                        block,
                        encoded,
                        width,
                        root.children,
                        slots
                    );
                    continue;
                }
            }

            const groupReaders = (encoded ? innerKeys : keys).map((path) =>
                bindField(block, path)
            );
            const valueReaders = paths.map((path) => bindField(block, path));
            const numericColumns = getNumericColumns(block);

            for (let i = 0, count = rowCount(block); i < count; i += width) {
                const row = physicalIndex(block, i);
                let group = root;
                if (encoded) {
                    const { codes, dictionary, validity } = encoded;
                    const code =
                        validity && !isValidCode(validity, row)
                            ? -1
                            : codes[row];
                    group = slots[code] ??= getDictionaryGroup(
                        dictionary,
                        code,
                        root.children,
                        newOuterGroup
                    );
                }
                for (let k = 0; k < groupReaders.length; k++) {
                    const value = groupReaders[k](row);
                    if (
                        value !== null &&
                        typeof value === "object" &&
                        !(group.children instanceof InternMap)
                    ) {
                        group.children = new InternMap(group.children);
                    }
                    let child = group.children.get(value);
                    if (!child) {
                        child = newGroup(k + 1 < groupReaders.length);
                        group.children.set(value, child);
                    }
                    group = child;
                }
                group.count += width;
                if (!valueReaders.length) continue;
                const end = row + width;
                if (numericColumns && !group.values && end <= block.length) {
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
        const columns = fieldNames.map(() => /** @type {unknown[]} */ ([]));
        let length = 0;
        /** @param {Group} group @param {unknown[]} path @param {number} [depth] */
        function emit(group, path, depth = 0) {
            if (group.children) {
                for (const [key, child] of group.children) {
                    path[depth] = key;
                    emit(child, path, depth + 1);
                }
            } else {
                for (let i = 0; i < depth; i++) columns[i].push(path[i]);
                for (let i = 0; i < reductions.length; i++)
                    columns[depth + i].push(reductions[i](group));
                length++;
            }
        }
        emit(root, []);

        return publish(facet, columns, length);
    }

    return {
        name: "aggregate",
        inputFields: () => new Set([...keys, ...paths].map((p) => p[0])),
        fieldOrigin: closedSchema(fieldNames),
        dictionaryKey,
        run: (table) => table.map(aggregateFacet),
    };
}
