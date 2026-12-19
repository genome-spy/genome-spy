import { createReaderClient } from "./readerClient.js";
import { workerRecipe } from "./region.js";
import { prepareTable } from "./prepareTable.js";
import { applySelection } from "./selection.js";

/** @typedef {import("../columnar/graph.js").DeferredRequest} Request */
/** @typedef {import("../columnar/graph.js").Completion} Completion */
/** @typedef {import("../columnarViewBinding.js").default} Binding */
/** @typedef {import("../../view/view.js").default} View */

/**
 * Place one fixed region. Core owns the active request and latest demand.
 * @param {Binding} binding
 * @param {Parameters<Binding["defer"]>[0] & {source?:import("./placement.js").DataSourceWithReader}} region
 * @param {{workerFactory:()=>Worker, report:(error:unknown)=>void, owner:View}} options
 */
export function placeWorker(binding, region, { workerFactory, report, owner }) {
    const plan = binding.defer(region, run, report);
    const recipe = workerRecipe(plan);
    const { source } = region;
    const reader =
        source &&
        createReaderClient(source.windowReader, (message) =>
            (worker ??= createWorker()).postMessage(message)
        );
    if (source) source.windowReader = reader.instance;

    /** @type {Request | undefined} */
    let sent;

    /** @type {Worker | undefined} */
    let worker;

    /** @type {Request | undefined} */
    let active;

    owner.registerDisposer(() => dispose(new Error("Worker view disposed.")));

    /** @param {Completion} reply */
    function finish(reply) {
        try {
            binding.completeDeferred(plan.output, reply);
        } catch (error) {
            report(error);
        }
    }

    /** @param {import("../columnar/graph.js").Dispatch} job */
    function run({ start, accepted }) {
        active = start;
        const { input, parameters, sides } = start;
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
                windowId:
                    changed && input.status === "resident"
                        ? input.id
                        : undefined,
                sides: sides.map(
                    /** @returns {import("../columnar/graph.js").SourceUpdate | undefined} */ (
                        side,
                        i
                    ) => {
                        if (side === sent?.sides[i]) return undefined;
                        if (side.status === "ready")
                            return {
                                status: "ready",
                                table: prepareTable(side.table),
                            };
                        // Keep host handles and potentially non-cloneable errors here.
                        return side.status === "failed"
                            ? { status: "failed", error: undefined }
                            : side;
                    }
                ),
                outputIndices: start.outputIndices,
                parameterUpdates,
                accepted,
            };
            worker.postMessage(message);
        } catch (error) {
            dispose(error);
            // The binding settles a failed dispatch with the other endpoints.
            throw error;
        }
        sent = start;
    }

    function createWorker() {
        const instance = workerFactory();
        instance.onmessage = ({ data }) => {
            if ("reader" in data) {
                reader.receive(data);
                return;
            }
            const request = active;
            let outcome = data.outcome;
            try {
                // Decode with this request's storage before settlement can start the next job.
                if (outcome.status === "selection") {
                    if (request.input.status !== "ready")
                        throw Error("Missing local selection input.");
                    outcome = {
                        status: "ready",
                        table: applySelection(
                            request.input.table,
                            outcome.selections
                        ),
                    };
                }
            } catch (error) {
                stop(error);
                return;
            }

            active = undefined;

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
        active = sent = undefined;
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
