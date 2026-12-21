import {
    createAggregate,
    createAlignmentMismatches,
    createBin,
    createCollect,
    createCoverage,
    createFilter,
    createFlatten,
    createFlattenCigar,
    createFlattenSequence,
    createFormula,
    createIdentifier,
    createLinearizeGenomicCoordinate,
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
import { locatedFieldPath } from "../columnar/fields.js";
import { createTablePacker } from "./packTable.js";
import { scanFieldDomain } from "../fieldDomain.js";
import { packSelection } from "./selection.js";

/** @typedef {{slot:number, count:number, operator:ReturnType<typeof createIdentifier>}} BlockRequest */
/** @typedef {{grants:(number | undefined)[]}} BlockReply */
/** @typedef {TableInput | BlockReply} TableMessage */

/**
 * Only this producer needs to settle again when its grant arrives.
 * @param {BlockRequest[]} requests
 * @param {number} slot
 * @param {boolean} preserveExisting
 * @returns {import("../columnar/graph.js").Operator}
 */
function workerIdentifier(requests, slot, preserveExisting) {
    const operator = createIdentifier(undefined, preserveExisting);
    return {
        name: operator.name,
        parameters: ["blocks"],
        ready({ blocks }, sides, input) {
            const count = operator.missingBlocks(input);
            if (!count) return true;
            // A smaller input can still fit after an oversized request fails.
            const grant = /** @type {{denied?:number} | undefined} */ (blocks);
            if (grant?.denied && count >= grant.denied)
                throw new RangeError("Record identifier space exhausted.");
            requests.push({ slot, count, operator });
            return false;
        },
        run: operator.run,
    };
}

/** The table worker entry chooses the available operators. Reconstruct them
 * with the same columnar factories as the host, without a view or scales.
 * @param {import("./region.js").Region} recipe
 * @param {ReadonlyMap<number, unknown>} initial
 * @param {BlockRequest[]} requests
 */
function buildTableRunner(recipe, initial, requests) {
    return buildRunner(recipe, (spec, slots, facetBindings) => {
        switch (spec.type) {
            case "aggregate":
                return createAggregate(spec);
            case "alignmentMismatches":
                return createAlignmentMismatches(spec);
            case "bin":
                return createBin(spec, compileExpression);
            case "collect":
                // Structured cloning strips custom Error properties. Keep
                // the field context alongside the original error instead.
                return createCollect(spec, (field, property) =>
                    locatedFieldPath(field, (cause) => ({
                        collectField: field,
                        property,
                        cause,
                    }))
                );
            case "coverage":
                return createCoverage(spec);
            case "flatten":
                return createFlatten(spec);
            case "flattenCigar":
                return createFlattenCigar(spec);
            case "flattenSequence":
                return createFlattenSequence(spec);
            case "formula":
                return createFormula(spec, compileExpression, facetBindings);
            case "identifier":
                return workerIdentifier(
                    requests,
                    slots.blocks,
                    spec.preserveExisting
                );
            case "linearizeGenomicCoordinate":
                return createLinearizeGenomicCoordinate(spec, spec.assembly);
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
 * @property {number} [residentId] Accepted reader request supplying a changed input.
 * @property {(import("../columnar/graph.js").SourceUpdate | undefined)[]} sides
 * @property {ReadonlyMap<number, unknown>} parameterUpdates Changed slots since the last dispatch.
 * @property {readonly number[]} outputIndices Active slots in collector order.
 * @property {import("../columnar/deferredWork.js").AcceptedRevisions} accepted Revisions held by the host in fixed slot order.
 */

/** One retained graph and its input columns per worker. */
export function createTableProcessor() {
    /** @type {ReturnType<typeof buildTableRunner>} */
    let compute;

    /** @type {Table} */
    let base;
    let returnSelection = false;

    /** @type {import("./region.js").Region["domains"]} */
    let fields;

    /** @type {BlockRequest[]} */
    const requests = [];

    /** @type {Pick<TableInput, "accepted" | "outputIndices"> | undefined} */
    let waiting;

    /** @param {BlockReply} reply @returns {TableInput} */
    function resume({ grants }) {
        if (!waiting || grants.length !== requests.length)
            throw Error("Unexpected record ID grants.");

        const parameterUpdates = new Map();
        for (const [i, { slot, count, operator }] of requests.entries()) {
            const first = grants[i];
            if (first === undefined) {
                parameterUpdates.set(slot, { denied: count });
            } else {
                operator.grant(first, count);
                parameterUpdates.set(slot, { first, count });
            }
        }
        requests.length = 0;
        const request = waiting;
        waiting = undefined;
        return { ...request, sides: [], parameterUpdates };
    }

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

        if (requests.length) {
            waiting = { accepted: request.accepted, outputIndices };
            return {
                blockRequests: requests.map((r) => r.count),
                transfer: /** @type {ArrayBuffer[]} */ ([]),
            };
        }

        // With a host-owned input a lone filter sends only the indices.
        const [first] = exports;
        if (returnSelection && first.status === "ready") {
            const { selections, transfer } = packSelection(
                base,
                first.snapshot.facets
            );
            return { outcome: { selections }, transfer };
        }

        const { pack, transfer } = createTablePacker();
        /** @type {Map<Table, import("../fieldDomain.js").Summary[]>} */
        const domains = new Map();

        /** @type {import("../columnar/deferredWork.js").ExportResult[]} */
        const results = exports.map((result, i) => {
            if (result.status !== "ready") return result;
            const { revision: workerRevision, facets: table } = result.snapshot;
            const slot = outputIndices[i];
            if (request.accepted[slot] === workerRevision)
                return { status: "unchanged", workerRevision };

            const packed = pack(table);
            const summaries = [];
            for (const field of fields?.[slot] ?? []) {
                try {
                    // Match the byte-code dictionary limit across the entire export.
                    const domain = scanFieldDomain(packed, field, 256);
                    if (domain)
                        summaries.push({
                            ...field,
                            values: Array.from(domain),
                        });
                } catch {
                    // Let the host attach the accessor diagnostic if this
                    // field is actually read. Other outputs remain usable.
                }
            }
            if (summaries.length) domains.set(packed, summaries);
            return { status: "ready", table: packed, workerRevision };
        });
        return { outcome: results, transfer, domains };
    }

    /** @param {TableMessage} message */
    return (message) => {
        const data = "grants" in message ? resume(message) : message;
        if (waiting) throw Error("Expected record ID grants.");
        // Installation failures are fatal. An ordinary execution error can
        // recover when parameters or input tables change on the next job.
        if (data.recipe) {
            const { steps } = data.recipe;
            fields = data.recipe.domains;
            // Export slot zero means the reader owns the input. The host
            // cannot reconstruct a filtered table from indices alone.
            returnSelection =
                !data.recipe.outputs.includes(0) &&
                steps.length === 1 &&
                steps[0].operation.type === "filter";
            compute = buildTableRunner(
                data.recipe,
                data.parameterUpdates,
                requests
            );
        }
        try {
            return run(data);
        } catch (error) {
            return {
                outcome: { error },
                transfer: /** @type {ArrayBuffer[]} */ ([]),
            };
        }
    };
}
