/* global document, fetch, structuredClone */
import { workerFactory } from "./workerFactory.js";
import { GenomeSpy, intervalSelection, icon, favIcon } from "../src/index.js";
import { endpoint, placeTableWorker } from "./spanWorker.js";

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
    const view = binding.root.getDescendants().find((v) => v.name === "count");
    const filter = endpoint(binding, view, "filter");
    const aggregate = endpoint(binding, view, "aggregate");
    const localFilter = placement.value === "aggregate";
    const localAggregate = placement.value === "filter";
    let completed = 0;
    let intermediate = 0;
    let pending = 0;
    placeTableWorker(
        binding,
        {
            first: localFilter ? aggregate : filter,
            last: localAggregate ? filter : aggregate,
            selectedInput: localFilter,
        },
        {
            owner: view,
            workerFactory,
            report,
            delay: () => delay.valueAsNumber,
            onWork(change, uploads) {
                el("sent").textContent = String(uploads);
                pending = change.pending;
                el("pending").textContent = String(pending);
                el("status").toggleAttribute("data-busy", pending > 0);
                el("status").textContent = pending ? "Counting…" : "Ready";
            },
            onResult(stats, ready) {
                el("time").textContent = stats.ms.toFixed(2) + " ms";
                el("out").textContent = stats.sentBytes.toLocaleString() + " B";
                el("in").textContent =
                    stats.receivedBytes.toLocaleString() + " B";
                if (ready) {
                    el("error").textContent = "";
                    el("completed").textContent = String(++completed);
                    if (pending)
                        el("intermediate").textContent = String(++intermediate);
                }
            },
        }
    );
}

class CountDemo extends GenomeSpy {
    /** @param {import("../src/genomeSpy.js").BroadcastEventType} type @param {unknown} payload */
    broadcast(type, payload) {
        if (type === "dataFlowBuilt" && placement.value !== "main") {
            startWorker(this.viewRoot.context.columnarBinding);
        }
        super.broadcast(type, payload);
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
