/* global document, Worker, URL, fetch, structuredClone */
import { GenomeSpy, intervalSelection, icon, favIcon } from "../src/index.js";

/** @typedef {import("../src/data/columnar/graph.js").DeferredRequest} Request */
/** @param {string} id */
const el = (id) => document.getElementById(id);
el("icon").setAttribute("src", icon);
document.querySelector('link[rel="icon"]').setAttribute("href", favIcon);

const delay = /** @type {HTMLInputElement} */ (el("delay"));
const rows = /** @type {HTMLSelectElement} */ (el("rows"));
const mode = /** @type {HTMLInputElement} */ (
    document.querySelector('[value="worker"]')
);
/** @type {Record<string, Parameters<typeof intervalSelection>[0]>} */
const presets = {
    initial: { x: [2.5, 4], y: [-0.6, 0.6] },
    wide: { x: [0, 6], y: [-1, 1] },
    none: { x: [1, 2], y: [-1, -0.5] },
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
    const complete = binding.defer(
        filter.handle,
        aggregate.handle,
        onWorkChange,
        report
    );
    /** @type {Worker} */
    let worker;

    /** @type {Request | undefined} */
    let active;
    let sentRevision = -1;
    let sent = 0;
    let completed = 0;
    let intermediate = 0;

    /** @param {import("../src/data/columnar/graph.js").WorkChange} change */
    function onWorkChange({ start, pending }) {
        if (start) {
            active = start;
            const { input, parameter } = start;
            const sendTable = input.revision !== sentRevision;
            try {
                worker ??= createWorker();
                worker.postMessage({
                    filter: sent === 0 ? filter.params : undefined,
                    aggregate: sent === 0 ? aggregate.params : undefined,
                    table: sendTable ? input.table : undefined,
                    brush: parameter.value,
                    delay: delay.valueAsNumber,
                });
            } catch (error) {
                dispose();
                throw error;
            }
            sentRevision = input.revision;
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
            active = undefined;
            el("time").textContent = data.ms.toFixed(2) + " ms";
            try {
                // Settlement may dispatch the next computation before returning.
                if (data.outcome.status === "ready")
                    el("error").textContent = "";
                complete({ request, outcome: data.outcome });
                if (data.outcome.status === "ready") {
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
        if (type === "dataFlowBuilt" && mode.checked) {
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

async function show() {
    demo?.destroy();
    el("plot").replaceChildren();
    el("error").textContent = "";
    el("status").textContent = "Loading";
    el("status").removeAttribute("data-busy");
    for (const id of ["pending", "completed", "intermediate", "sent", "time"])
        el(id).textContent = mode.checked && id !== "time" ? "0" : "—";
    delay.disabled = !mode.checked;
    for (const button of document.querySelectorAll("button"))
        button.disabled = true;

    const spec = structuredClone(original);
    spec.baseUrl = "/examples/";
    spec.padding = 10;
    spec.vconcat[0].name = "count";
    const points = spec.vconcat[1];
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
        if (!mode.checked) el("status").textContent = "Synchronous";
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
