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
import { bindField, commonPrimitiveRunWidth, fieldPath } from "../fields.js";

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
/** @typedef {{children: Map<unknown, Group>, count: number, values: unknown[][]}} Group */

/**
 * @param {{groupby?: readonly string[], fields?: readonly string[], ops?: readonly AggregateOp[], as?: readonly string[]}} spec
 * @returns {import("../graph.js").Operator}
 */
export function createAggregate({ groupby = [], fields, ops, as }) {
    if (fields && fields.length !== ops?.length) {
        throw new Error("Fields and ops must have the same length.");
    }
    if (fields && as && as.length !== fields.length) {
        throw new Error("Fields and as must have the same length.");
    }

    const keys = groupby.map(fieldPath);
    const operations = fields ? ops : /** @type {const} */ (["count"]);
    const names = fields
        ? (as ?? fields.map((field, i) => `${ops[i]}_${field}`))
        : ["count"];
    /** @type {Map<string, number>} */
    const inputs = new Map();
    const reductions = operations.map((op, i) => {
        if (op === "count") return (/** @type {Group} */ group) => group.count;
        if (!Object.hasOwn(reducers, op))
            throw new Error(`Unknown aggregate operation "${op}".`);
        const field = fields[i];
        if (!inputs.has(field)) inputs.set(field, inputs.size);
        const slot = inputs.get(field);
        return (/** @type {Group} */ group) => reducers[op](group.values[slot]);
    });
    const paths = Array.from(inputs.keys(), fieldPath);
    const fieldNames = [...groupby, ...names];

    /** @returns {Group} */
    function newGroup() {
        return {
            children: new Map(),
            count: 0,
            values: paths.map(() => /** @type {unknown[]} */ ([])),
        };
    }

    return {
        name: "aggregate",
        run(table) {
            return table.map((facet) => {
                const root = newGroup();
                for (const block of facet.blocks) {
                    const groupReaders = keys.map((path) =>
                        bindField(block, path)
                    );
                    const valueReaders = paths.map((path) =>
                        bindField(block, path)
                    );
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
                        const end = row + width;
                        for (let r = row; r < end; r++) {
                            for (let j = 0; j < valueReaders.length; j++) {
                                group.values[j].push(valueReaders[j](r));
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
