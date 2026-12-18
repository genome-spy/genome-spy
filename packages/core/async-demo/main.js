/* global document, Worker, URL, fetch, structuredClone */
import { GenomeSpy, intervalSelection, icon, favIcon } from "../src/index.js";
import { applySelection, packSelection } from "./selection.js";

/** @typedef {import("../src/data/columnar/graph.js").DeferredRequest} Request */
/** @param {string} id */
const el = (id) => document.getElementById(id);
el("icon").setAttribute("src", icon);
document.querySelector('link[rel="icon"]').setAttribute("href", favIcon);

const delay = /** @type {HTMLInputElement} */ (el("delay"));
const rows = /** @type {HTMLSelectElement} */ (el("rows"));
const placement = /** @type {HTMLSelectElement} */ (el("placement"));
/** @type {Record<string, Parameters<typeof intervalSelection>[0]>} */
const presets = {
    initial: { x: [2.5, 4], y: [-0.6, 0.6] },
    wide: { x: [0, 6], y: [-1, 1] },
    none: { x: [1, 2], y: [-1, -0.5] },
    clear: { x: null, y: null },
};

/** @param {unknown} reason */
function report(reason) {
    el("error").textContent = String(reason);
    el("status").textContent = "Failed";
    return true;
}

/** One in flight, plus the latest gesture. The graph decides which replies publish.
 * @param {import("../src/data/columnarViewBinding.js").default} binding
 */
function startWorker(binding) {
    // Resolve the authored span only after the binding has wired the scoped brush.
    const nodes = binding
        .debugNodes()
        .filter(
            (node) => node.view?.name === "count" && node.kind === "transform"
        );
    const [filter, aggregate] = nodes
        .filter(
            ({ params }) =>
                params &&
                typeof params === "object" &&
                "type" in params &&
                (params.type === "filter" || params.type === "aggregate")
        )
        .toArray();
    const localFilter = placement.value === "aggregate";
    const localAggregate = placement.value === "filter";
    const span = {
        filter: localFilter ? undefined : filter.params,
        aggregate: localAggregate ? undefined : aggregate.params,
    };
    const complete = binding.defer(
        {
            first: localFilter ? aggregate.handle : filter.handle,
            last: localAggregate ? filter.handle : aggregate.handle,
            selectedInput: localFilter,
        },
        onWorkChange,
        report
    );
    /** @type {Worker} */
    let worker;

    /** @type {Request | undefined} */
    let active;
    let sentRevision = -1;
    let sentBytes = 0;
    let sent = 0;
    let completed = 0;
    let intermediate = 0;

    /** @param {import("../src/data/columnar/graph.js").WorkChange} change */
    function onWorkChange({ start, pending }) {
        if (start) {
            active = start;
            const { input, base, parameter } = start;
            const sendTable = base.revision !== sentRevision;
            try {
                worker ??= createWorker();
                const packed = localFilter
                    ? packSelection(base.table, input.table)
                    : undefined;
                sentBytes = packed?.bytes ?? 0;
                worker.postMessage(
                    {
                        span: sent === 0 ? span : undefined,
                        table: sendTable ? base.table : undefined,
                        selections: packed?.selections,
                        brush: parameter?.value,
                        delay: delay.valueAsNumber,
                    },
                    packed?.transfer ?? []
                );
            } catch (error) {
                dispose();
                throw error;
            }
            sentRevision = base.revision;
            if (sendTable) sent++;
        }
        el("pending").textContent = String(pending);
        el("sent").textContent = String(sent);
        el("status").toggleAttribute("data-busy", pending > 0);
        el("status").textContent = pending ? "Counting…" : "Ready";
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
            el("time").textContent = data.ms.toFixed(2) + " ms";
            try {
                el("out").textContent = sentBytes.toLocaleString() + " B";
                el("in").textContent = data.bytes.toLocaleString() + " B";
                if (outcome.status === "ready") el("error").textContent = "";
                complete({ request, outcome });
                if (outcome.status === "ready") {
                    el("completed").textContent = String(++completed);
                    if (active)
                        el("intermediate").textContent = String(++intermediate);
                }
            } catch (error) {
                report(error);
            }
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
        complete({ fatal });
    }
    return dispose;
}

class CountDemo extends GenomeSpy {
    /** @type {() => void} */
    disposeWorker;

    /** @param {import("../src/genomeSpy.js").BroadcastEventType} type @param {unknown} payload */
    broadcast(type, payload) {
        if (type === "dataFlowBuilt" && placement.value !== "main") {
            this.disposeWorker = startWorker(
                this.viewRoot.context.columnarBinding
            );
        }
        super.broadcast(type, payload);
    }

    destroy() {
        this.disposeWorker?.();
        super.destroy();
    }
}

const original = await fetch(
    "/examples/docs/grammar/transform/filter/selection-predicate-filter.json"
).then((r) => r.json());
/** @type {CountDemo} */
let demo;

// Keep the same brush when comparing placements, including a cleared selection.
/** @type {import("../src/types/selectionTypes.js").IntervalSelection["intervals"]} */
let savedBrush = original.vconcat[1].params[0].value;
async function show() {
    if (demo?.viewRoot) {
        const brush =
            /** @type {import("../src/types/selectionTypes.js").IntervalSelection} */ (
                demo.getParam("brush").getValue()
            );
        savedBrush = structuredClone(brush.intervals);
    }
    demo?.destroy();
    el("plot").replaceChildren();
    el("error").textContent = "";
    el("status").textContent = "Loading";
    el("status").removeAttribute("data-busy");
    const synchronous = placement.value === "main";
    for (const id of ["filter", "aggregate"])
        el(id).classList.toggle(
            "worker",
            placement.value === "both" || placement.value === id
        );
    for (const id of ["pending", "completed", "intermediate", "sent"])
        el(id).textContent = synchronous ? "—" : "0";
    for (const id of ["time", "in", "out"]) el(id).textContent = "—";
    delay.disabled = synchronous;
    for (const button of document.querySelectorAll("button"))
        button.disabled = true;

    const spec = structuredClone(original);
    spec.baseUrl = "/examples/";
    spec.padding = 10;
    spec.vconcat[0].name = "count";
    const points = spec.vconcat[1];
    points.params[0].value = savedBrush;
    points.encoding.color = {
        condition: { param: "brush", value: "#0b8d7c" },
        value: "#376acb",
    };

    const n = Number(rows.value);
    if (n !== 17) {
        spec.data = {
            values: Array.from({ length: n }, (_, i) => {
                const x = (2 * Math.PI * i) / n;
                return {
                    x,
                    sin: 0.72 * Math.sin(x) + 0.28 * Math.sin(i * 17),
                    cos: Math.cos(x),
                };
            }),
        };
        points.mark.size = n > 10000 ? 4 : 9;
        points.mark.opacity = n > 10000 ? 0.25 : 0.6;
    }

    demo = new CountDemo(el("plot"), spec, { onError: report });
    const current = demo;
    if ((await current.launch()) && current === demo) {
        for (const button of document.querySelectorAll("button"))
            button.disabled = false;
        if (synchronous) el("status").textContent = "Synchronous";
    }
}

for (const [id, bounds] of Object.entries(presets)) {
    el(id).onclick = () =>
        demo.getParam("brush").setValue(intervalSelection(bounds));
}
delay.oninput = () => {
    el("ms").textContent = delay.value + " ms";
};
document.querySelector("form").onchange = (event) => {
    if (event.target !== delay) void show().catch(report);
};
await show().catch(report);
