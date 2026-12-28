import { preparedIndexes } from "../columnarXIndex.js";
import { annotateSpecError } from "../../utils/specError.js";
import { createReaderClient } from "./readerClient.js";
import { preparedDomains } from "../fieldDomain.js";
import { workerRecipe } from "./region.js";
import { prepareTable } from "./prepareTable.js";
import { applySelection } from "./selection.js";

/** @typedef {import("../columnar/deferredWork.js").Request} Request */
/** @typedef {import("../columnar/deferredWork.js").Completion} Completion */
/** @typedef {import("../../view/view.js").default} View */

/** Send a failed slot without cloning host handles or the error itself.
 * @param {import("../columnar/graph.js").Result} side
 * @returns {import("../columnar/graph.js").SourceUpdate}
 */
function prepareSide(side) {
    if (side.status === "ready")
        return { status: "ready", table: prepareTable(side.table) };
    return side.status === "failed"
        ? { status: "failed", error: undefined }
        : side;
}

/**
 * Place one fixed region. Core owns the active request and latest demand.
 * @param {ReturnType<import("../columnar/graph.js").Graph["defer"]>} plan
 * @param {import("./region.js").Origins} origins
 * @param {{selectionOnly:boolean, requests:import("./region.js").OutputRequest[], source?:import("./placement.js").ReaderSource, workerFactory:()=>Worker, identifierPool:import("../columnar/index.js").IdentifierPool, complete:(reply:Completion)=>void, report:(error:unknown)=>void, owner:View}} options
 */
export function createTableClient(
    plan,
    origins,
    {
        source,
        workerFactory,
        identifierPool,
        complete,
        report,
        owner,
        requests,
        selectionOnly,
    }
) {
    const recipe = workerRecipe(plan, origins);
    recipe.requests = requests;
    recipe.selectionOnly = selectionOnly;
    // Keep diagnostics in recipe order, independent of the live view bindings.
    const locators = plan.steps.map(({ handle }) => origins.get(handle).locate);
    const reader =
        source &&
        createReaderClient(
            "windowReader" in source ? source.windowReader : undefined,
            (message) => (worker ??= createWorker()).postMessage(message)
        );
    if (source) {
        if ("workerLoad" in source) source.workerLoad = reader.load;
        else source.windowReader = reader.instance;
    }

    /** @type {Request | undefined} */
    let sent;

    /** @type {Worker | undefined} */
    let worker;

    owner.registerDisposer(() => dispose(new Error("Worker view disposed.")));

    return run;

    /** @param {Completion} reply */
    function finish(reply) {
        try {
            complete(reply);
        } catch (error) {
            report(error);
        }
    }

    /** @param {import("../columnar/deferredWork.js").Dispatch} job */
    function run({ start, accepted }) {
        const { input, parameters, sides } = start;
        // Tile caches can already own the final table.
        // Cloning it could fail even though no worker transform needs it.
        if (input.status === "ready" && !recipe.steps.length) {
            queueMicrotask(() => finish({ request: start, outcome: [input] }));
            return;
        }
        const changed = input !== sent?.input;
        try {
            worker ??= createWorker();
            // Cloning a stable selection would invalidate its branch in the worker.
            /** @type {Map<number, unknown>} */
            const parameterUpdates = new Map();
            for (const [i, parameter] of parameters.entries())
                if (parameter !== sent?.parameters[i])
                    parameterUpdates.set(i, parameter.value);

            /** @type {import("./tableRunner.js").TableInput} */
            const message = {
                recipe: !sent ? recipe : undefined,
                table:
                    changed && input.status === "ready"
                        ? prepareTable(input.table)
                        : undefined,
                residentId:
                    changed && input.status === "resident"
                        ? input.id
                        : undefined,
                sides: sides.map((side, i) =>
                    side === sent?.sides[i] ? undefined : prepareSide(side)
                ),
                outputIndices: start.outputIndices,
                parameterUpdates,
                accepted,
            };
            sent = start;
            worker.postMessage(message);
        } catch (error) {
            dispose(error);
            // The binding settles a failed dispatch with the other endpoints.
            throw error;
        }
    }

    function createWorker() {
        const instance = workerFactory();
        instance.onmessage = ({ data }) => {
            if ("reader" in data) {
                reader.receive(data);
                return;
            }
            const request = sent;
            const { outcome } = data;
            try {
                // Block grants resume the active job. Only its final reply
                // can advance the host's accepted revisions.
                if ("blockRequests" in data) {
                    const grants = data.blockRequests.map(
                        (/** @type {number} */ count) =>
                            identifierPool.reserveBlocks(count)
                    );
                    instance.postMessage({ grants });
                    return;
                }
                for (const [table, summaries] of data.domains ?? [])
                    preparedDomains.set(table, summaries);
                for (const [blocks, index] of data.indexes ?? [])
                    preparedIndexes.set(blocks, index);
                if (Array.isArray(outcome)) {
                    for (const [i, result] of outcome.entries()) {
                        if (result.status === "selection") {
                            if (request.input.status !== "ready")
                                throw Error("Missing local selection input.");
                            outcome[i] = {
                                status: "ready",
                                workerRevision: result.workerRevision,
                                table: applySelection(
                                    request.input.table,
                                    result.selections
                                ),
                            };
                            continue;
                        }
                        if (
                            result.status !== "failed" ||
                            !result.error?.fieldArgs
                        )
                            continue;
                        const locate = locators[result.step - 1];
                        /** @type {{fieldArgs: Parameters<typeof locate>, cause: unknown}} */
                        const { fieldArgs, cause } = result.error;
                        result.error = annotateSpecError(
                            cause,
                            locate?.(...fieldArgs).diagnostic
                        );
                    }
                }
            } catch (error) {
                stop(error);
                return;
            }

            finish({ request, outcome });
        };
        instance.onerror = (event) => {
            event.preventDefault();
            stop(new Error(event.message || "The table worker stopped."));
        };
        instance.onmessageerror = () =>
            stop(new Error("Cannot read the table worker response."));
        return instance;
    }

    /** @param {unknown} error */
    function dispose(error) {
        reader?.stop(error);
        sent = undefined;
        if (!worker) return;
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
        worker.terminate();
        worker = undefined;
    }

    /** @param {unknown} fatal */
    function stop(fatal) {
        dispose(fatal);
        finish({ fatal });
    }
}
