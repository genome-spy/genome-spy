/* global document, fetch, structuredClone, queueMicrotask */
import { GenomeSpy, icon, favIcon, intervalSelection } from "../src/index.js";
import { createSpanWorker, findSpan } from "./spanWorker.js";
import { createViewMutationApi } from "../src/view/viewMutationApi.js";
import { getViewRuntime } from "../src/view/viewRuntime.js";
import { shareSelection, histogramRegion } from "./retainedHistograms.js";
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

// Keep the expensive transforms on a mutable parent. A label added under it
// inherits the same published output as the bars.
const bars = original.templates.bars.layer;
const selected = {
    name: "selectionLayer",
    transform: bars[1].transform,
    layer: [{ name: "selected", mark: bars[1].mark }],
};
bars[1] = selected;
bars[0].mark.opacity = 0.65;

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
    const shared = mode === "shared";
    const inserted = shared
        ? { name: selected.name, layer: selected.layer }
        : selected;
    const api = createViewMutationApi({ viewRoot: root });
    const { getHandle } = getViewRuntime(api);
    const parent = getHandle(
        root
            .getDescendants()
            .find(
                (v) =>
                    v.name === "selectionLayer" &&
                    v
                        .getLayoutAncestors()
                        .some((p) => p.name === "depth-histogram")
            ).layoutParent
    );
    const depth = () =>
        parent.children().find((v) => v.name === "selectionLayer");
    /** @type {Map<symbol,{id:string, readout:import("../src/data/columnarReadout.js").default, shown?:object, stop?:()=>void}>} */
    const layers = new Map();
    /** @type {ReturnType<typeof pairReplies> | undefined} */
    let pair;
    let disposed = false;
    let editing = false;
    let instance = 0;
    let uploads = 0;
    let jobs = 0;
    /** @type {object | undefined} */
    let sharedBrush;

    /** @type {symbol | undefined} */
    let sharedOutput;
    function renderInstance() {
        el("instance").textContent = editing
            ? "Editing…"
            : shared
              ? `1 worker · Tables sent ${uploads} · Jobs ${jobs}`
              : depth()
                ? `Instance ${instance} · Tables sent ${uploads}`
                : "Removed";
    }
    let generation = 0;
    /** @type {WeakMap<object,number>} */
    const ids = new WeakMap();
    /** @param {object} value */
    function number(value) {
        if (!ids.has(value)) ids.set(value, ++generation);
        return "#" + ids.get(value);
    }

    function refresh() {
        if (disposed) return;
        const live = brush.get();
        const active = Array.from(layers.values());
        el("live").textContent = number(live);
        for (const layer of active) {
            if (mode === "main") layer.shown = live;
            const label = el(layer.id);
            label.textContent = layer.readout.completed
                ? number(layer.shown)
                : "—";
            label.toggleAttribute("data-behind", layer.shown !== live);
        }
        // A strict consumer may use the delayed results only with their own brush.
        const fresh =
            active.length > 0 &&
            active.every((l) => l.readout.completed && l.shown === live);
        el("total").textContent = "—";
        if (fresh) {
            const [x, y = x] = active.map((l) =>
                Array.from(l.readout.getData()).reduce(
                    (sum, d) => sum + Number(d.count),
                    0
                )
            );
            if (x !== y)
                throw new Error("The selected distributions disagree.");
            el("total").textContent = x + " penguins";
        }
        // A newly attached layer catches up on its own. Only coordinate
        // subsequent gestures after both layers display the same live brush.
        if (mode === "together" && !pair && active.length === 2 && fresh)
            pair = pairReplies(Array.from(layers.keys()), publish);
        const status = el("status");
        status.toggleAttribute("data-busy", !fresh);
        if (el("error").textContent) status.textContent = "Failed";
        else if (fresh) status.textContent = "Current";
        else if (mode === "together" && active.length === 2 && !pair)
            status.textContent = "Rejoining…";
        else if (active.length === 2 && active[0].shown !== active[1].shown)
            status.textContent = "Different brushes";
        else status.textContent = "Updating…";
    }

    /** @param {ReadonlyMap<symbol,Completion>} batch */
    function publish(batch) {
        if (disposed) return;
        const previous = new Map(
            layers
                .entries()
                .map(([output, layer]) => [output, layer.readout.dataRevision])
        );
        try {
            if (pair && batch.values().some((item) => "fatal" in item)) {
                for (const layer of layers.values()) layer.stop?.();
            }
            binding.completeDeferred(batch);
            for (const [output, layer] of layers) {
                const item = batch.get(sharedOutput ?? output);
                if (
                    item &&
                    "request" in item &&
                    item.outcome.status !== "failed" &&
                    layer.readout.completed &&
                    layer.readout.dataRevision !== previous.get(output)
                ) {
                    layer.shown = /** @type {Brush} */ (
                        item.request.parameters[0].value
                    );
                    if (shared) sharedBrush = layer.shown;
                }
            }
            if (!layers.values().some((l) => l.readout.failure))
                el("error").textContent = "";
            refresh();
        } catch (error) {
            report(error);
        }
    }

    /** @param {import("../src/view/view.js").default} view */
    function attach(view) {
        const id = view
            .getLayoutAncestors()
            .some((p) => p.name === "depth-histogram")
            ? "depth"
            : "length";
        if (view.paramRuntime.getParamRef("brush") !== brush)
            throw new Error("Expected a shared brush.");
        const span = shared ? undefined : findSpan(binding, view);
        const last = shared ? Symbol(id) : span.aggregate.handle;
        const readout = binding.readout(
            view.getDescendants().find((v) => v.name === "selected")
        );
        if (id === "depth") instance++;
        /** @param {Completion} reply */
        function finish(reply) {
            if (!layers.has(last)) return;
            if (pair) pair.finish(last, reply);
            else publish(new Map([[last, reply]]));
        }
        const runner =
            shared || mode === "main"
                ? undefined
                : createSpanWorker(
                      {
                          filter: span.filter.params,
                          aggregate: span.aggregate.params,
                      },
                      finish
                  );
        const stop =
            mode === "main" ? readout.observe(refresh) : runner?.dispose;
        layers.set(last, { id, readout, stop, shown: sharedBrush });
        view.registerDisposer(() => {
            stop?.();
            layers.delete(last);
            pair?.remove(last);
            pair = undefined;
            if (!root.isDisposed && !disposed) {
                el(id).textContent = "—";
                queueMicrotask(refresh);
            }
        });
        if (!runner) return;
        let sent = 0;
        binding.defer(
            { first: span.filter.handle, last },
            ({ start }) => {
                if (!start) return;
                try {
                    const count = runner.run(
                        start,
                        id === "depth" ? delay.valueAsNumber : 0
                    );
                    if (id === "depth" && count !== sent) {
                        uploads += count - sent;
                        sent = count;
                        renderInstance();
                    }
                } catch (fatal) {
                    queueMicrotask(() => finish({ fatal }));
                }
            },
            report
        );
    }

    if (shared) {
        const { first, last, span } = histogramRegion(binding);
        const runner = createSpanWorker(span, (reply) =>
            publish(new Map([[sharedOutput, reply]]))
        );
        sharedOutput = binding.defer(
            { first, last },
            ({ start }) => {
                if (!start) return;
                uploads = runner.run(start, delay.valueAsNumber);
                jobs++;
                renderInstance();
            },
            report
        ).output;
        root.registerDisposer(runner.dispose);
    }

    binding.onViewsBound = (bound) => {
        const added = bound.filter((view) => view.name === "selectionLayer");
        if (!added.length) return;
        for (const view of added) attach(view);
        // Initial siblings start together. A replacement joins in refresh().
        if (mode === "together" && added.length === 2)
            pair = pairReplies(Array.from(layers.keys()), publish);
        refresh();
    };
    const unsubscribe = mode !== "main" ? brush.subscribe(refresh) : undefined;

    function controls() {
        const layer = depth();
        const labels = layer?.children().find((v) => v.name === "labels");
        const front = parent.children()[0] !== layer;
        el("toggle").textContent = layer ? "Remove" : "Insert";
        el("labels").textContent = labels ? "Remove labels" : "Add labels";
        el("move").textContent = front ? "Send behind" : "Bring forward";
        for (const button of document.querySelectorAll(".edits button"))
            button.toggleAttribute(
                "disabled",
                editing || (!layer && button.id !== "toggle")
            );
        policy.disabled = editing;
        renderInstance();
    }

    /** @param {string} action */
    async function edit(action) {
        const layer = depth();
        editing = true;
        controls();
        try {
            switch (action) {
                case "toggle":
                    if (layer) await api.remove(layer);
                    else await api.insert(parent, inserted);
                    break;
                case "replace":
                    await api.transaction(async (views) => {
                        await views.remove(layer);
                        await views.insert(parent, inserted);
                    });
                    break;
                case "labels": {
                    const labels = layer
                        .children()
                        .find((v) => v.name === "labels");
                    if (labels) await api.remove(labels);
                    else
                        await api.insert(layer, {
                            name: "labels",
                            transform: [
                                {
                                    type: "formula",
                                    expr: "(datum.start + datum.end) / 2",
                                    as: "mid",
                                },
                            ],
                            mark: {
                                type: "text",
                                size: 11,
                                color: "#172f58",
                                angle: 90,
                                dx: -9,
                            },
                            encoding: {
                                x: { field: "mid", type: "quantitative" },
                                x2: null,
                                text: { field: "count" },
                            },
                        });
                    break;
                }
                case "move":
                    await api.move(layer, {
                        index: parent.children()[0] === layer ? 1 : 0,
                    });
                    break;
                default:
                    throw new Error("Unknown edit " + action);
            }
            if (!layers.values().some((l) => l.readout.failure))
                el("error").textContent = "";
        } catch (error) {
            report(error);
        } finally {
            editing = false;
            if (!disposed) {
                controls();
                refresh();
            }
        }
    }

    const controller = new globalThis.AbortController();
    for (const button of document.querySelectorAll(".edits button"))
        button.addEventListener("click", () => void edit(button.id), {
            signal: controller.signal,
        });
    return {
        controls,
        dispose() {
            disposed = true;
            unsubscribe?.();
            controller.abort();
            binding.onViewsBound = undefined;
        },
    };
}

class HistogramDemo extends GenomeSpy {
    /** @type {ReturnType<typeof connect>} */
    session;
    /** @param {import("../src/genomeSpy.js").BroadcastEventType} type @param {unknown} payload */
    broadcast(type, payload) {
        if (type === "dataFlowBuilt") this.session = connect(this.viewRoot);
        super.broadcast(type, payload);
    }
    destroy() {
        this.session?.dispose();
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
    if (policy.value === "shared") shareSelection(spec);
    el("delayLabel").textContent =
        policy.value === "shared" ? "Worker delay" : "Depth worker delay";
    spec.baseUrl = "/examples/";
    spec.spec.params[0].value = savedBrush;
    demo = new HistogramDemo(el("plot"), spec, { onError: report });
    const current = demo;
    if ((await current.launch()) && current === demo) {
        for (const button of document.querySelectorAll("button"))
            button.disabled = false;
        current.session.controls();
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
