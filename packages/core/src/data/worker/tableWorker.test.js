import { expect, onTestFinished, test, vi } from "vitest";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../../genomeSpy/headlessBootstrap.js";
import { getEncoderAccessors } from "../../encoder/encoder.js";
import UrlSource from "../sources/urlSource.js";
import {
    awaitSubtreeLazyReady,
    isSubtreeReady,
} from "../../view/dataReadiness.js";
import { getPointSelection } from "../../view/embedTestUtils.js";
import { intervalSelection } from "../../selection/index.js";
import {
    createViewMutationApi,
    createTopLevelDatasetApi,
} from "../../view/viewMutationApi.js";
import * as fieldDomains from "../fieldDomain.js";
import { getRequiredScaleResolution } from "../../scales/scaleResolutionTestUtils.js";
import { createTableProcessor } from "./tableRunner.js";

/** Let eager views launch, then hold replies after the real computation.
 * Clone in both directions so the graph cannot rely on shared host references.
 * @param {import("../../spec/root.js").RootSpec} spec
 * @param {import("../../types/viewContext.js").default["publicFieldPolicy"]} [publicFieldPolicy]
 */
async function setup(spec, publicFieldPolicy) {
    /** @type {import("./tableRunner.js").TableInput[]} */
    const sent = [];
    /** @type {number[]} */
    const tableCounts = [];
    /** @type {(() => void)[]} */
    const replies = [];
    const terminate = vi.fn();
    let launching = true;
    class TestWorker {
        compute = createTableProcessor();
        terminate = terminate;

        /** @type {(event:{data:unknown})=>void} */
        onmessage;

        /** @param {import("./tableRunner.js").TableMessage} message @param {ArrayBuffer[]} transfer */
        postMessage(message, transfer) {
            const job = globalThis.structuredClone(message, { transfer });
            if (!("grants" in job)) sent.push(job);
            const result = this.compute(job);
            const data = globalThis.structuredClone(result, {
                transfer: result.transfer,
            });
            // The test controls publication, not intermediate reservations.
            if ("blockRequests" in data) {
                this.onmessage({ data });
                return;
            }
            tableCounts.push(
                Array.isArray(data.outcome)
                    ? data.outcome.filter((result) => "table" in result).length
                    : 0
            );
            const deliver = () => this.onmessage({ data });
            if (launching) setTimeout(deliver, 0);
            else replies.push(deliver);
        }
    }
    const workerFactory = () =>
        /** @type {Worker} */ (/** @type {unknown} */ (new TestWorker()));
    const report = vi.fn();
    const context = createHeadlessViewContext({
        publicFieldPolicy,
        dataflowWorkerFactory: workerFactory,
        reportError: report,
    });
    const { view } = await createHeadlessEngine(spec, { context });
    launching = false;
    onTestFinished(() => view.disposeSubtree());
    function reply() {
        expect(replies).toHaveLength(1);
        replies.shift()();
    }
    return {
        view,
        /** @param {string} name */
        readout: (name) =>
            view
                .getDescendants()
                .find((v) => v.name === name)
                .getDataReadout(),
        sent,
        tableCounts,
        report,
        reply,
        terminate,
        binding: context.columnarBinding,
    };
}

test.each(/** @type {const} */ (["encoded", undefined]))(
    "soft-clip exports preserve bases and pickable identities under %s",
    async (policy) => {
        // Distinct names expose the quadratic cost of repeating an entire
        // sequence for every base. The public example reuses one name.
        const sequence = "ACTG".repeat(256);
        const { readout } = await setup(
            {
                execution: "worker",
                data: {
                    values: [
                        {
                            _clippedSequence: sequence,
                            read: "A",
                            chrom: "chr1",
                        },
                    ],
                },
                transform: [
                    {
                        type: "flattenSequence",
                        field: "_clippedSequence",
                        as: ["_offset", "_clippedBase"],
                    },
                    { type: "publish", dataset: "clips" },
                ],
                layer: [
                    {
                        name: "cells",
                        mark: "point",
                        encoding: {
                            tooltip: { field: "_clippedBase" },
                            retain: { field: "_clippedSequence" },
                        },
                    },
                    {
                        name: "letters",
                        mark: { type: "text", tooltip: null },
                        encoding: {
                            text: { field: "_clippedBase", type: "nominal" },
                            x: {
                                type: "locus",
                                chrom: "chrom",
                                pos: "_offset",
                                axis: null,
                            },
                        },
                    },
                    { name: "all", mark: "point", encoding: { retain: "*" } },
                    {
                        name: "published",
                        data: { name: "clips" },
                        mark: { type: "point", tooltip: null },
                        encoding: { retain: { field: "read" } },
                    },
                ],
            },
            policy
        );
        const cells = readout("cells");
        const rows = Array.from(cells.getData());
        expect(rows.map((r) => r._clippedBase).join("")).toBe(sequence);
        const letters = Array.from(readout("letters").getData());
        expect(letters.map((r) => r._clippedBase).join("")).toBe(sequence);
        expect(letters[1]._offset).toBeUndefined();
        expect(letters[1]._clippedSequence).toBeUndefined();
        expect(rows[1]._clippedSequence).toBe(sequence);
        expect(rows[1].read).toBe(policy === "encoded" ? undefined : "A");
        expect(cells.findDatumByUniqueId(rows[1].__uniqueId)).toEqual(rows[1]);
        for (const name of ["all", "published"])
            expect(firstRow(readout(name))._clippedSequence).toBe(sequence);
    }
);

test("a hidden reader sees the original keyed selection after worker data replacement", async () => {
    const { view, reply, readout } = await setup(
        {
            params: [
                { name: "selected", select: { type: "point", toggle: false } },
            ],
            datasets: { rows: [{ id: 1, _score: 44 }] },
            vconcat: [
                {
                    name: "source",
                    execution: "worker",
                    data: { name: "rows" },
                    transform: [
                        { type: "formula", expr: "datum.id", as: "key" },
                    ],
                    mark: { type: "point", tooltip: null },
                    encoding: { key: { field: "key" } },
                },
                {
                    name: "later",
                    visible: false,
                    data: { values: [{}] },
                    transform: [
                        {
                            type: "formula",
                            expr: "selected.datum._score",
                            as: "score",
                        },
                    ],
                    mark: "point",
                    encoding: { retain: { field: "score" } },
                },
            ],
        },
        "encoded"
    );
    const api = createViewMutationApi({ viewRoot: view });
    const selection = getPointSelection(api.get({ scope: [], view: "source" }));
    selection.setValue([[1]]);
    api.root().datasets.set("rows", [{ id: 2, _score: 99 }]);
    reply();
    expect(firstRow(readout("source")).key).toBe(2);
    const later = api.get({ scope: [], view: "later" });
    await later.visibility.setOverride(true);
    expect(later.data.read({ scope: "all", limit: 1 }).rows).toEqual([
        { score: 44 },
    ]);
    expect(selection.getValue().data).toEqual([{ key: 1 }]);
});

