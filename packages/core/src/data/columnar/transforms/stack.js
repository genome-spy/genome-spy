import { sum } from "d3-array";
import { compare } from "../kernels/compare.js";
import { prepareRowOutputs, rowCount } from "../block.js";
import {
    blockRows,
    bindBlockRowField,
    bindSharedField,
    orderedOutput,
    selectBlockRuns,
} from "../blockRows.js";
import derivedFields from "../derivedFields.js";
import { fieldPath } from "../fields.js";
import partitionRows, {
    contiguousGroups,
    internDates,
} from "../kernels/partitionRows.js";
import { getContiguousGroups } from "../ordering.js";

/** @typedef {import("../table.js").Block} Block */
/** @typedef {import("../blockRows.js").BlockRow} BlockRow */
/** @param {import("../../../spec/transform.js").StackParams} spec @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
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
    const valuePath = field && locate(field, "field");
    const basePath = baseField && locate(baseField, "baseField");
    const sortPaths = sort
        ? [sort.field].flat().map((name, i) => locate(name, "field", i, "sort"))
        : [];
    const inputs = groupPaths.concat(sortPaths).map((path) => path[0]);
    if (valuePath) inputs.push(valuePath[0]);
    if (basePath) inputs.push(basePath[0]);
    return {
        name: "stack",
        ...derivedFields([as[0], as[1]], inputs),
        run(table) {
            const read = valuePath ? bindStackField(valuePath) : () => 1;
            const readBase = basePath && bindStackField(basePath);

            /** @param {BlockRow} row */
            function finiteValue(row) {
                const value = read(row);
                return Number.isFinite(value) ? value : NaN;
            }

            const compareRows = sort
                ? compare(sortPaths.map(bindStackField), sort.order)
                : undefined;
            return table.map((facet) => {
                /** @type {Map<Block, {output: Block, lower: Float64Array, upper: Float64Array}>} */
                const blocks = new Map();
                const source = facet.blocks.map((input) => {
                    let block = prepareRowOutputs(input, 2);
                    // Each occurrence needs its own writable coordinates.
                    if (blocks.has(block)) block = { ...block };
                    const lower = new Float64Array(block.length);
                    const upper = new Float64Array(block.length);
                    const columns = {
                        ...block.columns,
                        [as[0]]: lower,
                        [as[1]]: upper,
                    };
                    const output = { ...block, columns };
                    blocks.set(block, { output, lower, upper });
                    return block;
                });
                const contiguous = getContiguousGroups(facet, groupPaths);
                const rows = blockRows(source);
                const groups = contiguous
                    ? contiguousGroups(rows, keyReaders, contiguous.ends)
                    : partitionRows(Array.from(rows), internDates(keyReaders));

                // Gap filtering makes the final size unknown. Keep only included
                // rows in that case so a sparse logo retains a compact selection.
                /** @type {BlockRow[] | undefined} */
                const kept = readBase ? [] : undefined;
                const ordered = kept
                    ? undefined
                    : orderedOutput(sum(source, rowCount));

                for (const group of groups) {
                    if (compareRows) group.sort(compareRows);
                    let gaps = 0;
                    let included = group;
                    if (readBase) {
                        included = [];
                        for (const row of group) {
                            if (readBase(row) !== null) included.push(row);
                            else if (
                                offset === "information" &&
                                Number.isFinite(read(row))
                            )
                                gaps++;
                        }
                    }
                    const total =
                        offset === "zero" || offset === "diverging"
                            ? 1
                            : sum(group, finiteValue);
                    let denominator = total;
                    if (offset === "information") {
                        // A gap counts once, even when its row holds an aggregate.
                        const nonGaps = total - gaps;
                        let entropy = 0;
                        for (const row of included) {
                            const probability = finiteValue(row) / nonGaps;
                            if (probability)
                                entropy -= probability * Math.log2(probability);
                        }
                        denominator =
                            (nonGaps / (Math.log2(cardinality) - entropy)) *
                            (nonGaps / total);
                    }
                    let positive = 0;
                    let negative = 0;
                    for (const row of included) {
                        const value = read(row);
                        let left;
                        let right;
                        if (!Number.isFinite(value)) left = right = NaN;
                        else if (offset === "diverging" && value === 0)
                            left = right = 0;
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
                        const { lower, upper, output } = blocks.get(row.block);
                        lower[row.index] = left;
                        upper[row.index] = right;
                        if (kept) kept.push(row);
                        else ordered.add(output, row.index);
                    }
                }
                return {
                    ...facet,
                    blocks: kept
                        ? selectBlockRuns(kept, (b) => blocks.get(b).output)
                        : ordered.finish(),
                };
            });
        },
    };
}

/**
 * Sorting and stacking repeatedly visit the same columns. Keep the last
 * binding for one run so the cache releases its columns when the run finishes.
 * @param {readonly string[]} path
 */
function bindStackField(path) {
    const bind = bindSharedField(path);
    /** @type {import("../table.js").Columns} */
    let columns;
    /** @type {ReturnType<typeof bind>} */
    let read;

    return (/** @type {BlockRow} */ { block, index }) => {
        if (block.columns !== columns) {
            read = bind(block);
            columns = block.columns;
        }
        return read(index);
    };
}
