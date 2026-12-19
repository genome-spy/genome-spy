/* global document, URLSearchParams, location */
import { workerFactory } from "./workerFactory.js";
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
const byQuantity = new URLSearchParams(location.search).has("fork");
if (byQuantity) {
    el("description").textContent =
        "Filter 200,000 orders by quantity. Choose Duplicate SKU to break the revenue lookup, then change the minimum. The order count should still update. Choose Regular to recover.";
    el("label").textContent = "Minimum quantity";
    Object.assign(minimum, { min: "1", max: "6", step: "1", value: "2" });
    el("amount").textContent = minimum.value;
    el("high").textContent = "4 items";
    el("empty").textContent = "6 items";
}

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
            placeTableWorker(binding, salesRegion(binding, byQuantity), {
                workerFactory,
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
    if (prices.value === "broken") prices.value = "regular";
    const spec = salesSpec(
        200000,
        minimum.valueAsNumber,
        prices.value === "sale",
        byQuantity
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
        if (ready) el("error").textContent = "";
        status.textContent =
            sales.failure || orders.failure
                ? "Failed"
                : ready
                  ? "Current"
                  : "Updating…";
        el("total").textContent = sales.completed
            ? "$" +
              sales
                  .getData()
                  .reduce((sum, row) => sum + Number(row.revenue), 0)
                  .toLocaleString("en-US")
            : "—";
        el("orders").textContent = orders.completed
            ? orders
                  .getData()
                  .reduce((sum, row) => sum + Number(row.count), 0)
                  .toLocaleString("en-US")
            : "—";
    }
    root.registerDisposer(sales.observeOutcome(refresh));
    root.registerDisposer(orders.observeOutcome(refresh));
    refresh();
}

function filter() {
    el("amount").textContent = byQuantity ? minimum.value : "$" + minimum.value;
    try {
        demo.getParam("minimum").setValue(minimum.valueAsNumber);
    } catch (error) {
        report(error);
    }
}
for (const [id, value] of Object.entries({
    all: Number(minimum.min),
    high: byQuantity ? 4 : 100,
    empty: Number(minimum.max),
})) {
    el(id).onclick = () => {
        minimum.valueAsNumber = value;
        filter();
    };
}
minimum.oninput = filter;
prices.onchange = () => {
    const rows = priceList(prices.value === "sale");
    if (prices.value === "broken") rows.push(rows[0]);
    try {
        createTopLevelDatasetApi(demo).set("prices", rows);
    } catch (error) {
        report(error);
    }
};
mode.onchange = () => {
    void show().catch(report);
};
await show().catch(report);
