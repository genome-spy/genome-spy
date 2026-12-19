/* global Worker, URL */
import { workerRecipe } from "./region.js";
import { applySelection, packSelection } from "./selection.js";

/** @typedef {import("../src/data/columnar/graph.js").DeferredRequest} Request */
/** @typedef {import("../src/data/columnar/graph.js").Completion} Completion */
/** @typedef {{sentBytes:number, receivedBytes:number, ms:number}} Stats */

/** @param {import("../src/data/columnarViewBinding.js").default} binding
 * @param {import("../src/view/view.js").default} view
 */
export function findSpan(binding, view) {
    const [filter, aggregate] = binding
        .debugNodes()
        .filter((node) => node.view === view && node.kind === "transform")
        .filter(
            ({ params }) =>
                params &&
                typeof params === "object" &&
                "type" in params &&
                (params.type === "filter" || params.type === "aggregate")
        )
        .toArray();
    if (!filter || !aggregate)
        throw new Error("Missing filter and aggregate in " + view.name);
    return { first: filter.handle, last: aggregate.handle };
}

/**
 * Each worker owns a fixed span and accepts one request at a time.
 * @param {import("./region.js").Plan} plan
 * @param {(reply:Completion, stats?:Stats)=>void} finish
 * @param {"input" | "output"} [selection] Where to transfer only row indices.
 */
export function createSpanWorker(plan, finish, selection) {
    const recipe = workerRecipe(plan);
    if (recipe.sideCount)
        throw Error("Brush workers cannot receive side tables.");

    /** @type {Worker} */
    let worker;
    /** @type {Request | undefined} */
    let active;
    let sentRevision = -1;
    let sentBytes = 0;
    let sent = 0;
    /** @param {Request} start @param {number} delay */
    function run(start, delay) {
        active = start;
        const { input, base, parameters } = start;
        const sendTable = base.revision !== sentRevision;
        try {
            worker ??= createWorker();
            const packed =
                selection === "input"
                    ? packSelection(base.table, input.table)
                    : undefined;
            sentBytes = packed?.bytes ?? 0;
            /** @type {import("./countWorker.js").CountInput} */
            const message = {
                recipe: sent === 0 ? recipe : undefined,
                table: sendTable ? base.table : undefined,
                selections: packed?.selections,
                values: parameters.map((p) => p.value),
                returnSelection: selection === "output",
                delay,
            };
            worker.postMessage(message, packed?.transfer ?? []);
        } catch (error) {
            dispose();
            throw error;
        }
        sentRevision = base.revision;
        if (sendTable) sent++;

        return sent;
    }

    function createWorker() {
        const instance = new Worker(
            new URL("./countWorker.js", import.meta.url),
            { type: "module" }
        );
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

            finish(
                { request, outcome },
                { sentBytes, receivedBytes: data.bytes, ms: data.ms }
            );
        };
        instance.onerror = (event) => {
            event.preventDefault();
            stop(new Error(event.message || "The count worker stopped."));
        };
        instance.onmessageerror = () =>
            stop(new Error("Cannot read the count worker response."));
        return instance;
    }

    function dispose() {
        active = undefined;
        if (!worker) return;
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
        worker.terminate();
    }

    /** @param {unknown} fatal */
    function stop(fatal) {
        dispose();
        finish({ fatal });
    }

    return { run, dispose };
}
