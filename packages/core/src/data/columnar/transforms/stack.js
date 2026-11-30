import { sum } from "d3-array";
import { accessor, compare } from "vega-util";
import { separateRepeatedRows } from "../block.js";
import {
    blockRows,
    bindBlockRowField,
    bindSharedField,
    selectBlockRuns,
} from "../blockRows.js";
import { fieldPath } from "../fields.js";
import { isDictionaryColumn } from "../dictionaryColumn.js";
import partitionRows, { contiguousGroups } from "../kernels/partitionRows.js";
import { getContiguousGroups } from "../ordering.js";

/** @typedef {import("../blockRows.js").BlockRow} BlockRow */
/** @param {import("../../../spec/transform.js").StackParams} spec @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
export function createStack(
    {
        groupby,
        field,
        baseField,
        sort,
        offset = "zero",
        cardinality = 4,
        as = ["y0", "y1"],
    },
    locate = fieldPath
) {
    const groupPaths = groupby.map((name, i) => locate(name, "groupby", i));
    const keyReaders = groupPaths.map(bindBlockRowField);
    const readValue = field
        ? bindBlockRowField(locate(field, "field"))
        : () => 1;
    const readBase = baseField
        ? bindBlockRowField(locate(baseField, "baseField"))
        : undefined;
    const sortPaths = sort
        ? [sort.field].flat().map((name, i) => locate(name, "field", i, sort))
        : [];
    return {
        name: "stack",
        run(table) {
            const compareRows = sort
                ? compare(sortPaths.map(bindSortField), sort.order)
                : undefined;
            return table.map((facet) => {
                const source = facet.blocks.map(separateRepeatedRows);
                const contiguous = getContiguousGroups(facet, groupPaths);
                const rows = blockRows(source);
                const groups = contiguous
                    ? contiguousGroups(rows, keyReaders, contiguous.ends)
                    : partitionStackRows(rows, keyReaders);
                const blocks = new Map(
                    source.map((block) => [
                        block,
                        {
                            ...block,
                            columns: {
                                ...block.columns,
                                [as[0]]: new Float64Array(block.length),
                                [as[1]]: new Float64Array(block.length),
                            },
                        },
                    ])
                );
                /** @type {BlockRow[]} */
                const ordered = [];
                for (const group of groups) {
                    if (compareRows) group.sort(compareRows);
                    const included = readBase
                        ? group.filter((row) => readBase(row) !== null)
                        : group;
                    const total =
                        offset === "zero" || offset === "diverging"
                            ? 1
                            : sum(group, readValue);
                    let denominator = total;
                    if (offset === "information") {
                        const nonGaps =
                            total - (group.length - included.length);
                        let entropy = 0;
                        for (const row of included) {
                            const probability = readValue(row) / nonGaps;
                            entropy -= probability * Math.log2(probability);
                        }
                        denominator =
                            (nonGaps / (Math.log2(cardinality) - entropy)) *
                            (nonGaps / total);
                    }
                    let positive = 0;
                    let negative = 0;
                    for (const row of included) {
                        const value = readValue(row);
                        let left;
                        let right;
                        if (
                            offset === "diverging" &&
                            (!Number.isFinite(value) || value === 0)
                        )
                            left = right = value === 0 ? 0 : NaN;
                        else if (offset === "diverging" && value < 0) {
                            right = negative;
                            left = negative += value;
                        } else {
                            left = positive;
                            right = positive += value;
                            if (
                                offset === "normalize" ||
                                offset === "information"
                            ) {
                                left /= denominator;
                                right /= denominator;
                            } else if (offset === "center") {
                                left -= total / 2;
                                right -= total / 2;
                            }
                        }
                        const block = blocks.get(row.block);
                        const lower = /** @type {Float64Array} */ (
                            block.columns[as[0]]
                        );
                        const upper = /** @type {Float64Array} */ (
                            block.columns[as[1]]
                        );
                        lower[row.index] = left;
                        upper[row.index] = right;
                        ordered.push(row);
                    }
                }
                return {
                    ...facet,
                    blocks: selectBlockRuns(
                        ordered,
                        (block) => blocks.get(block),
                        source.some((block) =>
                            Object.values(block.columns).some(
                                isDictionaryColumn
                            )
                        )
                    ),
                };
            });
        },
    };
}

/**
 * Sort comparisons often read the same columns many times. The comparator's
 * cache lives for one run so it releases its columns when the run finishes.
 * @param {readonly string[]} path
 */
function bindSortField(path) {
    const bind = bindSharedField(path);
    /** @type {import("../block.js").Columns} */
    let columns;
    /** @type {ReturnType<typeof bind>} */
    let read;

    return accessor((/** @type {BlockRow} */ { block, index }) => {
        if (block.columns !== columns) {
            read = bind(block);
            columns = block.columns;
        }
        return read(index);
    });
}

/** @param {Iterable<BlockRow>} rows @param {((row: BlockRow) => any)[]} keyReaders */
function partitionStackRows(rows, keyReaders) {
    const dates = new Map();
    const accessors = keyReaders.map(
        (read) => (/** @type {BlockRow} */ row) => {
            const key = read(row);
            if (!(key instanceof Date)) return key;
            const time = +key;
            if (!dates.has(time)) dates.set(time, key);
            return dates.get(time);
        }
    );
    return partitionRows(Array.from(rows), accessors);
}
