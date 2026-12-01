import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { compileColumnExpression } from "../expressions/compile.js";
import { getDenseFlatColumn } from "../fields.js";
import { preserveOrdering } from "../ordering.js";

/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../../../types/selectionTypes.js").IntervalSelection["intervals"]} Intervals */
/** @typedef {import("../../../spec/transform.js").SelectionFilterParams} SelectionFilterParams */

const emptySelection = new Uint32Array(0);

/** @param {Block} block @param {string} field */
function numericColumn(block, field) {
    const column = getDenseFlatColumn(block, field);
    return ArrayBuffer.isView(column) && typeof column[0] === "number"
        ? /** @type {ArrayLike<number>} */ (column)
        : undefined;
}

/** @param {Block} block @param {number} count @param {SelectionFilterParams} spec @param {Intervals} intervals */
function filterIntervalBlock(
    block,
    count,
    { fields: { x, y }, empty },
    intervals
) {
    const first = numericColumn(block, x ?? y);
    const twoAxes = x != null && y != null;
    const second = twoAxes ? numericColumn(block, y) : undefined;
    if (!first || (twoAxes && !second)) return;

    // Bind numeric bounds once so brushing doesn't re-read and validate the
    // same selection parameter for every row in the scan.
    const bounds = x == null ? intervals.y : intervals.x;
    const secondBounds = twoAxes ? intervals.y : undefined;
    const lower = bounds?.[0];
    const upper = bounds?.[1];
    const secondLower = secondBounds?.[0];
    const secondUpper = secondBounds?.[1];
    if (bounds && (typeof lower !== "number" || typeof upper !== "number"))
        return;
    if (
        secondBounds &&
        (typeof secondLower !== "number" || typeof secondUpper !== "number")
    )
        return;
    if ((!bounds || (twoAxes && !secondBounds)) && (empty ?? true)) return;
    if (!(lower < upper) || (twoAxes && !(secondLower < secondUpper))) {
        return { ...block, selection: emptySelection };
    }

    const { selection } = block;
    const output = new Uint32Array(count);
    let size = 0;
    for (let i = 0; i < count; i++) {
        const row = selection ? selection[i] : i;
        const value = first[row];
        if (
            lower <= value &&
            value <= upper &&
            (!second ||
                (secondLower <= second[row] && second[row] <= secondUpper))
        )
            output[size++] = row;
    }
    return size === count
        ? block
        : { ...block, selection: output.subarray(0, size) };
}

/**
 * @param {{expr: string}} spec
 * @param {import("../expressions/compile.js").ExpressionCompiler} compile
 * @param {Readonly<Record<string, string>>} [facetBindings]
 * @param {SelectionFilterParams} [interval]
 * @returns {import("../graph.js").Operator}
 */
export function createFilter({ expr }, compile, facetBindings, interval) {
    const expression = compileColumnExpression(
        expr,
        compile,
        facetBindings,
        "filter"
    );
    return {
        name: "filter",
        parameters: expression.parameters,
        indexedExpressionFields: expression.indexedFields,
        run(input, values) {
            const bounds =
                interval &&
                /** @type {import("../../../types/selectionTypes.js").IntervalSelection} */ (
                    values[interval.param]
                )?.intervals;
            const output = mapBlocks(input, (block, facet) => {
                const count = rowCount(block);
                if (!count) return block;
                const filtered =
                    bounds &&
                    filterIntervalBlock(block, count, interval, bounds);
                if (filtered) return filtered;

                const prepared = expression.prepareBlock(
                    block,
                    values,
                    facet.metadata
                );
                let selection;
                if (prepared.run) {
                    selection = prepared.run();
                } else {
                    const positions = new Uint32Array(count);
                    let size = 0;
                    for (let i = 0; i < count; i++) {
                        const row = physicalIndex(block, i);
                        if (prepared.evaluate(row)) positions[size++] = row;
                    }
                    selection =
                        size === count
                            ? positions
                            : positions.subarray(0, size);
                }
                return selection.length === count
                    ? block
                    : { ...block, selection };
            });
            return preserveOrdering(input, output, { filtered: true });
        },
    };
}
