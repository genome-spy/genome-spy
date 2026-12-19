import { expect, onTestFinished, test, vi } from "vitest";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../src/genomeSpy/headlessBootstrap.js";
import { intervalSelection } from "../src/selection/index.js";
import {
    createViewMutationApi,
    createTopLevelDatasetApi,
} from "../src/view/viewMutationApi.js";
import { createTableProcessor } from "../src/data/worker/tableRunner.js";
import { endpoint, placeTableWorker } from "./spanWorker.js";
import { salesSpec, priceList } from "./sales.js";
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
    const report = vi.fn();
    const context = createHeadlessViewContext({
        dataflowWorkerFactory: workerFactory,
        reportError: report,
    });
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
    const { view, reply } = await setup({
        execution: "worker",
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
    });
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
    const { view, sent, reply, report, terminate, binding } = await setup({
        ...spec(),
        execution: "worker",
    });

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
    const { view, sent, reply } = await setup({
        execution: "worker",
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
    });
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
        const { lookup } = branches(binding);
        return { first: lookup, last: lookup };
    }
    // One complete cycle of six products in five quantities, all on Monday.
    const { view, binding, report, reply } = await setup(
        {
            ...salesSpec(30, 1, false, true),
            execution: placement === "fork" ? "worker" : "main",
        },
        placement === "lookup" ? place : undefined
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

/** @param {import("../src/data/dataReadout.js").DataReadout} readout */
function firstRow(readout) {
    return Array.from(readout.getData())[0];
}

test("nested execution retains the last count and waits for current input", async () => {
    const { view, sent, reply, terminate } = await setup({
        data: { values: [{ x: 1 }, { x: 2 }, { x: 3 }] },
        params: [{ name: "limit", value: 1 }],
        execution: "worker",
        transform: [{ type: "filter", expr: "datum.x <= limit" }],
        layer: [
            {
                name: "local",
                execution: "main",
                transform: [{ type: "aggregate" }],
                mark: "point",
            },
            {
                name: "nested",
                execution: "worker",
                transform: [{ type: "aggregate" }],
                mark: "point",
            },
            {
                name: "independent",
                data: { values: [{}, {}] },
                transform: [{ type: "aggregate" }],
                mark: "point",
            },
        ],
    });
    /** @param {string} name */
    const readout = (name) =>
        view
            .getDescendants()
            .find((v) => v.name === name)
            .getDataReadout();
    expect(firstRow(readout("independent")).count).toBe(2);
    expect(sent).toHaveLength(1);
    reply();
    expect(firstRow(readout("local")).count).toBe(1);
    expect(sent[1].recipe.steps[0].operation.type).toBe("aggregate");
    reply();
    const nested = readout("nested");
    for (const limit of [2, 3]) {
        view.paramRuntime.setValue("limit", limit);
        view.paramRuntime.flushNow();
        expect(firstRow(nested).count).toBe(1);
        expect(nested.isPublicationReady()).toBe(false);
    }
    // Only the local projection sees the intermediate result. The second
    // worker must not surface an error or transfer a table for a stale brush.
    reply();
    expect(firstRow(readout("local")).count).toBe(2);
    expect(firstRow(nested).count).toBe(1);
    expect(nested.isPublicationReady()).toBe(false);
    reply();
    reply();
    expect(sent).toHaveLength(5);
    expect(firstRow(nested).count).toBe(3);
    expect(nested.isPublicationReady()).toBe(true);
    view.disposeSubtree();
    expect(terminate).toHaveBeenCalledTimes(2);
});

test("a named publication inherits its producer and can return to main", async () => {
    const { view, reply, sent } = await setup({
        data: { values: [{ x: 1 }, { x: 2 }] },
        execution: "worker",
        transform: [
            { type: "filter", expr: "datum.x > 1" },
            { type: "publish", dataset: "selected" },
        ],
        layer: [
            {
                data: { name: "selected" },
                transform: [{ type: "aggregate" }],
                name: "summary",
                mark: "point",
            },
            { execution: "main", mark: "point" },
        ],
    });
    reply();
    expect(sent).toHaveLength(1);
    expect(sent[0].recipe.steps.map((step) => step.operation.type)).toEqual([
        "filter",
        "publish",
        "aggregate",
    ]);
    const summary = view.getDescendants().find((v) => v.name === "summary");
    expect(firstRow(summary.getDataReadout()).count).toBe(1);
});

test("a live view can install and remove a worker but cannot extend its fixed recipe", async () => {
    const { view, sent, reply, terminate } = await setup({
        data: { values: [{ x: 1 }, { x: 2 }] },
        layer: [{ mark: "point" }],
    });
    const api = createViewMutationApi({ viewRoot: view });
    const inserted = api.insert(api.root(), {
        name: "worker",
        execution: "worker",
        transform: [{ type: "aggregate" }],
        layer: [{ mark: "point" }],
    });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    reply();
    const worker = await inserted;
    await expect(
        api.insert(worker, {
            name: "child",
            transform: [{ type: "formula", expr: "datum.count", as: "n" }],
            mark: "point",
        })
    ).rejects.toThrow(/extend an installed worker/);
    const child = await api.insert(worker, {
        name: "child",
        execution: "main",
        transform: [{ type: "formula", expr: "datum.count", as: "n" }],
        mark: "point",
    });
    const local = view.getDescendants().find((v) => v.name === "child");
    expect(firstRow(local.getDataReadout()).n).toBe(2);
    await api.remove(child);
    await api.remove(worker);
    expect(terminate).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(1);
});

test("invalid worker requests fail before dispatch", async () => {
    const data = { values: [{ x: 1 }] };
    await expect(
        createHeadlessEngine({
            data,
            execution: "worker",
            transform: [{ type: "aggregate" }],
            mark: "point",
        })
    ).rejects.toThrow(/dataflowWorkerFactory/);
    const dataflowWorkerFactory = vi.fn();
    await expect(
        createHeadlessEngine(
            {
                data,
                execution: "worker",
                transform: [{ type: "identifier" }],
                mark: "point",
            },
            { contextOptions: { dataflowWorkerFactory } }
        )
    ).rejects.toThrow(/Unsupported worker transform "identifier"/);
    expect(dataflowWorkerFactory).not.toHaveBeenCalled();
});

test("an unused publication can later supply an explicit local consumer", async () => {
    const { view, reply, sent } = await setup({
        data: { values: [{ x: 1 }, { x: 2 }] },
        execution: "worker",
        transform: [
            { type: "filter", expr: "datum.x > 1" },
            { type: "publish", dataset: "selected" },
            { type: "aggregate" },
        ],
        layer: [{ mark: "point" }],
    });
    reply();
    const api = createViewMutationApi({ viewRoot: view });
    const child = await api.insert(api.root(), {
        data: { name: "selected" },
        execution: "main",
        mark: "point",
    });
    expect(child.data.read({ scope: "all", limit: 1 }).rows).toMatchObject([
        { x: 2 },
    ]);
    expect(sent).toHaveLength(1);
});

test("showing a hidden transform cannot silently extend an installed worker on retry", async () => {
    const { view, reply } = await setup({
        data: { values: [{ x: 1 }] },
        execution: "worker",
        transform: [{ type: "filter", expr: "datum.x > 0" }],
        layer: [
            { mark: "point" },
            {
                name: "later",
                visible: false,
                transform: [{ type: "aggregate" }],
                mark: "point",
            },
        ],
    });
    reply();
    const api = createViewMutationApi({ viewRoot: view });
    const later = api.get({ scope: [], view: "later" });
    for (let attempt = 0; attempt < 2; attempt++) {
        await expect(later.visibility.setOverride(true)).rejects.toThrow(
            /extend an installed worker/
        );
        expect(later.visibility.override).toBeUndefined();
        expect(later.visibility.locallyVisible).toBe(false);
    }
});
