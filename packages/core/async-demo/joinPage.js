/* global document, structuredClone, setTimeout */
import { GenomeSpy, icon, favIcon, intervalSelection } from "../src/index.js";
import { createViewMutationApi } from "../src/view/viewMutationApi.js";
import { delayCount, joinSpec, label } from "./join.js";

/** @param {string} id */
const el = (id) => document.getElementById(id);
el("icon").setAttribute("src", icon);
document.querySelector('link[rel="icon"]').setAttribute("href", favIcon);
const mode = /** @type {HTMLSelectElement} */ (el("mode"));
const delay = /** @type {HTMLInputElement} */ (el("delay"));
const toggle = /** @type {HTMLButtonElement} */ (el("label"));

/** @param {unknown} reason */
function report(reason) {
    el("error").textContent = String(reason);
    el("status").textContent = "Failed";
    return true;
}

class JoinDemo extends GenomeSpy {
    /** @param {import("../src/genomeSpy.js").BroadcastEventType} type @param {unknown} payload */
    broadcast(type, payload) {
        if (type === "dataFlowBuilt" && mode.value === "async") {
            delayCount(
                this.viewRoot.context.columnarBinding,
                () =>
                    new Promise((resolve) =>
                        setTimeout(resolve, delay.valueAsNumber)
                    ),
                report
            );
        }
        super.broadcast(type, payload);
    }
}

/** @type {JoinDemo} */
let demo;
async function show() {
    mode.disabled = true;
    delay.disabled = mode.value === "sync";
    for (const button of document.querySelectorAll("button"))
        button.disabled = true;
    /** @type {import("../src/types/selectionTypes.js").IntervalSelection["intervals"]} */
    let saved;
    if (demo?.viewRoot) {
        const brush =
            /** @type {import("../src/types/selectionTypes.js").IntervalSelection} */ (
                demo.getParam("brush").getValue()
            );
        saved = structuredClone(brush.intervals);
        demo.destroy();
    }
    el("plot").replaceChildren();
    el("error").textContent = "";
    demo = new JoinDemo(el("plot"), joinSpec(saved), { onError: report });
    if (!(await demo.launch())) return;
    const root = demo.viewRoot;
    const api = createViewMutationApi({ viewRoot: root });
    const joined = root.context.columnarBinding.readout(
        root.getDescendants().find((v) => v.name === "comparison")
    );
    function refresh() {
        const status = el("status");
        status.toggleAttribute("data-busy", !joined.completed);
        status.textContent = joined.failure
            ? "Failed"
            : joined.completed
              ? "Lookup current"
              : "Lookup waiting…";
    }
    root.registerDisposer(joined.observeOutcome(refresh));
    refresh();

    toggle.textContent = "Add label";
    toggle.onclick = async () => {
        toggle.disabled = mode.disabled = true;
        try {
            const extra = api
                .root()
                .children()
                .find((v) => v.name === label.name);
            if (extra) await api.remove(extra);
            else await api.insert(api.root(), structuredClone(label));
            toggle.textContent = extra ? "Add label" : "Remove label";
        } catch (error) {
            report(error);
        } finally {
            toggle.disabled = mode.disabled = false;
        }
    };
    mode.disabled = false;
    for (const button of document.querySelectorAll("button"))
        button.disabled = false;
}

/** @type {Record<string,[number,number] | null>} */
const presets = {
    left: [-0.5, 49.5],
    right: [149.5, 199.5],
    none: [0.2, 0.8],
    all: null,
};
for (const [id, x] of Object.entries(presets))
    el(id).onclick = () =>
        demo
            .getParam("brush")
            .setValue(intervalSelection({ x, y: x ? [-2, 2] : null }));
delay.oninput = () => {
    el("ms").textContent = delay.value + " ms";
};
mode.onchange = () => {
    void show().catch(report);
};
await show().catch(report);
