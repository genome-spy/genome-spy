import {
    createFilter,
    createBin,
    createLookup,
    createFormula,
    createPublish,
    createAggregate,
} from "../src/data/columnar/index.js";
import {
    makeSelectionTestExpression,
    isSelectionActive,
    isIntervalSelection,
} from "../src/selection/selection.js";
import { compileExpression } from "../src/paramRuntime/expressionCompiler.js";
import { buildRunner, tableResult } from "./region.js";
import { applySelection, packSelection } from "./selection.js";

/** The table worker entry chooses the available operators. Reconstruct them
 * with the same columnar factories as the host, without a view or scales.
 * @param {ReturnType<typeof import("./region.js").workerRecipe>} recipe
 * @param {unknown[]} initial
 */
function buildTableRunner(recipe, initial) {
    return buildRunner(recipe, (spec, slots) => {
        switch (spec.type) {
            case "bin":
                return createBin(spec, compileExpression);
            case "lookup":
                return createLookup(spec, { self: spec.self });
            case "formula":
                return createFormula(spec, compileExpression);
            case "publish":
                return createPublish(spec);
            case "aggregate":
                return createAggregate(spec);
            case "filter": {
                if ("expr" in spec)
                    return createFilter(spec, compileExpression);
                // The first capture supplies the selection shape. Later invocations
                // read the live value from this filter's own parameter slot.
                const selection =
                    /** @type {import("../src/types/selectionTypes.js").Selection} */ (
                        initial[slots[spec.param]]
                    );
                if (!isIntervalSelection(selection)) break;
                const fields = spec.fields ?? {};
                const scalar = Object.keys(selection.intervals).every(
                    (axis) =>
                        (axis === "x" || axis === "y") &&
                        fields[axis] != null &&
                        fields[`${axis}2`] == null
                );
                return createFilter(
                    {
                        expr: makeSelectionTestExpression(spec, selection),
                        interval: scalar ? spec : undefined,
                        acceptsAllRows: (values) =>
                            (spec.empty ?? true) &&
                            !isSelectionActive(
                                /** @type {typeof selection} */ (
                                    values[spec.param]
                                )
                            ),
                    },
                    compileExpression
                );
            }
        }
        throw Error("Unsupported table worker operation " + spec.type);
    });
}

/** @typedef {import("../src/data/columnar/block.js").Table} Table */
/** @typedef {{recipe?: ReturnType<typeof import("./region.js").workerRecipe>, table?: Table, sides: (Table | undefined)[], selections?: import("./selection.js").Selections, values:unknown[], returnSelection:boolean, delay:number}} TableInput */

/** One retained graph and its input columns per worker. */
export function createTableProcessor() {
    /** @type {ReturnType<typeof buildTableRunner>} */
    let compute;

    /** @type {Table} */
    let base;

    /** @param {TableInput} request */
    function run({ table, sides, selections, values, returnSelection }) {
        if (table) base = table;
        const input = selections ? applySelection(base, selections) : table;
        const results = compute(input, values, sides).map(tableResult);
        const [result] = results;
        if (returnSelection && result.status === "ready") {
            const { selections, transfer, bytes } = packSelection(
                base,
                result.table
            );
            return {
                outcome: { status: "selection", selections },
                transfer,
                bytes,
            };
        }
        return {
            outcome:
                results.length === 1 ? result : { status: "batch", results },
            transfer: /** @type {ArrayBuffer[]} */ ([]),
            bytes: 0,
        };
    }

    /** @param {TableInput} data */
    return (data) => {
        // Installation failures are fatal. An ordinary execution error can
        // recover when parameters or input tables change on the next job.
        if (data.recipe) compute = buildTableRunner(data.recipe, data.values);
        try {
            return run(data);
        } catch (error) {
            return {
                outcome: { status: "failed", error },
                transfer: /** @type {ArrayBuffer[]} */ ([]),
                bytes: 0,
            };
        }
    };
}
