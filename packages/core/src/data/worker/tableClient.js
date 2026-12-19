import { workerRecipe } from "./region.js";
import { applySelection, packSelection } from "./selection.js";

/** @typedef {import("../columnar/graph.js").DeferredRequest} Request */
/** @typedef {import("../columnar/graph.js").Completion} Completion */
/** @typedef {import("../columnarViewBinding.js").default} Binding */
/** @typedef {import("../../view/view.js").default} View */

/**
 * Place one fixed region. Core owns the active request and latest demand.
 * Normally a reply goes straight back to the binding. A host coordinating
 * multiple workers may instead publish several completions together.
 * @param {Binding} binding
 * @param {Parameters<Binding["defer"]>[0]} region
 * @param {{workerFactory:()=>Worker, report:(error:unknown)=>void, owner?:View,
 * publish?:(reply:Completion)=>void}} options
 */
export function placeTableWorker(
    binding,
    region,
    { workerFactory, report, owner = binding.root, publish }
) {
    const plan = binding.defer(
        region,
        (change) => {
            if (change.start) run(change.start, change.accepted);
        },
        report
    );
    const recipe = workerRecipe(plan);
    const returnSelection =
        recipe.steps.length === 1 &&
        recipe.steps[0].operation.type === "filter";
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
            if (publish) publish(reply);
            else binding.completeDeferred(new Map([[plan.output, reply]]));
        } catch (error) {
            report(error);
        }
    }

    /** @param {Request} start @param {import("../columnar/graph.js").AcceptedRevisions} accepted */
    function run(start, accepted) {
        active = start;
        const { input, base, parameters, sides } = start;
        const sendTable = base.revision !== sentRevision;
        try {
            worker ??= createWorker();
            const packed = plan.selectedInput
                ? packSelection(base.table, input.table)
                : undefined;
            // Cloning a stable selection would invalidate its branch in the worker.
            /** @type {[number, unknown][]} */
            const parameterUpdates = [];
            for (const [i, parameter] of parameters.entries())
                if (parameter !== sentParameters[i])
                    parameterUpdates.push([i, parameter.value]);

            /** @type {import("./tableRunner.js").TableInput} */
            const message = {
                recipe: sentRevision === -1 ? recipe : undefined,
                table: sendTable ? base.table : undefined,
                sides: sides.map((side, i) =>
                    side.revision === sideRevisions[i] ? undefined : side.table
                ),
                outputIndices: start.outputIndices,
                selections: packed?.selections,
                parameterUpdates,
                accepted,
                returnSelection,
            };
            worker.postMessage(message, packed?.transfer ?? []);
        } catch (error) {
            dispose();
            // Paired publication must also hear about a failed send.
            globalThis.queueMicrotask(() => {
                if (!owner.isDisposed) finish({ fatal: error });
            });
            return;
        }
        sides.forEach((side, i) => {
            sideRevisions[i] = side.revision;
        });
        sentParameters = parameters;
        sentRevision = base.revision;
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
                            request.base.table,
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

    return { output: plan.output, dispose };
}
