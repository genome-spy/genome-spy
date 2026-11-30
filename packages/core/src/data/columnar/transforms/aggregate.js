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
import { isValidCode } from "../dictionaryColumn.js";
import {
    bindField,
    commonPrimitiveRunWidth,
    fieldPath,
    getColumn,
    getDictionaryColumn,
} from "../fields.js";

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
    const dictionaryCount =
        paths.length === 0 && keys.length === 1 && keys[0].length === 1;
    const fieldNames = [...groupby, ...names];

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
        dictionaryKey: dictionaryCount ? keys[0][0] : undefined,
        run(table) {
            return table.map((facet) => {
                const root = newGroup();
                /** @type {Map<import("../dictionaryColumn.js").Dictionary, Group[]> | undefined} */
                let codeGroups;
                for (const block of facet.blocks) {
                    const encoded =
                        dictionaryCount &&
                        getDictionaryColumn(block, keys[0][0]);
                    if (encoded) {
                        const { codes, dictionary, validity } = encoded;
                        const selection = block.selection;
                        codeGroups ??= new Map();
                        let groups = codeGroups.get(dictionary);
                        if (!groups) codeGroups.set(dictionary, (groups = []));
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
                            let group = groups[code];
                            if (!group) {
                                // Multiple vocabularies, duplicate levels, and plain
                                // columns all contribute to the same ordered groups.
                                const label =
                                    code === -1 ? null : dictionary[code];
                                group = root.children.get(label);
                                if (!group)
                                    root.children.set(
                                        label,
                                        (group = newGroup())
                                    );
                                groups[code] = group;
                            }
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
                        ? /** @type {(Float64Array | Int32Array | Uint32Array)[]} */ (
                              numeric
                          )
                        : undefined;
                    const width = commonPrimitiveRunWidth(block, keys);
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

                return {
                    ...facet,
                    blocks: [
                        {
                            length,
                            columns: Object.fromEntries(
                                fieldNames.map((name, i) => [name, columns[i]])
                            ),
                        },
                    ],
                };
            });
        },
    };
}
