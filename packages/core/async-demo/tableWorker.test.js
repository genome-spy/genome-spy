import { expect, onTestFinished, test, vi } from "vitest";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../src/genomeSpy/headlessBootstrap.js";
import { intervalSelection } from "../src/selection/index.js";
import { createTopLevelDatasetApi } from "../src/view/viewMutationApi.js";
import { createTableProcessor } from "../src/data/worker/tableRunner.js";
import { endpoint, placeTableWorker } from "./spanWorker.js";
import { salesSpec, priceList, salesRegion } from "./sales.js";
import { histogramRegion, shareSelection } from "./retainedHistograms.js";
import original from "../../../examples/core/vertical-tracks/marginal-histograms.json" with { type: "json" };

/**
 * Hold replies after the real worker computation. Clone in both directions
 * so retaining or replacing a table cannot rely on shared host references.
 * @param {import("../src/spec/root.js").RootSpec} spec
 * @param {(binding:import("./region.js").Binding)=>import("./region.js").Span} [region]
 */
async function setup(spec, region) {
    /** @type {import("../src/data/worker/tableRunner.js").TableInput[]} */
    const sent = [];
    /** @type {(() => void)[]} */
    const replies = [];
    const terminate = vi.fn();
    class TestWorker {
        compute = createTableProcessor();
        terminate = terminate;

        /** @type {(event:{data:unknown})=>void} */
        onmessage;

        /** @param {import("../src/data/worker/tableRunner.js").TableInput} message @param {ArrayBuffer[]} transfer */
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
    const workerFactory = () =>
        /** @type {Worker} */ (/** @type {unknown} */ (new TestWorker()));
    const context = createHeadlessViewContext();
    const report = vi.fn();
    const { view } = await createHeadlessEngine(spec, {
        context,
        onDataFlowBuilt() {
            const binding = context.columnarBinding;
            if (region)
                placeTableWorker(binding, region(binding), {
                    workerFactory,
                    report,
                });
        },
    });
    onTestFinished(() => view.disposeSubtree());
    function reply() {
        expect(replies).toHaveLength(1);
        replies.shift()();
    }
    return {
        view,
        sent,
        report,
        reply,
        terminate,
        binding: context.columnarBinding,
    };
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

test("a retained filter with empty false stops selecting rows when the brush clears", async () => {
    const { view, reply } = await setup(
        {
            data: { values: [{ x: 1 }, { x: 6 }] },
            params: [
                {
                    name: "brush",
                    select: { type: "interval", encodings: ["x"] },
                },
            ],
            transform: [
                {
                    type: "filter",
                    param: "brush",
                    fields: { x: "x" },
                    empty: false,
                },
            ],
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 10] },
                },
            },
        },
        (binding) => {
            const filter = endpoint(binding, binding.root, "filter");
            return { first: filter, last: filter };
        }
    );
    const readout = view.getDataReadout();
    reply();
    expect(readout.getItemCount()).toBe(0);
    view.paramRuntime.setValue("brush", intervalSelection({ x: [4, 8] }));
    view.paramRuntime.flushNow();
    reply();
    expect(readout.getItemCount()).toBe(1);
    view.paramRuntime.setValue("brush", intervalSelection({ x: null }));
    view.paramRuntime.flushNow();
    reply();
    expect(readout.getItemCount()).toBe(0);
});

test("a price replacement invalidates both summaries without resending orders", async () => {
    const spec = () => salesSpec(960, 50, false);
    const sync = await createHeadlessEngine(spec());
    onTestFinished(() => sync.view.disposeSubtree());
    const { view, sent, reply, report, terminate, binding } = await setup(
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
    const origin = endpoint(binding, view, "lookup");
    for (const child of view
        .getDescendants()
        .filter((v) => v.name === "sales" || v.name === "ordersByDay"))
        expect(binding.readout(child).failure.origin).toBe(origin);
    expect(report).toHaveBeenCalledExactlyOnceWith(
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

/** @param {string} placement */
async function setupFork(placement) {
    /** @param {import("./region.js").Binding} binding */
    function branches(binding) {
        const [sales, orders] = ["sales", "ordersByDay"].map((name) =>
            binding.root.getDescendants().find((v) => v.name === name)
        );
        return { sales, orders, lookup: endpoint(binding, sales, "lookup") };
    }
    /** @param {import("./region.js").Binding} binding */
    function place(binding) {
        if (placement === "fork") return salesRegion(binding, true);
        const { lookup } = branches(binding);
        return { first: lookup, last: lookup };
    }
    // One complete cycle of six products in five quantities, all on Monday.
    const { view, binding, report, reply } = await setup(
        salesSpec(30, 1, false, true),
        placement === "sync" ? undefined : place
    );
    const { sales, orders, lookup } = branches(binding);
    const count = binding.readout(orders);
    const revenue = binding.readout(sales);
    const datasets = createTopLevelDatasetApi({ viewRoot: view });
    const prices = priceList(false);
    const breakPrices = () => datasets.set("prices", [...prices, prices[0]]);
    if (placement !== "sync") reply();
    return {
        view,
        breakPrices,
        count,
        revenue,
        datasets,
        lookup,
        report,
        reply,
    };
}

test.each(["sync", "lookup", "fork"])(
    "%s preserves an independent count when prices fail and recover",
    async (placement) => {
        const { breakPrices, count, revenue, datasets, lookup, report, reply } =
            await setupFork(placement);
        const total = () =>
            revenue
                .getData()
                .reduce((sum, row) => sum + Number(row.revenue), 0);
        expect(total()).toBe(1935);
        if (placement === "sync") {
            expect(breakPrices).toThrow(/Duplicate lookup key/);
        } else {
            breakPrices();
            reply();
            expect(report).toHaveBeenCalledOnce();
        }
        expect(count.snapshot.readRow(0).count).toBe(30);
        expect(revenue.failure.origin).toBe(lookup);

        datasets.set("prices", priceList(true));
        if (placement !== "sync") reply();
        expect(total()).toBe(1410);
        expect(count.snapshot.readRow(0).count).toBe(30);
    }
);

test("a superseded mixed reply can advance the count, but replacing prices discards the entire reply", async () => {
    const { view, breakPrices, count, revenue, datasets, report, reply } =
        await setupFork("fork");
    const observed = vi.fn(() => revenue.completed);
    count.observe(observed);
    /** @param {number} minimum */
    function filter(minimum) {
        view.paramRuntime.setValue("minimum", minimum);
        view.paramRuntime.flushNow();
    }
    filter(2);
    breakPrices();
    reply(); // Discard the valid computation for the old prices.
    filter(4);
    reply(); // Minimum two succeeded for the count only.
    expect(observed).toHaveReturnedWith(true);
    expect(count.snapshot.readRow(0).count).toBe(24);
    expect(count.provisional).toBe(true);
    datasets.set("prices", priceList(true));
    reply(); // Discard both outcomes for the broken price list.
    expect(observed).toHaveBeenCalledOnce();
    expect(count.snapshot.readRow(0).count).toBe(24);
    reply();
    expect(count.snapshot.readRow(0).count).toBe(12);
    expect(count.provisional).toBe(false);
    expect(report).not.toHaveBeenCalled();
});
