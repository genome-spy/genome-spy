import { workerRecipe } from "./region.js";
import { applySelection } from "./selection.js";

/** @typedef {import("../columnar/graph.js").DeferredRequest} Request */
/** @typedef {import("../columnar/graph.js").Completion} Completion */
/** @typedef {import("../columnarViewBinding.js").default} Binding */
/** @typedef {import("../../view/view.js").default} View */

/**
 * Place one fixed region. Core owns the active request and latest demand.
 * @param {Binding} binding
 * @param {Parameters<Binding["defer"]>[0]} region
 * @param {{workerFactory:()=>Worker, report:(error:unknown)=>void, owner:View}} options
 */
export function placeTableWorker(
    binding,
    region,
    { workerFactory, report, owner }
) {
    const plan = binding.defer(region, run, report);
    const recipe = workerRecipe(plan);

    /** @type {number[]} */
    const sideRevisions = [];

    /** @type {Request["parameters"]} */
    let sentParameters = [];

    /** @type {Worker | undefined} */
    let worker;

    /** @type {Request | undefined} */
    let active;
    let sentRevision = -1;
    owner.registerDisposer(dispose);

    /** @param {Completion} reply */
    function finish(reply) {
        try {
            binding.completeDeferred(plan.output, reply);
        } catch (error) {
            report(error);
        }
    }

    /** @param {import("../columnar/graph.js").WorkChange} change */
    function run({ start, accepted }) {
        if (!start) return;
        active = start;
        const { input, parameters, sides } = start;
        const sendTable = input.revision !== sentRevision;
        try {
            worker ??= createWorker();
            // Cloning a stable selection would invalidate its branch in the worker.
            /** @type {Map<number, unknown>} */
            const parameterUpdates = new Map();
            for (const [i, parameter] of parameters.entries())
                if (parameter !== sentParameters[i])
                    parameterUpdates.set(i, parameter.value);

            /** @type {import("./tableRunner.js").TableInput} */
            const message = {
                recipe: sentRevision === -1 ? recipe : undefined,
                table: sendTable ? input.table : undefined,
                sides: sides.map((side, i) =>
                    side.revision === sideRevisions[i] ? undefined : side.table
                ),
                outputIndices: start.outputIndices,
                parameterUpdates,
                accepted,
            };
            worker.postMessage(message);
        } catch (error) {
            dispose();
            // The binding settles a failed dispatch with the other endpoints.
            throw error;
        }
        sides.forEach((side, i) => {
            sideRevisions[i] = side.revision;
        });
        sentParameters = parameters;
        sentRevision = input.revision;
    }

    function createWorker() {
        const instance = workerFactory();
        instance.onmessage = ({ data }) => {
            const request = active;
            let outcome = data.outcome;
            try {
                // Decode with this request's storage before settlement can start the next job.
                if (outcome.status === "selection") {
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

    function dispose() {
        active = undefined;
        if (!worker) return;
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
        worker.terminate();
        worker = undefined;
    }

    /** @param {unknown} fatal */
    function stop(fatal) {
        dispose();
        finish({ fatal });
    }
}