test("generated legends use their own data without widening the plot", async () => {
    // A grid child gets a generated legend region during guide initialization.
    const values = [
        { score: 3, _unused: 7 },
        { score: 8, _unused: 5 },
    ];
    const { view, readout } = await setup(
        {
            data: { values },
            vconcat: [
                {
                    name: "plot",
                    execution: "worker",
                    mark: "point",
                    transform: [
                        {
                            type: "formula",
                            expr: "datum.score * 2",
                            as: "value",
                        },
                    ],
                    encoding: {
                        size: {
                            field: "value",
                            type: "quantitative",
                            scale: { zero: false },
                            legend: { title: "Size" },
                        },
                    },
                },
            ],
        },
        "encoded"
    );
    const rows = Array.from(readout("plot").getData());
    expect(rows.map((row) => row.value)).toEqual([6, 16]);
    expect(rows[0]).not.toHaveProperty("_unused");
    const plot = view.getDescendants().find((v) => v.name === "plot");
    const scale = getRequiredScaleResolution(plot, "size");
    expect(Array.from(scale.getDataDomain())).toEqual([6, 16]);
});

test("a container stays wide even when its only bound reader is a terminal unit", async () => {
    const { sent, view } = await setup(
        {
            execution: "worker",
            data: { values: [{ x: 1, _late: 7 }] },
            transform: [{ type: "formula", expr: "datum.x", as: "y" }],
            layer: [
                {
                    mark: { type: "point", tooltip: null },
                    encoding: { retain: { field: "x" } },
                },
                {
                    name: "later",
                    visible: false,
                    execution: "main",
                    mark: "point",
                    encoding: { retain: { field: "_late" } },
                },
            ],
        },
        "encoded"
    );
    expect(sent[0].recipe.requests[0].projection).toBeUndefined();
    const later = createViewMutationApi({ viewRoot: view }).get({
        scope: [],
        view: "later",
    });
    await later.visibility.setOverride(true);
    expect(later.data.read({ scope: "all", limit: 1 }).rows).toEqual([
        { _late: 7 },
    ]);
});

test("an authored unit can narrow a table but a lone filter sends only indices", async () => {
    for (const filter of [false, true]) {
        const { sent, tableCounts } = await setup(
            {
                execution: "worker",
                data: { values: [{ x: 1, _other: 7 }] },
                transform: filter
                    ? [{ type: "filter", expr: "datum.x > 0" }]
                    : [{ type: "formula", expr: "datum.x", as: "y" }],
                mark: { type: "point", tooltip: null },
                encoding: { retain: { field: "x" } },
            },
            "encoded"
        );
        expect(tableCounts).toEqual([filter ? 0 : 1]);
        expect(sent[0].recipe.requests[0].projection?.fields).toEqual(
            filter ? undefined : new Set(["x"])
        );
    }
});

test("shared scales request each distinct field once per changed output", async () => {
    // The test worker runs in this realm. Its scans and any repeated host
    // scans are both visible here, including during initial scale binding.
    const scan = vi.spyOn(fieldDomains, "scanFieldDomain");
    onTestFinished(() => scan.mockRestore());
    const { view, reply } = await setup({
        execution: "worker",
        data: { values: [2, 4, 8].map((lane) => ({ lane, end: lane + 1 })) },
        params: [{ name: "limit", value: 4 }],
        transform: [{ type: "project", fields: ["lane", "end"] }],
        encoding: {
            y: { field: "lane", type: "index" },
            y2: { field: "lane" },
            color: {
                field: "lane",
                type: "quantitative",
                scale: { domain: [0, 10] },
            },
        },
        layer: [
            {
                transform: [{ type: "filter", expr: "datum.lane <= limit" }],
                mark: "rect",
            },
            {
                encoding: { y2: { field: "end" } },
                transform: [{ type: "filter", expr: "datum.lane === 2" }],
                mark: "rect",
            },
            {
                execution: "main",
                transform: [{ type: "formula", expr: "1", as: "local" }],
                encoding: {
                    y: { field: "local", type: "index" },
                    y2: { field: "local" },
                },
                mark: "rect",
            },
        ],
    });
    const scale = getRequiredScaleResolution(view, "y");
    const scans = () =>
        scan.mock.calls
            .map(([, request]) => request.field)
            .filter((field) => field !== "local");
    expect(scale.getDomain()).toEqual([1, 5]);
    expect(scans().sort()).toEqual(["end", "lane", "lane"]);

    view.paramRuntime.setValue("limit", 8);
    view.paramRuntime.flushNow();
    expect(Array.from(scale.getDataDomain())).toEqual([1, 4]);
    reply();
    expect(Array.from(scale.getDataDomain())).toEqual([1, 8]);
    expect(scans()).toHaveLength(4);

    // Empty is an accepted contribution, not a miss or the previous extent.
    view.paramRuntime.setValue("limit", 0);
    view.paramRuntime.flushNow();
    reply();
    expect(Array.from(scale.getDataDomain())).toEqual([1, 3]);
    expect(scans()).toHaveLength(5);
});

