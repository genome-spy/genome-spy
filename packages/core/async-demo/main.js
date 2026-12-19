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

// Only the two partial-pipeline experiments still need private endpoints.
/** @param {import("../src/data/columnarViewBinding.js").default} binding */
function startPartialWorker(binding) {
    const view = binding.root.getDescendants().find((v) => v.name === "count");
    const aggregate = placement.value === "aggregate";
    const step = endpoint(binding, view, aggregate ? "aggregate" : "filter");
    placeTableWorker(
        binding,
        { first: step, last: step, selectedInput: aggregate },
        {
            owner: view,
            workerFactory: createCountWorker,
            report,
        }
    );
}

function createCountWorker() {
    let uploads = 0;
    let completed = 0;
    let intermediate = 0;
    let jobs = 0;
    return workerFactory(
        () => delay.valueAsNumber,
        ({ table, selections }) => {
            jobs++;
            if (table) el("sent").textContent = String(++uploads);
            const bytes =
                selections
                    ?.flat()
                    .reduce(
                        (size, indices) => size + (indices?.byteLength ?? 0),
                        0
                    ) ?? 0;
            el("out").textContent = bytes.toLocaleString() + " B";
            el("pending").textContent = "1";
            el("status").toggleAttribute("data-busy", true);
            el("status").textContent = "Counting…";
        },
        ({ ms, bytes, outcome }) => {
            el("time").textContent = ms.toFixed(2) + " ms";
            el("in").textContent = bytes.toLocaleString() + " B";
            completed++;
            el("completed").textContent = String(completed);
            if (completed < jobs) {
                el("intermediate").textContent = String(++intermediate);
            } else {
                el("pending").textContent = "0";
                el("status").toggleAttribute("data-busy", false);
                if (outcome.status !== "failed")
                    el("status").textContent = "Ready";
            }
        }
    );
}

class CountDemo extends GenomeSpy {
    /** @param {import("../src/genomeSpy.js").BroadcastEventType} type @param {unknown} payload */
    broadcast(type, payload) {
        if (type === "dataFlowBuilt") {
            startPartialWorker(this.viewRoot.context.columnarBinding);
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
    const count = spec.vconcat[0];
    count.name = "count";
    const partial =
        placement.value === "filter" || placement.value === "aggregate";
    if (!partial) count.execution = synchronous ? "main" : "worker";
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

    const Engine = partial ? CountDemo : GenomeSpy;
    demo = new Engine(el("plot"), spec, {
        onError: report,
        dataflowWorkerFactory: createCountWorker,
    });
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
