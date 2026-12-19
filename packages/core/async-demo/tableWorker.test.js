import { expect, onTestFinished, test, vi } from "vitest";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../src/genomeSpy/headlessBootstrap.js";
import { intervalSelection } from "../src/selection/index.js";
import { createTopLevelDatasetApi } from "../src/view/viewMutationApi.js";
import { createTableProcessor } from "./tableRunner.js";
import { endpoint, placeTableWorker } from "./spanWorker.js";
import { salesSpec, priceList, salesRegion } from "./sales.js";
import { histogramRegion, shareSelection } from "./retainedHistograms.js";
import original from "../../../examples/core/vertical-tracks/marginal-histograms.json" with { type: "json" };

/**
 * Hold replies after the real worker computation. Clone in both directions
 * so retaining or replacing a table cannot rely on shared host references.
 * @param {import("../src/spec/root.js").RootSpec} spec
 * @param {(binding:import("./region.js").Binding)=>import("./region.js").Span} region
 */
async function setup(spec, region) {
    /** @type {import("./tableRunner.js").TableInput[]} */
    const sent = [];
    /** @type {(() => void)[]} */
    const replies = [];
    const terminate = vi.fn();
    vi.stubGlobal(
        "Worker",
        class {
            compute = createTableProcessor();
            terminate = terminate;

            /** @type {(event:{data:unknown})=>void} */
            onmessage;

            /** @param {import("./tableRunner.js").TableInput} message @param {ArrayBuffer[]} transfer */
            postMessage(message, transfer) {
                const job = globalThis.structuredClone(message, { transfer });
                sent.push(job);
                const result = this.compute(job);
                const data = globalThis.structuredClone(result, {
                    transfer: result.transfer,
                });
                replies.push(() => this.onmessage({ data }));
            }
        }
    );
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    const context = createHeadlessViewContext();
    const report = vi.fn();
    const { view } = await createHeadlessEngine(spec, {
        context,
        onDataFlowBuilt() {
            const binding = context.columnarBinding;
            placeTableWorker(binding, region(binding), { report });
        },
    });
    onTestFinished(() => view.disposeSubtree());
    function reply() {
        expect(replies).toHaveLength(1);
        replies.shift()();
    }
    return { view, sent, report, reply, terminate };
}

/** @param {import("../src/view/view.js").default} root */
function distributions(root) {
    return root
        .getDescendants()
        .filter((v) => v.name === "selected")
        .map((view) =>
            Array.from(
                view.getDataReadout().getData(),
                ({ start, end, count }) => [start, end, count]
            )
        );
}

test("a retained worker graph returns both original histograms from one input across brush changes", async () => {
    // Include a selection ending exactly on a bin edge below the full maximum.
    const values = [
        [34, 14],
        [38, 16],
        [39, 17.1],
        [39.5, 18.3],
        [40, 18],
        [51, 17.4],
        [56, 22],
    ].map(([length, depth]) => ({
        "Beak Length (mm)": length,
        "Beak Depth (mm)": depth,
    }));
    const spec = /** @type {import("../src/spec/root.js").RootSpec} */ (
        /** @type {unknown} */ ({ ...original, data: { values } })
    );
    const sync = await createHeadlessEngine(spec);
    onTestFinished(() => sync.view.disposeSubtree());

    const placed = globalThis.structuredClone(spec);
    shareSelection(placed);
    const { view, reply, sent } = await setup(placed, histogramRegion);
    for (const x of [undefined, [36, 40.5], [1, 2], null]) {
        if (x !== undefined)
            for (const root of [sync.view, view]) {
                root.paramRuntime.setValue(
                    "brush",
                    intervalSelection({
                        x: /** @type {[number,number]} */ (x),
                        y: null,
                    })
                );
                root.paramRuntime.flushNow();
            }
        reply();
        const actual = distributions(view);
        expect(actual).toHaveLength(2);
        expect(actual).toEqual(distributions(sync.view));
    }
    expect(sent.filter((job) => job.table)).toHaveLength(1);
});

test("a price replacement invalidates both summaries without resending orders", async () => {
    const spec = () => salesSpec(960, 50, false);
    const sync = await createHeadlessEngine(spec());
    onTestFinished(() => sync.view.disposeSubtree());
    const { view, sent, reply, report, terminate } = await setup(
        spec(),
        salesRegion
    );

    /** @param {typeof view} root */
    function summaries(root) {
        const [sales, orders] = ["sales", "ordersByDay"].map((name) =>
            root
                .getDescendants()
                .find((v) => v.name === name)
                .getDataReadout()
        );
        return [
            Array.from(sales.getData(), (row) => [row.department, row.revenue]),
            Array.from(orders.getData(), (row) => [row.day, row.count]),
        ];
    }
    reply();
    const before = summaries(view);
    expect(before).toEqual(summaries(sync.view));
    expect(sent[0].table).toBeDefined();
    expect(sent[0].sides[0]).toBeDefined();

    const observed = vi.fn(() => summaries(view));
    view.getDescendants()
        .find((v) => v.name === "sales")
        .getDataReadout()
        .observe(observed);
    for (const root of [view, sync.view]) {
        root.paramRuntime.setValue("minimum", 100);
        root.paramRuntime.flushNow();
        createTopLevelDatasetApi({ viewRoot: root }).set(
            "prices",
            priceList(true)
        );
    }
    expect(sent[1].table).toBeUndefined();
    expect(sent[1].sides[0]).toBeUndefined();
    reply();
    expect(observed).not.toHaveBeenCalled();
    expect(summaries(view)).toEqual(before);
    expect(sent[2].table).toBeUndefined();
    expect(sent[2].sides[0]).toBeDefined();
    reply();
    expect(observed).toHaveReturnedWith(summaries(sync.view));

    // A bad table fails the computation, then a valid one reuses the same graph.
    const datasets = createTopLevelDatasetApi({ viewRoot: view });
    const prices = priceList(false);
    datasets.set("prices", [...prices, prices[0]]);
    reply();
    expect(report).toHaveBeenCalledWith(
        expect.objectContaining({
            message: expect.stringMatching(/Duplicate lookup key/),
        })
    );
    datasets.set("prices", priceList(true));
    reply();
    expect(summaries(view)).toEqual(summaries(sync.view));
    expect(sent.filter((job) => job.recipe)).toHaveLength(1);
    view.disposeSubtree();
    expect(terminate).toHaveBeenCalledOnce();
});

test("inline lookup rows cross only as captured tables, including two distinct side slots", async () => {
    const { view, sent, reply } = await setup(
        {
            data: { values: [{ sku: 1 }] },
            transform: [
                { type: "formula", expr: "datum.sku", as: "id" },
                {
                    type: "lookup",
                    from: { values: [{ id: 1, cost: 10 }] },
                    key: "id",
                    values: ["cost"],
                },
                {
                    type: "lookup",
                    from: { values: [{ id: 1, tax: 3 }] },
                    key: "id",
                    values: ["tax"],
                },
                { type: "filter", expr: "datum.cost + datum.tax == 13" },
            ],
            mark: "point",
        },
        (binding) => ({
            first: endpoint(binding, binding.root, "formula"),
            last: [endpoint(binding, binding.root, "filter")],
        })
    );
    reply();
    expect(Array.from(view.getDataReadout().getData())[0]).toMatchObject({
        cost: 10,
        tax: 3,
    });
    for (const { operation } of sent[0].recipe.steps)
        if (operation.type === "lookup")
            expect(operation).not.toHaveProperty("from");
});
