import {
    createAggregate,
    createAlignmentMismatches,
    createBin,
    createCollect,
    createCoverage,
    createFilter,
    createFlattenCigar,
    createFlattenSequence,
    createFormula,
    createIdentifier,
    createLookup,
    createPileup,
    createProject,
    createPublish,
    createStack,
    createWindow,
} from "../columnar/index.js";
import {
    isIntervalSelection,
    selectionFilterOptions,
} from "../../selection/selection.js";
import { compileExpression } from "../../paramRuntime/expressionCompiler.js";
import { buildRunner } from "./region.js";
import { prepareTable } from "./prepareTable.js";
import { packSelection } from "./selection.js";

/** The table worker entry chooses the available operators. Reconstruct them
 * with the same columnar factories as the host, without a view or scales.
 * @param {import("./region.js").Region} recipe
 * @param {ReadonlyMap<number, unknown>} initial
 */
function buildTableRunner(recipe, initial) {
    return buildRunner(recipe, (spec, slots, facetBindings) => {
        switch (spec.type) {
            case "aggregate":
                return createAggregate(spec);
            case "alignmentMismatches":
                return createAlignmentMismatches(spec);
            case "bin":
                return createBin(spec, compileExpression);
            case "collect":
                return createCollect(spec);
            case "coverage":
                return createCoverage(spec);
            case "flattenCigar":
                return createFlattenCigar(spec);
            case "flattenSequence":
                return createFlattenSequence(spec);
            case "formula":
                return createFormula(spec, compileExpression, facetBindings);
            case "identifier":
                return createIdentifier(false, spec.range);
            case "lookup":
                return createLookup(spec, { self: spec.self });
            case "pileup":
                return createPileup(spec);
            case "project":
                return createProject(spec);
            case "publish":
                return createPublish(spec);
            case "stack":
                return createStack(spec);
            case "window":
                return createWindow(spec);
            case "filter": {
                if ("expr" in spec)
                    return createFilter(spec, compileExpression, facetBindings);
                // The first capture supplies the selection shape. Later invocations
                // read the live value from this filter's own parameter slot.
                const selection =
                    /** @type {import("../../types/selectionTypes.js").Selection} */ (
                        initial.get(slots[spec.param])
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
 * @property {import("./region.js").Region} [recipe]
 * @property {Table} [table]
 * @property {number} [windowId] Accepted reader request supplying a changed input.
 * @property {(Table | undefined)[]} sides
 * @property {ReadonlyMap<number, unknown>} parameterUpdates Changed slots since the last dispatch.
 * @property {readonly number[]} outputIndices Active slots in collector order.
 * @property {import("../columnar/graph.js").AcceptedRevisions} accepted Revisions held by the host in fixed slot order.
 */

/** One retained graph and its input columns per worker. */
export function createTableProcessor() {
    /** @type {ReturnType<typeof buildTableRunner>} */
    let compute;

    /** @type {Table} */
    let base;
    let returnSelection = false;

    /** @param {TableInput} request */
    function run(request) {
        const { table, outputIndices } = request;
        if (returnSelection && table) base = table;
        const exports = compute(
            table,
            request.parameterUpdates,
            request.sides,
            outputIndices
        );
        /** @type {import("../columnar/graph.js").ExportResult[]} */
        const results = exports.map((result, i) => {
            if (result.status === "failed") return result;
            const { revision: workerRevision, facets: table } = result.snapshot;
            return request.accepted[outputIndices[i]] === workerRevision
                ? { status: "unchanged", workerRevision }
                : {
                      status: "ready",
                      table: prepareTable(table),
                      workerRevision,
                  };
        });
        const [result] = results;
        if (returnSelection && result.status === "ready") {
            const { selections, transfer } = packSelection(base, result.table);
            return {
                outcome: { status: "selection", selections },
                transfer,
            };
        }
        return {
            outcome:
                results.length === 1 ? result : { status: "batch", results },
            transfer: /** @type {ArrayBuffer[]} */ ([]),
        };
    }

    /** @param {TableInput} data */
    return (data) => {
        // Installation failures are fatal. An ordinary execution error can
        // recover when parameters or input tables change on the next job.
        if (data.recipe) {
            const { steps } = data.recipe;
            // Export slot zero means the reader owns the input. The host
            // cannot reconstruct a filtered table from indices alone.
            returnSelection =
                !data.recipe.outputs.includes(0) &&
                steps.length === 1 &&
                steps[0].operation.type === "filter";
            compute = buildTableRunner(data.recipe, data.parameterUpdates);
        }
        try {
            return run(data);
        } catch (error) {
            return {
                outcome: { status: "failed", error },
                transfer: /** @type {ArrayBuffer[]} */ ([]),
            };
        }
    };
}
