import { workerRecipe } from "../src/data/worker/region.js";
import { applySelection, packSelection } from "../src/data/worker/selection.js";

/** @typedef {import("../src/data/columnar/graph.js").DeferredRequest} Request */
/** @typedef {import("../src/data/columnar/graph.js").Completion} Completion */
/** @typedef {{sentBytes:number, receivedBytes:number, ms:number}} Stats */

/** @typedef {import("../src/data/columnarViewBinding.js").default} Binding */
/** @typedef {import("../src/view/view.js").default} View */

/** Resolve an authored endpoint, leaving intermediate paths to Graph.
 * @param {Binding} binding @param {View} view
 * @param {import("../src/data/worker/region.js").Spec["type"]} type
 */
export function endpoint(binding, view, type) {
    const matches = binding
        .debugNodes()
        .filter(
            (node) =>
                node.view === view &&
                node.kind === "transform" &&
                node.params &&
                typeof node.params === "object" &&
                "type" in node.params &&
                node.params.type === type
        )
        .toArray();
    if (matches.length !== 1)
        throw Error(`Expected one ${type} in ${view.name}.`);
    return matches[0].handle;
}

/**
 * Place one fixed region. Core owns the active request and latest demand.
 * Normally a reply goes straight back to the binding. A host coordinating
 * multiple workers may instead publish several completions together.
 * @param {Binding} binding
 * @param {import("./region.js").Span} span
 * @param {{workerFactory:()=>Worker, report:(error:unknown)=>void, owner?:View, delay?:()=>number,
 * onWork?:(change:import("../src/data/columnar/graph.js").WorkChange, uploads:number, sideUploads:number)=>void,
 * onResult?:(stats:Stats, success:boolean)=>void,
 * publish?:(reply:Completion)=>void}} options
 */
export function placeTableWorker(
    binding,
    span,
    {
        workerFactory,
        report,
        owner = binding.root,
        delay,
        onWork,
        onResult,
        publish,
    }
) {
    const plan = binding.defer(
        span,
        (change) => {
            if (change.start) run(change.start);
            // UI instrumentation runs after dispatch. Its errors cannot
            // invalidate a job that the worker has already accepted.
            try {
                onWork?.(change, sent, sideSent);
            } catch (error) {
                report(error);
            }
        },
        report
    );
    const recipe = workerRecipe(plan);
    const returnSelection =
        recipe.steps.length === 1 &&
        recipe.steps[0].operation.type === "filter";
    /** @type {number[]} */
    const sideRevisions = [];
    let sideSent = 0;

    /** @type {Worker | undefined} */
    let worker;

    /** @type {Request | undefined} */
    let active;
    let activeDelay = 0;
    let sentRevision = -1;
    let sentBytes = 0;
    let sent = 0;
    owner.registerDisposer(dispose);

    /** @param {Completion} reply @param {Stats} [stats] */
    function finish(reply, stats) {
        try {
            if (publish) publish(reply);
            else binding.completeDeferred(new Map([[plan.output, reply]]));
            if (stats && "outcome" in reply) {
                const { outcome } = reply;
                onResult?.(
                    stats,
                    outcome.status === "batch"
                        ? outcome.results.every(
                              (result) => result.status === "ready"
                          )
                        : outcome.status === "ready"
                );
            }
        } catch (error) {
            report(error);
        }
    }

    /** @param {Request} start */
    function run(start) {
        active = start;
        const { input, base, parameters, sides } = start;
        const sendTable = base.revision !== sentRevision;
        try {
            worker ??= createWorker();
            const packed = span.selectedInput
                ? packSelection(base.table, input.table)
                : undefined;
            sentBytes = packed?.bytes ?? 0;
            /** @type {import("../src/data/worker/tableRunner.js").TableInput} */
            const message = {
                recipe: sent === 0 ? recipe : undefined,
                table: sendTable ? base.table : undefined,
                sides: sides.map((side, i) =>
                    side.revision === sideRevisions[i] ? undefined : side.table
                ),
                selections: packed?.selections,
                values: parameters.map((p) => p.value),
                returnSelection,
            };
            activeDelay = delay?.() ?? 0;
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
            if (side.revision !== sideRevisions[i]) sideSent++;
            sideRevisions[i] = side.revision;
        });
        sentRevision = base.revision;
        if (sendTable) sent++;
    }

    function createWorker() {
        const instance = workerFactory();
        instance.onmessage = async ({ data }) => {
            // Simulate latency in the lab without changing the worker protocol.
            if (activeDelay) {
                await new Promise((resolve) =>
                    globalThis.setTimeout(resolve, activeDelay)
                );
                if (worker !== instance) return;
            }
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

            finish(
                { request, outcome },
                { sentBytes, receivedBytes: data.bytes, ms: data.ms }
            );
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
