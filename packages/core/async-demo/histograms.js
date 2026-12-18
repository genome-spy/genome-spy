/* global document, fetch, structuredClone, queueMicrotask */
import { GenomeSpy, icon, favIcon, intervalSelection } from "../src/index.js";
import { createSpanWorker, findSpan } from "./spanWorker.js";
import { pairReplies } from "./publication.js";

/** @typedef {import("../src/data/columnar/graph.js").Completion} Completion */
/** @typedef {import("../src/types/selectionTypes.js").IntervalSelection} Brush */
/** @param {string} id */
const el = (id) => document.getElementById(id);
el("icon").setAttribute("src", icon);
document.querySelector('link[rel="icon"]').setAttribute("href", favIcon);
const policy = /** @type {HTMLSelectElement} */ (el("policy"));
const delay = /** @type {HTMLInputElement} */ (el("delay"));
const original = await fetch(
    "/examples/core/vertical-tracks/marginal-histograms.json"
).then((r) => r.json());

/** @param {unknown} reason */
function report(reason) {
    el("error").textContent = String(reason);
    el("status").textContent = "Failed";
    return true;
}

/** @param {import("../src/view/view.js").default} root */
function connect(root) {
    const binding = root.context.columnarBinding;
    const brush = root.paramRuntime.getParamRef("brush");
    const mode = policy.value;
    const layers = ["length", "depth"].map((id) => {
        const view = root
            .getDescendants()
            .find(
                (v) =>
                    v.name === "selected" &&
                    v
                        .getLayoutAncestors()
                        .some((p) => p.name === id + "-histogram")
            );
        if (!view || view.paramRuntime.getParamRef("brush") !== brush)
            throw new Error("Expected two histograms sharing one brush.");
        const { filter, aggregate } = findSpan(binding, view);
        return {
            id,
            filter,
            aggregate,
            readout: binding.readout(view),
            shown: /** @type {object | undefined} */ (undefined),
        };
    });
    let generation = 0;
    /** @type {WeakMap<object,number>} */
    const ids = new WeakMap();
    /** @param {object} value */
    function number(value) {
        if (!ids.has(value)) ids.set(value, ++generation);
        return "#" + ids.get(value);
    }

    function refresh() {
        const live = brush.get();
        el("live").textContent = number(live);
        for (const layer of layers) {
            if (mode === "main") layer.shown = live;
            const label = el(layer.id);
            label.textContent = layer.readout.completed
                ? number(layer.shown)
                : "—";
            label.toggleAttribute("data-behind", layer.shown !== live);
        }
        // A strict consumer may use the delayed results only with their own brush.
        const fresh = layers.every(
            (l) => l.readout.completed && l.shown === live
        );
        el("total").textContent = "—";
        if (fresh) {
            const [x, y] = layers.map((l) =>
                Array.from(l.readout.getData()).reduce(
                    (sum, d) => sum + Number(d.count),
                    0
                )
            );
            if (x !== y)
                throw new Error("The selected distributions disagree.");
            el("total").textContent = x + " penguins";
        }
        const status = el("status");
        status.toggleAttribute("data-busy", !fresh);
        status.textContent = el("error").textContent
            ? "Failed"
            : fresh
              ? "Current"
              : layers[0].shown === layers[1].shown
                ? "Updating…"
                : "Different brushes";
    }
    // Both readouts are installed before either observer runs. In synchronous
    // mode a brush subscription would run too early, before settlement.
    if (mode === "main") return layers[0].readout.observe(refresh);

    const unsubscribe = brush.subscribe(refresh);
    /** @type {Array<()=>void>} */
    const workers = [];
    function stopWorkers() {
        for (const stop of workers) stop();
        workers.length = 0;
    }
    refresh();

    const outputs = layers.map((l) => l.aggregate.handle);
    /** @param {ReadonlyMap<symbol,Completion>} batch */
    function publish(batch) {
        const previous = layers.map((layer) => layer.readout.dataRevision);
        try {
            if (
                mode === "together" &&
                batch.values().some((item) => "fatal" in item)
            )
                stopWorkers();
            binding.completeDeferred(batch);
            for (const [i, layer] of layers.entries()) {
                const item = batch.get(layer.aggregate.handle);
                if (
                    item &&
                    "request" in item &&
                    item.outcome.status === "ready" &&
                    layer.readout.completed &&
                    layer.readout.dataRevision !== previous[i]
                )
                    layer.shown = /** @type {Brush} */ (
                        item.request.parameter.value
                    );
            }
            if (!layers.some((layer) => layer.readout.failure))
                el("error").textContent = "";
            refresh();
        } catch (error) {
            report(error);
        }
    }
    const pair = pairReplies(outputs, publish);
    for (const { id, filter, aggregate } of layers) {
        const last = aggregate.handle;
        /** @param {Completion} reply */
        function finish(reply) {
            if (mode === "together") pair(last, reply);
            else publish(new Map([[last, reply]]));
        }
        const runner = createSpanWorker(
            { filter: filter.params, aggregate: aggregate.params },
            finish
        );
        workers.push(runner.dispose);
        binding.defer(
            { first: filter.handle, last },
            ({ start }) => {
                if (!start) return;
                try {
                    runner.run(start, id === "depth" ? delay.valueAsNumber : 0);
                } catch (fatal) {
                    queueMicrotask(() => finish({ fatal }));
                }
            },
            report
        );
    }
    return () => {
        unsubscribe();
        stopWorkers();
    };
}

class HistogramDemo extends GenomeSpy {
    /** @type {()=>void} */
    disconnect;
    /** @param {import("../src/genomeSpy.js").BroadcastEventType} type @param {unknown} payload */
    broadcast(type, payload) {
        if (type === "dataFlowBuilt") this.disconnect = connect(this.viewRoot);
        super.broadcast(type, payload);
    }
    destroy() {
        this.disconnect?.();
        super.destroy();
    }
}

/** @type {HistogramDemo} */
let demo;
/** @type {Brush["intervals"]} */
let savedBrush = original.spec.params[0].value;
async function show() {
    if (demo?.viewRoot)
        savedBrush = structuredClone(
            /** @type {Brush} */ (demo.getParam("brush").getValue()).intervals
        );
    demo?.destroy();
    el("plot").replaceChildren();
    el("error").textContent = "";
    el("status").textContent = "Loading";
    for (const id of ["live", "length", "depth", "total"])
        el(id).textContent = "—";
    delay.disabled = policy.value === "main";
    for (const button of document.querySelectorAll("button"))
        button.disabled = true;
    const spec = structuredClone(original);
    spec.baseUrl = "/examples/";
    spec.spec.params[0].value = savedBrush;
    demo = new HistogramDemo(el("plot"), spec, { onError: report });
    const current = demo;
    if ((await current.launch()) && current === demo) {
        for (const button of document.querySelectorAll("button"))
            button.disabled = false;
    }
}
/** @type {Record<string,Parameters<typeof intervalSelection>[0]>} */
const presets = {
    initial: original.spec.params[0].value,
    wide: { x: [34, 55], y: [14, 21] },
    none: { x: [33, 35], y: [14, 15] },
    clear: { x: null, y: null },
};
for (const [id, bounds] of Object.entries(presets))
    el(id).onclick = () =>
        demo.getParam("brush").setValue(intervalSelection(bounds));
delay.oninput = () => {
    el("ms").textContent = delay.value + " ms";
};
policy.onchange = () => {
    void show().catch(report);
};
await show().catch(report);
