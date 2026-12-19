import {
    createFilter,
    createCollect,
    createBin,
    createLookup,
    createFormula,
    createPublish,
    createAggregate,
} from "../columnar/index.js";
import {
    isIntervalSelection,
    selectionFilterOptions,
} from "../../selection/selection.js";
import { compileExpression } from "../../paramRuntime/expressionCompiler.js";
import { buildRunner } from "./region.js";
import { applySelection, packSelection } from "./selection.js";

/** The table worker entry chooses the available operators. Reconstruct them
 * with the same columnar factories as the host, without a view or scales.
 * @param {ReturnType<typeof import("./region.js").workerRecipe>} recipe
 * @param {unknown[]} initial
 */
function buildTableRunner(recipe, initial) {
    return buildRunner(recipe, (spec, slots, facetBindings) => {
        switch (spec.type) {
            case "collect":
                return createCollect(spec);
            case "bin":
                return createBin(spec, compileExpression);
            case "lookup":
                return createLookup(spec, { self: spec.self });
            case "formula":
                return createFormula(spec, compileExpression, facetBindings);
            case "publish":
                return createPublish(spec);
            case "aggregate":
                return createAggregate(spec);
            case "filter": {
                if ("expr" in spec)
                    return createFilter(spec, compileExpression, facetBindings);
                // The first capture supplies the selection shape. Later invocations
                // read the live value from this filter's own parameter slot.
                const selection =
                    /** @type {import("../../types/selectionTypes.js").Selection} */ (
                        initial[slots[spec.param]]
                    );
                if (!isIntervalSelection(selection)) break;
                return createFilter(
                    selectionFilterOptions(spec, selection),
                    compileExpression
                );
            }
        }
        throw Error("Unsupported table worker operation " + spec.type);
    });
}

/** @typedef {import("../columnar/block.js").Table} Table */
/**
 * @typedef {object} TableInput
 * @property {ReturnType<typeof import("./region.js").workerRecipe>} [recipe]
 * @property {Table} [table]
 * @property {(Table | undefined)[]} sides
 * @property {import("./selection.js").Selections} [selections]
 * @property {[number, unknown][]} parameterUpdates Changed slots since the last dispatch.
 * @property {readonly number[]} [outputIndices] Active slots in collector order.
 * @property {import("../columnar/graph.js").AcceptedRevisions} accepted Revisions held by the host in fixed slot order.
 * @property {boolean} returnSelection
 */

/** One retained graph and its input columns per worker. */
export function createTableProcessor() {
    /** @type {ReturnType<typeof buildTableRunner>} */
    let compute;

    /** @type {Table} */
    let base;

    /** @type {unknown[]} */
    const values = [];

    /** @param {TableInput} request */
    function run({
        table,
        sides,
        selections,
        accepted,
        returnSelection,
        outputIndices,
    }) {
        if (table) base = table;
        const input = selections ? applySelection(base, selections) : table;
        /** @type {import("../columnar/graph.js").ExportResult[]} */
        const results = compute(input, values, sides, outputIndices).map(
            (result, i) => {
                if (result.status === "failed") return result;
                const { revision: workerRevision, facets: table } =
                    result.snapshot;
                return accepted[outputIndices?.[i] ?? i] === workerRevision
                    ? { status: "unchanged", workerRevision }
                    : { status: "ready", table, workerRevision };
            }
        );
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
        // Apply even if the host discards the previous reply. Input delivery
        // and output acceptance have independent lifetimes.
        for (const [i, value] of data.parameterUpdates) values[i] = value;

        // Installation failures are fatal. An ordinary execution error can
        // recover when parameters or input tables change on the next job.
        if (data.recipe) compute = buildTableRunner(data.recipe, values);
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