test("a brush updates both histogram collectors before either observer runs", async () => {
    const { view, readout, reply, sent } = await setup({
        execution: "worker",
        data: {
            values: [
                { x: 1, y: 1 },
                { x: 2, y: 3 },
                { x: 4, y: 4 },
            ],
        },
        params: [
            { name: "brush", select: { type: "interval", encodings: ["x"] } },
        ],
        transform: [
            { type: "bin", field: "x", step: 2, as: ["x0", "x1"] },
            { type: "bin", field: "y", step: 2, as: ["y0", "y1"] },
            { type: "filter", param: "brush", fields: { x: "x" } },
        ],
        encoding: {
            x: { field: "x0", type: "quantitative", scale: { domain: [0, 5] } },
        },
        layer: [
            {
                name: "top",
                transform: [{ type: "aggregate", groupby: ["x0"] }],
                mark: "point",
            },
            {
                name: "left",
                transform: [{ type: "aggregate", groupby: ["y0"] }],
                mark: "point",
            },
        ],
    });
    const layers = [readout("top"), readout("left")];
    const totals = () =>
        layers.map((layer) =>
            Array.from(layer.getData()).reduce(
                (n, row) => n + Number(row.count),
                0
            )
        );
    expect(totals()).toEqual([3, 3]);
    const observe = vi.fn(totals);
    for (const layer of layers) layer.observe(observe);
    view.paramRuntime.setValue("brush", intervalSelection({ x: [0, 2.5] }));
    view.paramRuntime.flushNow();
    reply();
    expect(observe.mock.results.map((result) => result.value)).toEqual([
        [2, 2],
        [2, 2],
    ]);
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

test("unchanged brush and numeric branches settle without republishing their tables", async () => {
    const { view, readout, reply, tableCounts } = await setup({
        data: { values: [{ x: 1 }, { x: 2 }, { x: 3 }] },
        execution: "worker",
        params: [
            { name: "brush", select: { type: "interval", encodings: ["x"] } },
            { name: "limit", value: 1 },
        ],
        transform: [{ type: "filter", expr: "true" }],
        encoding: {
            x: { field: "x", type: "quantitative", scale: { domain: [0, 4] } },
        },
        layer: [
            {
                name: "selected",
                transform: [
                    { type: "filter", param: "brush", fields: { x: "x" } },
                ],
                mark: "point",
            },
            {
                name: "limited",
                transform: [{ type: "filter", expr: "datum.x <= limit" }],
                mark: "point",
            },
        ],
    });
    const selected = readout("selected");
    const limited = readout("limited");
    const initial = limited.dataRevision;
    view.paramRuntime.setValue("brush", intervalSelection({ x: [0, 1.5] }));
    view.paramRuntime.flushNow();
    // Queue another change before the brush reply has been accepted.
    view.paramRuntime.setValue("limit", 3);
    view.paramRuntime.flushNow();
    reply();
    expect(limited.dataRevision).toBe(initial);
    expect(selected.getItemCount()).toBe(1);
    const brushed = selected.dataRevision;
    const publish = vi.fn();
    selected.observe(publish);

    expect(selected.isPublicationReady()).toBe(false);
    const ready = awaitSubtreeLazyReady(view.context, view, undefined);
    reply();
    await ready;
    expect(selected.isPublicationReady()).toBe(true);
    expect(selected.dataRevision).toBe(brushed);
    expect(publish).not.toHaveBeenCalled();
    expect(limited.getItemCount()).toBe(3);
    expect(tableCounts).toEqual([0, 0, 0]);
});

/** @param {boolean} sale */
function priceList(sale) {
    return (sale ? [6, 12, 19, 10, 15, 32] : [8, 17, 26, 12, 22, 44]).map(
        (price, sku) => ({ sku, price })
    );
}

/** @param {"sync" | "lookup" | "fork" | "shared"} placement
 * @returns {import("../../spec/root.js").RootSpec}
 */
function salesSpec(placement) {
    const shared = placement === "shared";
    /** @type {import("../../spec/transform.js").TransformParams[]} */
    const pricing = [
        {
            type: "lookup",
            from: { name: "prices" },
            key: "sku",
            values: ["price"],
        },
        { type: "formula", expr: "datum.quantity * datum.price", as: "amount" },
    ];
    // Six products, each ordered in quantities one through five.
    return {
        data: {
            values: Array.from({ length: 30 }, (_, i) => ({
                sku: i % 6,
                quantity: 1 + Math.floor(i / 6),
            })),
        },
        datasets: { prices: priceList(false) },
        params: [{ name: "minimum", value: shared ? 50 : 1 }],
        execution: placement === "fork" ? "worker" : "main",
        transform: shared
            ? [...pricing, { type: "filter", expr: "datum.amount >= minimum" }]
            : [{ type: "filter", expr: "datum.quantity >= minimum" }],
        layer: [
            {
                name: "sales",
                execution: placement === "lookup" ? "worker" : undefined,
                transform: [
                    ...(shared ? [] : pricing),
                    {
                        type: "aggregate",
                        groupby: ["sku"],
                        fields: ["amount"],
                        ops: ["sum"],
                        as: ["revenue"],
                    },
                ],
                mark: "point",
            },
            {
                name: "orders",
                transform: [{ type: "aggregate" }],
                mark: "point",
            },
        ],
    };
}

/** @param {import("../columnarViewBinding.js").default} binding */
function lookupOrigin(binding) {
    return binding.debugNodes().find((node) => node.operator?.name === "lookup")
        .handle;
}

test("a price replacement invalidates both summaries without resending orders", async () => {
    const spec = () => salesSpec("shared");
    const sync = await createHeadlessEngine(spec());
    onTestFinished(() => sync.view.disposeSubtree());
    const { view, sent, reply, report, terminate, binding } = await setup({
        ...spec(),
        execution: "worker",
    });

    /** @param {typeof view} root */
    function summaries(root) {
        const [sales, orders] = ["sales", "orders"].map((name) =>
            root
                .getDescendants()
                .find((v) => v.name === name)
                .getDataReadout()
        );
        return [
            Array.from(sales.getData(), (row) => [row.sku, row.revenue]),
            Array.from(orders.getData(), (row) => row.count),
        ];
    }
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
    const origin = lookupOrigin(binding);
    for (const child of view
        .getDescendants()
        .filter((v) => v.name === "sales" || v.name === "orders"))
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
    const { view, sent } = await setup({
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
    expect(Array.from(view.getDataReadout().getData())[0]).toMatchObject({
        cost: 10,
        tax: 3,
    });
    for (const { operation } of sent[0].recipe.steps)
        if (operation.type === "lookup")
            expect(operation).not.toHaveProperty("from");
});

/** @param {"sync" | "lookup" | "fork"} placement */
async function setupFork(placement) {
    const { view, binding, report, reply } = await setup(salesSpec(placement));
    const lookup = lookupOrigin(binding);
    const [count, revenue] = ["orders", "sales"].map((name) =>
        binding.readout(view.getDescendants().find((v) => v.name === name))
    );
    const datasets = createTopLevelDatasetApi({ viewRoot: view });
    const prices = priceList(false);
    const breakPrices = () => datasets.set("prices", [...prices, prices[0]]);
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

test.each(/** @type {const} */ (["sync", "lookup", "fork"]))(
    "%s preserves an independent count when prices fail and recover",
    async (placement) => {
        const { breakPrices, count, revenue, datasets, lookup, report, reply } =
            await setupFork(placement);
        const initial = count.snapshot;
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
        expect(count.snapshot).toBe(initial);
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
    // The worker already computed 12 for the discarded reply. The host
    // still has 24, so the count must cross again even though only prices changed.
    expect(count.snapshot.readRow(0).count).toBe(12);
    expect(observed).toHaveBeenCalledTimes(2);
    expect(count.provisional).toBe(false);
    expect(report).not.toHaveBeenCalled();
});

/** @param {import("../dataReadout.js").DataReadout} readout */
function firstRow(readout) {
    return Array.from(readout.getData())[0];
}

test("nested execution retains the last count and waits for current input", async () => {
    const { view, sent, reply, terminate, readout } = await setup({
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
    expect(firstRow(readout("independent")).count).toBe(2);
    expect(firstRow(readout("local")).count).toBe(1);
    expect(sent[1].recipe.steps[0].operation.type).toBe("aggregate");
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
    const { view, sent } = await setup({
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
    expect(sent).toHaveLength(1);
    expect(
        sent[0].recipe.steps.some(
            ({ operation }) => operation.type === "aggregate"
        )
    ).toBe(true);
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
    // The local child activates the previously unneeded aggregate export.
    const pending = api.insert(worker, {
        name: "child",
        execution: "main",
        transform: [{ type: "formula", expr: "datum.count", as: "n" }],
        mark: "point",
    });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].table).toBeUndefined();
    reply();
    const child = await pending;
    const local = view.getDescendants().find((v) => v.name === "child");
    expect(firstRow(local.getDataReadout()).n).toBe(2);
    await api.remove(child);
    await api.remove(worker);
    expect(terminate).toHaveBeenCalledOnce();
    expect(sent).toHaveLength(2);
});

test("a late worker reader waits for widening on the current input", async () => {
    const { view, sent, reply, readout, tableCounts } = await setup(
        {
            execution: "worker",
            datasets: { reads: [{ seq: "AC" }] },
            data: { name: "reads" },
            transform: [
                {
                    type: "flattenSequence",
                    field: "seq",
                    as: ["offset", "base"],
                },
            ],
            layer: [
                {
                    name: "bases",
                    mark: "point",
                    encoding: { retain: { field: "base" } },
                },
            ],
        },
        "encoded"
    );
    const api = createViewMutationApi({ viewRoot: view });
    const bases = readout("bases");
    const first = firstRow(bases);
    expect(first.base).toBe("A");
    const pending = api.insert(api.root(), {
        name: "detail",
        execution: "main",
        mark: "point",
        encoding: { retain: { field: "seq" } },
    });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].table).toBeUndefined();
    // The widened expansion also invalidates the pickable sibling.
    expect(tableCounts).toEqual([1, 2]);
    api.root().datasets.set("reads", [{ seq: "GT" }]);
    reply(); // The full AC rows are already stale.
    expect(readout("detail").completed).toBe(false);
    reply();
    const detail = await pending;
    expect(detail.data.read({ scope: "all", limit: 2 }).rows).toEqual([
        { seq: "GT" },
        { seq: "GT" },
    ]);
    const current = firstRow(bases);
    expect(current.base).toBe("G");
    expect(bases.findDatumByUniqueId(current.__uniqueId)).toEqual(current);
});

test("detaching a generated leaf keeps its sibling and late local reads usable", async () => {
    const { view, readout, sent, reply, terminate } = await setup({
        execution: "worker",
        data: { values: [{ x: 1 }, { x: 2 }] },
        transform: [{ type: "project", fields: ["x"] }],
        layer: [
            { name: "first", mark: "point" },
            { name: "second", mark: "point" },
        ],
    });
    const api = createViewMutationApi({ viewRoot: view });
    const old = firstRow(readout("first")).__uniqueId;
    const second = firstRow(readout("second")).__uniqueId;
    await api.remove(api.get({ scope: [], view: "first" }));
    const pending = api.insert(api.root(), {
        name: "late",
        mark: "point",
        encoding: { y: { field: "x", type: "index" } },
    });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    reply();
    await pending;
    expect(getRequiredScaleResolution(view, "y").getDomain()).toEqual([1, 3]);
    const late = firstRow(readout("late")).__uniqueId;
    expect(new Set([old, second, late]).size).toBe(3);
    expect(readout("second").findDatumByUniqueId(second)).toMatchObject({
        x: 1,
    });
    expect(terminate).not.toHaveBeenCalled();
});

test("a point selection matches all worker-expanded pieces of the host record", async () => {
    const { view, readout } = await setup({
        data: {
            values: [
                { name: "A", start: 10, cigar: "2M1D3M" },
                { name: "B", start: 20, cigar: "4M" },
            ],
        },
        transform: [{ type: "identifier" }],
        params: [{ name: "selected", select: "point" }],
        layer: [
            {
                name: "reads",
                mark: "point",
                encoding: { key: { field: "name" } },
            },
            {
                execution: "worker",
                transform: [
                    { type: "flattenCigar", copyFields: ["__uniqueId"] },
                ],
                layer: [
                    {
                        name: "pieces",
                        execution: "main",
                        transform: [
                            { type: "filter", param: "selected", empty: false },
                        ],
                        mark: "point",
                    },
                    { name: "inheritedPieces", mark: "point" },
                    {
                        name: "individualPieces",
                        transform: [{ type: "project", fields: ["cigarOp"] }],
                        mark: "point",
                    },
                ],
            },
            {
                name: "independentReads",
                execution: "worker",
                transform: [{ type: "project", fields: ["name"] }],
                mark: "point",
            },
        ],
    });
    const api = createViewMutationApi({ viewRoot: view });
    const selection = getPointSelection(api.get({ scope: [], view: "reads" }));
    selection.setValue([["A"]]);
    await view.paramRuntime.whenPropagated();

    const pieces = Array.from(readout("pieces").getData());
    expect(pieces.map((row) => row.cigarOp)).toEqual(["M", "D", "M"]);
    const id = firstRow(readout("reads")).__uniqueId;
    expect(pieces.every((row) => row.__uniqueId === id)).toBe(true);
    expect(
        Array.from(
            readout("inheritedPieces").getData(),
            (row) => row.__uniqueId
        ).slice(0, 3)
    ).toEqual([id, id, id]);

    // Both worker branches dropped the shared ID and need fresh identities.
    const ids = ["reads", "individualPieces", "independentReads"].flatMap(
        (name) => Array.from(readout(name).getData(), (row) => row.__uniqueId)
    );
    expect(new Set(ids).size).toBe(2 + 4 + 2);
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
    // Generated identifiers can run in workers, authored ones cannot.
    for (const type of /** @type {const} */ (["identifier", "sample"])) {
        await expect(
            createHeadlessEngine(
                {
                    data,
                    execution: "worker",
                    transform: [{ type: "branch", transform: [{ type }] }],
                    mark: "point",
                },
                { contextOptions: { dataflowWorkerFactory } }
            )
        ).rejects.toThrow(`Unsupported worker transform "${type}"`);
    }
    expect(dataflowWorkerFactory).not.toHaveBeenCalled();
});

test("an unread branch stays in the worker when the input changes", async () => {
    const { view, readout, reply, tableCounts } = await setup({
        data: { values: [{ x: 1 }, { x: 2 }] },
        params: [{ name: "limit", value: 1 }],
        execution: "worker",
        transform: [
            { type: "filter", expr: "datum.x <= limit" },
            {
                type: "branch",
                transform: [
                    { type: "formula", expr: "datum.x * 2", as: "double" },
                ],
            },
            { type: "aggregate" },
        ],
        layer: [{ name: "count", mark: "point" }],
    });
    expect(firstRow(readout("count")).count).toBe(1);
    view.paramRuntime.setValue("limit", 2);
    view.paramRuntime.flushNow();
    reply();
    expect(firstRow(readout("count")).count).toBe(2);
    expect(tableCounts).toEqual([1, 1]);
});

test("only a late reader exports a named table, without reloading the worker", async () => {
    const { view, sent, tableCounts, reply } = await setup({
        data: { values: [{ x: 1 }, { x: 2 }] },
        execution: "worker",
        transform: [
            { type: "filter", expr: "datum.x > 1" },
            { type: "publish", dataset: "selected" },
            { type: "aggregate" },
        ],
        layer: [{ mark: "point" }],
    });
    // The single initial reply carries the count alone.
    expect(tableCounts).toEqual([1]);
    const api = createViewMutationApi({ viewRoot: view });
    const pending = api.insert(api.root(), {
        data: { name: "selected" },
        execution: "worker",
        transform: [{ type: "formula", expr: "datum.x * 2", as: "double" }],
        mark: "point",
    });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].recipe).toBeUndefined();
    expect(sent[1].table).toBeUndefined();
    reply(); // The producer now supplies the newly installed worker.
    reply();
    const child = await pending;
    expect(child.data.read({ scope: "all", limit: 1 }).rows).toMatchObject([
        { double: 4 },
    ]);
    await api.remove(child);
    // The slot stays active. A local reader can use the accepted table.
    const local = await api.insert(api.root(), {
        data: { name: "selected" },
        execution: "main",
        mark: "point",
    });
    expect(local.data.read({ scope: "all", limit: 1 }).rows).toMatchObject([
        { x: 2 },
    ]);
    // The count is already accepted when the publication becomes active.
    expect(tableCounts).toEqual([1, 1, 1]);
});

test("a running worker can expose two names to a new lookup without losing progress", async () => {
    const { view, sent, reply, readout, tableCounts } = await setup({
        data: { values: [{ id: 1 }, { id: 2 }, { id: 3 }] },
        params: [{ name: "limit", value: 1 }],
        execution: "worker",
        transform: [
            { type: "filter", expr: "datum.id <= limit" },
            { type: "publish", dataset: "selected" },
            { type: "formula", expr: "datum.id * 10", as: "price" },
            { type: "publish", dataset: "prices" },
        ],
        layer: [
            {
                name: "count",
                data: { name: "selected" },
                transform: [{ type: "aggregate" }],
                mark: "point",
            },
        ],
    });
    view.paramRuntime.setValue("limit", 2);
    view.paramRuntime.flushNow();
    const api = createViewMutationApi({ viewRoot: view });
    // One publication already feeds the count inside the worker. The
    // other had no consumers at all until this external lookup.
    const inserted = api.insert(api.root(), {
        name: "joined",
        execution: "main",
        data: { name: "selected" },
        transform: [
            {
                type: "lookup",
                from: { name: "prices" },
                key: "id",
                values: ["price"],
            },
        ],
        mark: "point",
    });
    await vi.waitFor(() => expect(readout("joined")?.completed).toBe(false));
    view.paramRuntime.setValue("limit", 3);
    view.paramRuntime.flushNow();
    expect(sent).toHaveLength(2);
    reply();
    expect(firstRow(readout("count")).count).toBe(2);
    expect(readout("joined").completed).toBe(false);
    reply();
    await inserted;
    expect(Array.from(readout("joined").getData(), (row) => row.price)).toEqual(
        [10, 20, 30]
    );
    expect(firstRow(readout("count")).count).toBe(3);
    expect(tableCounts).toEqual([1, 1, 3]);
});

test("rejecting worker placement preserves a local sibling's locus encoding on retry", async () => {
    const { view, readout } = await setup({
        assembly: "hg38",
        data: { values: [{ chrom: "chr1", pos: 9 }] },
        vconcat: [
            {
                name: "tracks",
                visible: false,
                layer: [
                    {
                        name: "local",
                        mark: "point",
                        encoding: {
                            x: { type: "locus", chrom: "chrom", pos: "pos" },
                        },
                    },
                    {
                        name: "unsupported",
                        execution: "worker",
                        transform: [{ type: "identifier" }],
                        mark: "point",
                    },
                ],
            },
        ],
    });
    const api = createViewMutationApi({ viewRoot: view });
    const tracks = api.get({ scope: [], view: "tracks" }).visibility;
    await expect(tracks.setOverride(true)).rejects.toThrow(
        /Unsupported worker transform/
    );
    await api
        .get({ scope: [], view: "unsupported" })
        .visibility.setOverride(false);
    await tracks.setOverride(true);

    const local = /** @type {import("../../view/unitView.js").default} */ (
        view.getDescendants().find((v) => v.name === "local")
    );
    const [x] = getEncoderAccessors(local.mark.encoders.x);
    expect(x(firstRow(readout("local")))).toBe(9);
});

test("showing a hidden transform cannot silently extend an installed worker on retry", async () => {
    const { view } = await setup({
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

/** @type {import("../../spec/transform.js").LookupParams} */
const selfLookup = {
    type: "lookup",
    from: { source: "input" },
    key: "id",
    values: ["id"],
    as: ["other"],
};

/** @param {string} url @returns {import("../../spec/transform.js").LookupParams} */
function pricesFrom(url) {
    return { type: "lookup", from: { url }, key: "id", values: ["cost"] };
}

test("only current URL processing errors belong to the load, and siblings stay usable", async () => {
    let rows = [{ id: 1 }];
    vi.stubGlobal("fetch", async () => Response.json(rows));
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { view, reply, report, readout } = await setup({
        data: { url: "items.json" },
        layer: [
            { name: "plain", mark: "point" },
            {
                name: "joined",
                execution: "worker",
                transform: [selfLookup],
                mark: "point",
            },
        ],
    });
    const source = view.getDataSource();
    const status = () =>
        view.context.dataFlow.loadingStatusRegistry.getSource(source);
    const plain = readout("plain");
    const joined = readout("joined");
    rows = [{ id: 1 }, { id: 1 }];
    await source.load();
    rows = [{ id: 2 }];
    await source.load();
    reply();
    expect(status().status).toBe("complete");
    reply();
    expect(firstRow(joined).other).toBe(2);

    rows = [{ id: 3 }, { id: 3 }];
    await source.load();
    reply();
    expect(status()).toMatchObject({
        status: "error",
        errorPhase: "processing",
        message: expect.stringMatching(/Duplicate lookup key/),
    });
    expect(logged).toHaveBeenCalledOnce();
    expect(plain.getItemCount()).toBe(2);
    expect(joined.isPublicationReady()).toBe(false);
    expect(report).not.toHaveBeenCalled();
});

test("an unrelated URL in the same worker does not own a failed self-lookup", async () => {
    vi.stubGlobal("fetch", async () => Response.json([{ id: 1, cost: 2 }]));
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    const { readout, report } = await setup({
        data: { values: [{ id: 1 }, { id: 1 }] },
        execution: "worker",
        transform: [{ type: "filter", expr: "true" }],
        layer: [
            {
                mark: "point",
                transform: [selfLookup],
            },
            {
                name: "prices",
                mark: "point",
                transform: [pricesFrom("prices.json")],
            },
        ],
    });
    expect(firstRow(readout("prices")).cost).toBe(2);
    expect(report).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            message: expect.stringMatching(/Duplicate lookup key/),
        })
    );
});

test.each(/** @type {const} */ (["main", "worker"]))(
    "a missing %s lookup source leaves an independent worker output readable",
    async (execution) => {
        const fetch = vi
            .fn()
            .mockResolvedValueOnce(new Response("missing", { status: 404 }))
            .mockResolvedValueOnce(Response.json([{ id: 1, cost: 5 }]));
        vi.stubGlobal("fetch", fetch);
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
        const logged = vi.spyOn(console, "error").mockImplementation(() => {});
        const { view, binding, reply, report } = await setup({
            data: { values: [{ id: 1 }] },
            execution: "worker",
            transform: [{ type: "filter", expr: "true" }],
            layer: [
                { name: "plain", mark: "point" },
                {
                    name: "joined",
                    execution: execution === "main" ? "main" : undefined,
                    mark: "point",
                    transform: [pricesFrom("missing.json")],
                },
            ],
        });
        expect(logged).toHaveBeenCalledOnce();
        const plain = view.getDescendants().find((v) => v.name === "plain");
        const joined = binding.readout(
            view.getDescendants().find((v) => v.name === "joined")
        );
        expect(isSubtreeReady(plain, undefined)).toBe(true);
        const snapshot = binding.readout(plain).snapshot;
        expect(snapshot.rowCount).toBe(1);
        const prices = view.context.dataFlow.dataSources.find(
            (s) => s instanceof UrlSource
        );
        expect(joined.failure.error).toBe(prices.resultError);

        const load = prices.load();
        view.paramRuntime.flushNow();
        if (execution === "worker") reply(); // Source reset, before the fetch completes.
        expect(isSubtreeReady(plain, undefined)).toBe(true);
        expect(joined.completed).toBe(false);
        await load;
        if (execution === "worker") reply();
        expect(firstRow(joined).cost).toBe(5);
        expect(binding.readout(plain).snapshot).toBe(snapshot);
        expect(report).not.toHaveBeenCalled();
    }
);

test("only the final debounced host replay dispatches a new worker count", async () => {
    const { view, sent, reply, readout } = await setup({
        data: { values: [{ x: 1 }, { x: 2 }, { x: 3 }] },
        params: [{ name: "minimum", value: 0 }],
        transform: [
            { type: "filter", expr: "datum.x >= minimum", debounce: 10 },
        ],
        layer: [
            {
                name: "count",
                execution: "worker",
                transform: [{ type: "aggregate" }],
                mark: "point",
            },
        ],
    });
    vi.useFakeTimers();
    onTestFinished(() => {
        vi.useRealTimers();
    });
    for (const minimum of [2, 3]) {
        view.paramRuntime.setValue("minimum", minimum);
        view.paramRuntime.flushNow();
        vi.advanceTimersByTime(6);
    }
    expect(sent).toHaveLength(1);
    expect(readout("count").isPublicationReady()).toBe(false);
    vi.advanceTimersByTime(4);
    expect(readout("count").isPublicationReady()).toBe(false);
    reply();
    expect(readout("count").isPublicationReady()).toBe(true);
    expect(firstRow(readout("count")).count).toBe(1);
});

test("a local values producer cannot publish provisional worker results", async () => {
    await expect(
        setup({
            data: { values: [{ x: 1 }] },
            execution: "worker",
            transform: [{ type: "filter", expr: "true" }],
            layer: [
                {
                    execution: "main",
                    mark: "point",
                    transform: [{ type: "values", field: "x", param: "cuts" }],
                },
            ],
        })
    ).rejects.toThrow(/Cannot publish values downstream/);
});

test.each(["main", "worker"])(
    "only current errors reach a %s lookup after a worker",
    async (placement) => {
        const { view, readout, reply, report } = await setup({
            data: {
                values: [
                    { id: 1, n: 1 },
                    { id: 1, n: 2 },
                ],
            },
            params: [{ name: "limit", value: 1 }],
            execution: "worker",
            transform: [{ type: "filter", expr: "datum.n <= limit" }],
            layer: [
                {
                    name: "lookup",
                    execution: placement === "worker" ? "worker" : "main",
                    transform: [selfLookup],
                    mark: "point",
                },
            ],
        });
        const output = readout("lookup");
        /** @param {number} limit */
        function set(limit) {
            view.paramRuntime.setValue("limit", limit);
            view.paramRuntime.flushNow();
        }
        function finish() {
            reply();
            if (placement === "worker") reply();
        }
        // Only the superseded cutoff would introduce duplicate keys.
        set(2);
        set(1);
        reply();
        expect(report).not.toHaveBeenCalled();
        expect(output.getItemCount()).toBe(1);
        expect(output.isPublicationReady()).toBe(false);
        finish();
        expect(output.isPublicationReady()).toBe(true);

        set(2);
        finish();
        await expect(
            awaitSubtreeLazyReady(view.context, view, undefined)
        ).rejects.toThrow(/Duplicate lookup key/);
        set(1);
        const recovery = awaitSubtreeLazyReady(view.context, view, undefined);
        finish();
        await recovery;
        expect(output.getItemCount()).toBe(1);
    }
);

test("a rejected first worker computation restores the hidden view's visibility", async () => {
    const { view, sent, reply } = await setup({
        data: { values: [{ id: 1 }, { id: 1 }] },
        layer: [
            { mark: "point" },
            {
                name: "later",
                visible: false,
                execution: "worker",
                transform: [selfLookup],
                mark: "point",
            },
        ],
    });
    const api = createViewMutationApi({ viewRoot: view });
    const { visibility } = api.get({ scope: [], view: "later" });
    const rejected = expect(visibility.setOverride(true)).rejects.toThrow(
        /Duplicate lookup key/
    );
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    reply();
    await rejected;
    expect(visibility.override).toBeUndefined();
    expect(visibility.locallyVisible).toBe(false);
});

test.each(/** @type {const} */ (["main", "worker"]))(
    "a failed first %s computation is reported again until new rows repair it",
    async (execution) => {
        const { view, reply, sent } = await setup({
            datasets: { rows: [{ id: 1 }, { id: 1 }] },
            data: { name: "rows" },
            layer: [
                { mark: "point" },
                {
                    name: "later",
                    visible: false,
                    execution,
                    transform: [selfLookup],
                    mark: "point",
                },
            ],
        });
        const later = createViewMutationApi({ viewRoot: view }).get({
            scope: [],
            view: "later",
        });
        const { visibility } = later;
        const read = () => later.data.read({ scope: "all", limit: 5 }).rows;
        /** @param {number} jobs */
        async function finishJob(jobs) {
            if (execution === "main") return;
            await vi.waitFor(() => expect(sent).toHaveLength(jobs));
            reply();
        }

        const first = visibility.setOverride(true).catch((error) => error);
        await finishJob(1);
        const failure = await first;
        expect(failure.message).toMatch(/Duplicate lookup key \[1\]/);

        // Retry both from the rolled-back state and after an explicit hide.
        for (const previous of [undefined, false]) {
            await visibility.setOverride(previous);
            await expect(visibility.setOverride(true)).rejects.toBe(failure);
            expect(visibility.override).toBe(previous);
            expect(visibility.locallyVisible).toBe(false);
            expect(read).toThrow(/not ready/);
        }

        createTopLevelDatasetApi({ viewRoot: view }).set("rows", [
            { id: 1 },
            { id: 2 },
        ]);
        // Show before a worker replies: the retry must wait for the new rows.
        const recovered = visibility.setOverride(true);
        await finishJob(2);
        await recovered;
        expect(read()).toMatchObject([{ other: 1 }, { other: 2 }]);

        await visibility.setOverride(false);
        await visibility.setOverride(true);
        expect(visibility.locallyVisible).toBe(true);
        expect(read()).toHaveLength(2);
        expect(sent).toHaveLength(execution === "main" ? 0 : 2);
    }
);

test("rejecting an unexported first-show input leaves existing and new views usable", async () => {
    const { view, readout } = await setup({
        data: { values: [{ id: 1 }] },
        execution: "worker",
        transform: [{ type: "filter", expr: "true" }],
        layer: [
            {
                name: "summary",
                transform: [{ type: "aggregate" }],
                mark: "point",
            },
            { name: "later", visible: false, execution: "main", mark: "point" },
        ],
    });
    const api = createViewMutationApi({ viewRoot: view });
    const later = api.get({ scope: [], view: "later" });
    for (let i = 0; i < 2; i++)
        await expect(later.visibility.setOverride(true)).rejects.toThrow(
            /unexported/
        );
    const child = await api.insert(api.root(), {
        name: "extra",
        data: { values: [{ id: 2 }] },
        mark: "point",
    });
    expect(child.data.read({ scope: "all", limit: 1 }).rows[0].id).toBe(2);
    expect(firstRow(readout("summary")).count).toBe(1);
});

test("a nested lookup keeps its URL attribution while waiting for the parent", async () => {
    let rows = [{ id: 1, cost: 5 }];
    vi.stubGlobal("fetch", async () => Response.json(rows));
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { view, reply, report } = await setup({
        data: { values: [{ id: 1 }] },
        params: [{ name: "limit", value: 2 }],
        execution: "worker",
        transform: [{ type: "filter", expr: "datum.id <= limit" }],
        layer: [
            {
                execution: "worker",
                transform: [pricesFrom("prices.json")],
                mark: "point",
            },
        ],
    });
    const source = view.context.dataFlow.dataSources.find(
        (s) => s instanceof UrlSource
    );
    view.paramRuntime.setValue("limit", 1);
    view.paramRuntime.flushNow();
    rows = [...rows, ...rows];
    await source.load();
    reply();
    reply();
    expect(
        view.context.dataFlow.loadingStatusRegistry.getSource(source)
    ).toMatchObject({ status: "error", errorPhase: "processing" });
    expect(logged).toHaveBeenCalledOnce();
    expect(report).not.toHaveBeenCalled();
});

test("a delayed transform advances locus marks but holds back the lookup", async () => {
    const reads = [5, 15, 60].map((mapq, id) => ({
        id,
        mapq,
        chrom: "chr6",
        pos: 100 + id,
    }));

    const { view, binding, reply } = await setup({
        execution: "worker",
        assembly: "hg38",
        params: [{ name: "q", value: 0 }],
        data: { values: reads },
        transform: [
            { type: "filter", expr: "datum.mapq >= q" },
            { type: "publish", dataset: "delayed" },
        ],
        vconcat: [
            {
                name: "points",
                data: { name: "delayed" },
                mark: "point",
                encoding: {
                    x: { type: "locus", chrom: "chrom", pos: "pos" },
                },
            },
            {
                name: "join",
                data: { values: [{ id: 1 }] },
                transform: [
                    { type: "formula", expr: "q", as: "live" },
                    {
                        type: "lookup",
                        from: { name: "delayed" },
                        key: "id",
                        fields: "id",
                        values: ["mapq"],
                        as: ["matched"],
                    },
                ],
                mark: "text",
                encoding: { text: { field: "matched" } },
            },
        ],
    });
    const runtime = view.paramRuntime;
    const pointsView = view.getDescendants().find((v) => v.name === "points");
    const points = binding.readout(pointsView);
    const join = binding.readout(
        view.getDescendants().find((v) => v.name === "join")
    );
    const handle = createViewMutationApi({ viewRoot: view }).get({
        scope: [],
        view: "points",
    });
    const read = () => handle.data.read({ scope: "all", limit: 10 }).rows;
    expect(read()).toHaveLength(3);
    expect(join.snapshot.readRow(0).matched).toBe(15);
    const initial = points.snapshot;
    const displayed = vi.fn(() => points.getItemCount());
    points.observe(displayed);
    const outcome = vi.fn(() => points.isPublicationReady());
    points.observeOutcome(outcome);
    /** @type {unknown[]} */
    const joined = [];
    join.observe(() => joined.push(join.snapshot.readRow(0)));
    runtime.setValue("q", 10);
    runtime.setValue("q", 20);
    expect(points.snapshot).toBe(initial);
    expect(isSubtreeReady(pointsView, {})).toBe(false);
    expect(read).toThrow(/not ready/);
    expect(displayed).not.toHaveBeenCalled();
    expect(outcome).toHaveReturnedWith(false);

    reply();
    expect(points.getItemCount()).toBe(2);
    expect(points.isPublicationReady()).toBe(false);
    expect(join.completed).toBe(false);
    expect(joined).toEqual([]);

    reply();
    expect(read()).toHaveLength(1);
    expect(isSubtreeReady(pointsView, {})).toBe(true);
    expect(joined).toMatchObject([{ live: 20, matched: null }]);
    runtime.setValue("q", 61);
    reply();
    expect(read()).toEqual([]);
    expect(displayed.mock.results.map((result) => result.value)).toEqual([
        2, 1, 0,
    ]);
});

test("grouping between worker filters preserves facet membership", async () => {
    const { readout } = await setup({
        execution: "worker",
        data: {
            values: [
                { group: "A", x: 1 },
                { group: "B", x: 2 },
            ],
        },
        transform: [{ type: "filter", expr: "datum.x > 0" }],
        facet: { field: "group" },
        spec: {
            name: "points",
            mark: "point",
            transform: [{ type: "filter", expr: "datum.x > 1" }],
        },
    });
    const points = readout("points");
    expect(Array.from(points.getFacetRows(["A"]))).toEqual([]);
    expect(Array.from(points.getFacetRows(["B"]))).toMatchObject([{ x: 2 }]);
});

test("viewport selections reuse the host input through chained filters and panning", async () => {
    const { view, sent, tableCounts, reply } = await setup({
        execution: "worker",
        data: { values: [3, 5, 14].map((pos) => ({ pos })) },
        transform: [
            { type: "filter", expr: "datum.pos > 3" },
            { type: "filterViewport", start: "pos", windowSize: 10 },
        ],
        mark: "point",
        encoding: {
            x: { field: "pos", type: "index", scale: { domain: [0, 99] } },
        },
    });
    const x = getRequiredScaleResolution(view, "x");
    for (const pos of [5, 14]) {
        const start = pos < 10 ? 0 : 10;
        await x.zoomTo([start, start + 9]);
        reply();
        expect(Array.from(view.getDataReadout().getData())).toMatchObject([
            { pos, __uniqueId: expect.any(Number) },
        ]);
    }
    expect(sent.filter((job) => job.table)).toHaveLength(1);
    expect(tableCounts).toEqual([0, 0, 0]);
});

test("worker selects expanded mismatches using the scoped locus window", async () => {
    const { view, readout, sent, reply } = await setup({
        assembly: "hg38",
        execution: "worker",
        data: {
            values: [
                {
                    chrom: "chr2",
                    start: 100,
                    end: 200,
                    cigar: "100M",
                    seq: "A".repeat(100),
                    md: "4C89G5",
                    lane: 3,
                },
            ],
        },
        transform: [
            { type: "alignmentMismatches", copyFields: ["chrom", "lane"] },
            {
                type: "filterViewport",
                chrom: "chrom",
                start: "mismatchStart",
                end: "mismatchEnd",
                windowSize: 10,
            },
        ],
        encoding: {
            x: { chrom: "chrom", pos: "mismatchStart", type: "locus" },
            x2: { chrom: "chrom", pos: "mismatchEnd" },
        },
        layer: [
            { name: "boxes", mark: "rect" },
            {
                name: "labels",
                mark: "text",
                encoding: { text: { field: "lane" } },
            },
        ],
    });
    const x = getRequiredScaleResolution(view, "x");
    /** @param {number} pos */
    const zoom = (pos) =>
        x.zoomTo([
            { chrom: "chr2", pos },
            { chrom: "chr2", pos: pos + 9 },
        ]);
    expect(readout("boxes").getItemCount()).toBe(0);
    await zoom(100);
    reply();
    expect(Array.from(readout("labels").getData())).toMatchObject([
        { lane: 3, mismatchStart: 104 },
    ]);
    const requests = sent.length;
    await zoom(101);
    expect(sent).toHaveLength(requests);
    // A rapid jump can cross another window while the first reply is in flight.
    await zoom(150);
    await zoom(190);
    reply();
    expect(sent.at(-1).table).toBeUndefined();
    reply();
    for (const name of ["boxes", "labels"]) {
        expect(Array.from(readout(name).getData())).toMatchObject([
            { lane: 3, mismatchStart: 194 },
        ]);
    }
});
