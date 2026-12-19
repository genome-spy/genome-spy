/* global document */
import { GenomeSpy, icon, favIcon } from "../src/index.js";
import { createTopLevelDatasetApi } from "../src/view/viewMutationApi.js";
import { salesSpec, priceList, salesRegion } from "./sales.js";
import { placeTableWorker } from "./spanWorker.js";

/** @param {string} id */
const el = (id) => document.getElementById(id);
el("icon").setAttribute("src", icon);
document.querySelector('link[rel="icon"]').setAttribute("href", favIcon);
const mode = /** @type {HTMLSelectElement} */ (el("mode"));
const prices = /** @type {HTMLSelectElement} */ (el("prices"));
const delay = /** @type {HTMLInputElement} */ (el("delay"));
const minimum = /** @type {HTMLInputElement} */ (el("minimum"));
const status = el("status");

/** @param {unknown} reason */
function report(reason) {
    el("error").textContent = String(reason);
    status.textContent = "Failed";
    return true;
}

class SalesDemo extends GenomeSpy {
    /** @param {import("../src/genomeSpy.js").BroadcastEventType} type @param {unknown} payload */
    broadcast(type, payload) {
        if (type === "dataFlowBuilt" && mode.value === "worker") {
            const binding = this.viewRoot.context.columnarBinding;
            placeTableWorker(binding, salesRegion(binding), {
                report,
                delay: () => (delay.checked ? 500 : 0),
                onWork(_, orders, lists) {
                    el("primary").textContent = String(orders);
                    el("side").textContent = String(lists);
                },
            });
        }
        super.broadcast(type, payload);
    }
}

/** @type {SalesDemo} */
let demo;
async function show() {
    const sync = mode.value === "sync";
    const controls = document.querySelectorAll("button,select,input");
    for (const control of controls) control.toggleAttribute("disabled", true);
    demo?.destroy();
    el("plot").replaceChildren();
    el("error").textContent = "";
    for (const id of ["total", "orders", "primary", "side"])
        el(id).textContent = "—";
    status.textContent = "Loading";
    const spec = salesSpec(
        200000,
        minimum.valueAsNumber,
        prices.value === "sale"
    );
    demo = new SalesDemo(el("plot"), spec, { onError: report });
    const launched = await demo.launch();
    for (const control of controls) control.removeAttribute("disabled");
    delay.disabled = sync;
    if (!launched) return;
    const root = demo.viewRoot;
    const [sales, orders] = ["sales", "ordersByDay"].map((name) =>
        root.context.columnarBinding.readout(
            root.getDescendants().find((v) => v.name === name)
        )
    );
    function refresh() {
        const ready = sales.isPublicationReady() && orders.isPublicationReady();
        status.toggleAttribute("data-busy", !ready);
        if (sales.failure || orders.failure) {
            el("total").textContent = el("orders").textContent = "—";
            return;
        }
        if (ready) el("error").textContent = "";
        status.textContent = ready ? "Current" : "Updating…";
        if (!sales.completed || !orders.completed) return;
        const revenue = sales
            .getData()
            .reduce((sum, row) => sum + Number(row.revenue), 0);
        const count = orders
            .getData()
            .reduce((sum, row) => sum + Number(row.count), 0);
        el("total").textContent = "$" + revenue.toLocaleString("en-US");
        el("orders").textContent = count.toLocaleString("en-US");
    }
    root.registerDisposer(sales.observeOutcome(refresh));
    refresh();
}

function filter() {
    el("amount").textContent = "$" + minimum.value;
    demo.getParam("minimum").setValue(minimum.valueAsNumber);
}
for (const [id, value] of Object.entries({ all: 0, high: 100, empty: 225 })) {
    el(id).onclick = () => {
        minimum.valueAsNumber = value;
        filter();
    };
}
minimum.oninput = filter;
prices.onchange = () =>
    createTopLevelDatasetApi(demo).set(
        "prices",
        priceList(prices.value === "sale")
    );
mode.onchange = () => {
    void show().catch(report);
};
await show().catch(report);
