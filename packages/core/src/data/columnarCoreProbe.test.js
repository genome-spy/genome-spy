import { tableFromArrays, tableToIPC } from "@uwdata/flechette";
import { expect, onTestFinished, test, vi } from "vitest";
import arrow from "./formats/arrow.js";
import parquet from "./formats/parquet.js";
import { parquetFixture } from "./formats/parquet.test.fixture.js";
import ColumnarReadout from "./columnarReadout.js";
import { UNIQUE_ID_KEY } from "./columnar/kernels/identifierAllocator.js";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../genomeSpy/headlessBootstrap.js";
import InteractionController from "../genomeSpy/interactionController.js";
import { intervalSelection } from "../selection/index.js";
import Rectangle from "../view/layout/rectangle.js";
import ViewRenderingContext from "../view/renderingContext/viewRenderingContext.js";
import {
    getRequiredView,
    waitUntil,
} from "../view/viewMutationAcidTestUtils.js";
import {
    createTopLevelDatasetApi,
    createViewMutationApi,
} from "../view/viewMutationApi.js";
import UnitView from "../view/unitView.js";
import { csv, data, eagerFixture } from "../../tests/columnarEagerFixture.js";

/** @typedef {import("../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("../view/view.js").default} View */

function stubCsv() {
    const fetchCsv = vi.fn((url) =>
        Promise.resolve(new Response(csv[data.url.indexOf(String(url))]))
    );
    vi.stubGlobal("fetch", fetchCsv);
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    return fetchCsv;
}

/** @param {View} root @param {string} name */
function unit(root, name) {
    const view = getRequiredView(root, name);
    if (!(view instanceof UnitView)) throw new Error("Expected a unit view.");
    return view;
}

/** @param {View} root @param {number} width */
function arrange(root, width) {
    const context = new ViewRenderingContext({});
    unit(root, "scaled").arrange(context, Rectangle.create(0, 0, width, 40));
    unit(root, "unscaled").arrange(context, Rectangle.create(0, 40, width, 40));
    return root.paramRuntime.whenPropagated();
}

/** @param {() => void} [invalidatePicks] */
async function openProbe(invalidatePicks) {
    const { view: root } = await createHeadlessEngine(eagerFixture());
    onTestFinished(() => root.disposeSubtree());
    const scaled = unit(root, "scaled").getDataReadout();
    const unscaled = unit(root, "unscaled").getDataReadout();
    if (
        !(scaled instanceof ColumnarReadout) ||
        !(unscaled instanceof ColumnarReadout)
    ) {
        throw new Error("Expected columnar readouts.");
    }
    if (invalidatePicks) root.registerDisposer(scaled.observe(invalidatePicks));
    await arrange(root, 100);
    return {
        root,
        scaled,
        unscaled,
        views: createViewMutationApi({ viewRoot: root }),
    };
}

const all = /** @type {const} */ ({ scope: "all", limit: 10 });

test.each(
    /** @type {const} */ ([
        { axes: ["x", "y"], empty: true, inside: ["both"] },
        { axes: ["x", "y"], empty: false, inside: ["both"] },
        { axes: ["x"], empty: false, inside: ["x-only", "both"] },
        { axes: ["y"], empty: true, inside: ["y-only", "both"] },
    ])
)(
    "reacts to interval axes $axes with empty=$empty",
    async ({ axes, empty, inside }) => {
        const rows = [
            { id: "x-only", x: 0, y: 50 },
            { id: "y-only", x: 50, y: 10 },
            { id: "both", x: 10, y: 0 },
            { id: "neither", x: 50, y: 50 },
        ];
        const { view } = await createHeadlessEngine({
            params: [
                {
                    name: "brush",
                    select: { type: "interval", encodings: [...axes] },
                },
            ],
            datasets: { points: rows },
            data: { name: "points" },
            transform: [
                {
                    type: "filter",
                    param: "brush",
                    fields: Object.fromEntries(
                        axes.map((axis) => [axis, axis])
                    ),
                    empty,
                },
            ],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative", axis: null },
                y: { field: "y", type: "quantitative", axis: null },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const ids = () =>
            Array.from(view.getDataReadout().getData(), ({ id }) => id);
        const allIds = rows.map(({ id }) => id);
        expect(ids()).toEqual(empty ? allIds : []);

        // Publish typed columns to exercise the numeric interval path.
        createTopLevelDatasetApi({ viewRoot: view }).setColumns("points", {
            length: rows.length,
            columns: {
                id: allIds,
                x: Float64Array.from(rows, ({ x }) => x),
                y: Float64Array.from(rows, ({ y }) => y),
            },
        });
        /** @param {Parameters<typeof intervalSelection>[0]} intervals */
        const brush = async (intervals) => {
            view.paramRuntime.setValue("brush", intervalSelection(intervals));
            await view.paramRuntime.whenPropagated();
            return ids();
        };

        expect(
            await brush(Object.fromEntries(axes.map((axis) => [axis, [0, 10]])))
        ).toEqual(inside);
        if (axes.length === 2) {
            expect(await brush({ x: [40, 60], y: [0, 10] })).toEqual([
                "y-only",
            ]);
            expect(await brush({ x: null, y: [0, 10] })).toEqual(
                empty ? ["y-only", "both"] : []
            );
        }
        expect(await brush({ [axes[0]]: [0, 0] })).toEqual([]);
        expect(await brush({})).toEqual(empty ? allIds : []);
    }
);

test.each([
    {
        type: "parquet",
        format: parquet,
        bytes: parquetFixture,
        values: [10, 20],
    },
    {
        type: "arrow",
        format: arrow,
        bytes: tableToIPC(
            tableFromArrays({ sample: ["S1", "S2"], value: [10, null] }),
            {
                format: "stream",
            }
        ),
        values: [10, null],
    },
])(
    "publishes $type files in declaration order through a lookup",
    async ({ type, format, bytes, values }) => {
        const urls = ["first." + type, "second." + type];
        const readColumns = vi.spyOn(format, "readColumns");
        vi.stubGlobal(
            "fetch",
            async () => new Response(Uint8Array.from(bytes))
        );
        onTestFinished(() => {
            vi.unstubAllGlobals();
            readColumns.mockRestore();
        });

        const { view: root } = await createHeadlessEngine({
            name: "binary",
            data: { url: urls },
            transform: [
                {
                    type: "lookup",
                    key: "id",
                    fields: "sample",
                    values: ["label"],
                    from: { values: [{ id: "S2", label: "second" }] },
                    default: "unmatched",
                },
            ],
            mark: "point",
        });
        onTestFinished(() => root.disposeSubtree());
        const readout = unit(root, "binary").getDataReadout();
        if (!(readout instanceof ColumnarReadout)) {
            throw new Error("Expected a columnar readout.");
        }

        expect(readColumns).toHaveBeenCalledTimes(2);
        expect(
            readout.snapshot.facets[0].blocks.map(
                ({ file }) => /** @type {FileBatch} */ (file).url
            )
        ).toEqual(urls);
        expect(
            [...readout.getData()].map(({ sample, value, label }) => [
                sample,
                value,
                label,
            ])
        ).toEqual([
            ["S1", values[0], "unmatched"],
            ["S2", values[1], "second"],
            ["S1", values[0], "unmatched"],
            ["S2", values[1], "second"],
        ]);
    }
);

test("settles real Core sources, scoped params and scale mapping through the columnar graph", async () => {
    stubCsv();
    const probe = await openProbe();
    const scaled = probe.views.get({ scope: [], view: "scaled" });
    const unscaled = probe.views.get({ scope: [], view: "unscaled" });
    const scaledView = unit(probe.root, "scaled");
    const sourceDependencies = () =>
        Array.from(
            probe.root.context.columnarBinding.sourceDependencies(scaledView)
        );
    const sources = sourceDependencies();
    expect(sources.map((source) => source.label)).toEqual([
        "namedSource",
        "urlSource",
    ]);
    const y = scaledView.getScaleResolution("y");
    const size = scaledView.getScaleResolution("size");

    expect(
        probe.scaled.snapshot.facets[0].blocks.map(
            ({ file }) => /** @type {FileBatch} */ (file).url
        )
    ).toEqual(data.url);
    expect(
        probe.scaled.snapshot.facets[0].blocks.every(
            ({ columns }) => columns.pos instanceof Int32Array
        )
    ).toBe(true);
    expect(y.getDomain()).toEqual([42, 64]);
    expect(scaled.data.read({ ...all, limit: 1 })).toEqual({
        rows: [{ key: "b", pos: 4, bonus: 2, score: 42 }],
        truncated: true,
    });
    expect(scaled.data.read(all).rows).toEqual([
        { key: "b", pos: 4, bonus: 2, score: 42 },
        { key: "c", pos: 6, bonus: 4, score: 64 },
    ]);
    expect(unscaled.data.read(all).rows).toEqual([
        { key: "a", pos: 2, score: 2 },
        { key: "b", pos: 4, score: 4 },
        { key: "c", pos: 6, score: 6 },
    ]);

    const domain = size.getDomain();
    await arrange(probe.root, 200);
    expect(size.getDomain()).toEqual(domain);
    expect(y.getDomain()).toEqual([82, 124]);
    expect(scaled.data.read(all).rows).toEqual([
        { key: "b", pos: 4, bonus: 2, score: 82 },
        { key: "c", pos: 6, bonus: 4, score: 124 },
    ]);

    const notified = vi.fn(() => [
        scaled.data.read(all),
        unscaled.data.read(all),
    ]);
    const stop = probe.scaled.observe(notified);
    const replacement = [
        { key: "b", weight: 3 },
        { key: "c", weight: 4 },
    ];
    probe.root.paramRuntime.runInTransaction(() => {
        probe.views.root().datasets.set("weights", replacement);
        scaledView.paramRuntime.setValue("cutoff", 2);
        unit(probe.root, "unscaled").paramRuntime.setValue("cutoff", 4);
    });
    await probe.root.paramRuntime.whenPropagated();
    expect(notified).toHaveBeenCalledOnce();
    expect(sourceDependencies()).toEqual(sources);
    expect(notified.mock.results[0].value).toEqual([
        {
            rows: [
                { key: "a", pos: 2, bonus: 0, score: 40 },
                { key: "b", pos: 4, bonus: 6, score: 86 },
                { key: "c", pos: 6, bonus: 8, score: 128 },
            ],
            truncated: false,
        },
        {
            rows: [
                { key: "b", pos: 4, score: 8 },
                { key: "c", pos: 6, score: 10 },
            ],
            truncated: false,
        },
    ]);
    stop();

    const previous = probe.scaled.snapshot;
    const sibling = probe.unscaled.snapshot;
    expect(() =>
        probe.views
            .root()
            .datasets.set("weights", [replacement[0], replacement[0]])
    ).toThrow(/duplicate lookup key/i);
    expect(() => scaled.data.read(all)).toThrow("View data is not ready.");
    expect(probe.unscaled.snapshot).toBe(sibling);
    expect(previous.readRow(0)).toMatchObject({ key: "a", score: 40 });

    probe.views.root().datasets.set("weights", []);
    await probe.root.paramRuntime.whenPropagated();
    expect(scaled.data.read(all).rows.map(({ bonus }) => bonus)).toEqual([
        0, 0, 0,
    ]);

    scaledView.paramRuntime.setValue("cutoff", 10);
    await probe.root.paramRuntime.whenPropagated();
    expect(scaled.data.read(all)).toEqual({ rows: [], truncated: false });
});

test.each(["shared", "independent"])(
    "publishes and recovers Core branches after a failure with %s reductions",
    async (placement) => {
        const files = new Map([
            ["left.csv", "id,value\nA,4\nB,8\n"],
            ["right.csv", "id,value\nA,5\nB,7\n"],
        ]);
        vi.stubGlobal(
            "fetch",
            async (/** @type {string} */ url) => new Response(files.get(url))
        );
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });

        /** @type {import("../spec/transform.js").AggregateParams} */
        const aggregate = {
            type: "aggregate",
            groupby: ["id"],
            ops: ["sum"],
            fields: ["value"],
            as: ["total"],
        };
        /** @type {import("../spec/transform.js").FormulaParams} */
        const sharedFormula = {
            type: "formula",
            as: "value",
            expr: "factor === 3 && datum.id === 'B' ? slice(datum.value, 0, 1) : datum.value",
        };
        /** @type {import("../spec/transform.js").FormulaParams} */
        const childFormula = {
            type: "formula",
            as: "out",
            expr: "factor === 2 && datum.id === 'B' ? slice(datum.total, 0, 1) : datum.total * 2",
        };
        /** @type {Map<object, string>} */
        const origins = new Map([
            [sharedFormula, "shared formula"],
            [childFormula, "child formula"],
        ]);
        const context = createHeadlessViewContext();
        context.getSpecOrigin = (fragment) => origins.get(fragment);

        /**
         * @param {string} name
         * @param {import("../spec/transform.js").FormulaParams} formula
         * @returns {import("../spec/view.js").UnitSpec}
         */
        const track = (name, formula) => ({
            name,
            mark: "point",
            transform:
                placement === "shared"
                    ? [formula]
                    : [{ ...aggregate }, formula],
            encoding: {
                x: {
                    field: "out",
                    type: "quantitative",
                    axis: null,
                    scale: { domain: [0, 100] },
                },
            },
        });
        const { view: root } = await createHeadlessEngine(
            {
                data: { url: [...files.keys()] },
                params: [{ name: "factor", value: 1 }],
                transform: [
                    { type: "project", fields: ["id", "value"] },
                    sharedFormula,
                    ...(placement === "shared" ? [aggregate] : []),
                ],
                // Put the failing child first to exercise sibling publication
                // even when Core encounters the error before the healthy child.
                layer: [
                    track("failing", childFormula),
                    track("healthy", {
                        type: "formula",
                        as: "out",
                        expr: "datum.total * factor",
                    }),
                ],
            },
            { context }
        );
        onTestFinished(() => root.disposeSubtree());
        const views = createViewMutationApi({ viewRoot: root });
        const healthy = views.get({ scope: [], view: "healthy" });
        const failing = views.get({ scope: [], view: "failing" });
        const runtime = root.paramRuntime;
        /** @param {number} factor */
        const update = (factor) => {
            runtime.setValue("factor", factor);
            runtime.flushNow();
        };
        /** @param {typeof healthy} view */
        const values = (view) => view.data.read(all).rows.map(({ out }) => out);

        expect(values(healthy)).toEqual([9, 15]);
        expect(values(failing)).toEqual([18, 30]);

        expect(() => update(2)).toThrow(
            expect.objectContaining({
                specLocation: { origin: "child formula", path: ["expr"] },
            })
        );
        expect(values(healthy)).toEqual([18, 30]);
        expect(() => failing.data.read(all)).toThrow("View data is not ready.");

        expect(() => update(3)).toThrow(
            expect.objectContaining({
                specLocation: { origin: "shared formula", path: ["expr"] },
            })
        );
        expect(() => healthy.data.read(all)).toThrow("View data is not ready.");
        expect(() => failing.data.read(all)).toThrow("View data is not ready.");

        update(4);
        expect(values(healthy)).toEqual([36, 60]);
        expect(values(failing)).toEqual([18, 30]);
    }
);

test("picks the current snapshot and removes only the disposed view's branch", async () => {
    stubCsv();
    const invalidatePicks = vi.fn();
    const probe = await openProbe(invalidatePicks);
    const unscaledView = unit(probe.root, "unscaled");
    const scaled = probe.views.get({ scope: [], view: "scaled" });
    const unscaled = probe.views.get({ scope: [], view: "unscaled" });
    const [block] = probe.scaled.snapshot.facets[0].blocks;
    expect(block.columns[UNIQUE_ID_KEY]).toBeInstanceOf(Uint32Array);
    const oldRow = probe.scaled.snapshot.readRow(0);
    const siblingRow = probe.unscaled.snapshot.readRow(0);
    expect(oldRow[UNIQUE_ID_KEY]).not.toBe(siblingRow[UNIQUE_ID_KEY]);

    /** @type {number | Promise<number>} */
    let readId = /** @type {number} */ (oldRow[UNIQUE_ID_KEY]);
    const controller = new InteractionController({
        viewRoot: probe.root,
        canvas: /** @type {HTMLCanvasElement} */ (
            /** @type {unknown} */ ({
                clientWidth: 100,
                clientHeight: 80,
            })
        ),
        tooltip: /** @type {any} */ ({}),
        animator: probe.root.context.animator,
        emitEvent() {},
        tooltipHandlers: {},
        readPickingId: () => readId,
    });
    invalidatePicks.mockImplementation(() =>
        controller.invalidatePendingPicks()
    );
    const point = { x: 10, y: 10 };
    const hit = await controller.pick(point);
    expect(hit).toMatchObject({ status: "hit", hit: { datum: oldRow } });
    const repeated = await controller.pick(point);
    if (hit.status !== "hit" || repeated.status !== "hit")
        throw new Error("Expected two hits.");
    expect(repeated.hit.datum).toBe(hit.hit.datum);
    readId = /** @type {number} */ (siblingRow[UNIQUE_ID_KEY]);
    expect(await controller.pick({ x: 10, y: 50 })).toMatchObject({
        status: "hit",
        hit: { mark: unscaledView.mark, datum: siblingRow },
    });

    const deferred = Promise.withResolvers();
    readId = deferred.promise;
    const pending = controller.pick(point);
    probe.views.root().datasets.set("weights", [{ key: "b", weight: 8 }]);
    await probe.root.paramRuntime.whenPropagated();
    deferred.resolve(oldRow[UNIQUE_ID_KEY]);
    expect(await pending).toEqual({ status: "invalidated" });
    readId = /** @type {number} */ (oldRow[UNIQUE_ID_KEY]);
    expect(await controller.pick(point)).toMatchObject({
        status: "hit",
        hit: { datum: { key: "b", score: 56 } },
    });
    const removed = vi.fn();
    probe.scaled.observe(removed);
    const siblingRevision = probe.unscaled.snapshot.revision;
    await probe.views.remove(scaled);
    expect(
        probe.root.context.dataFlow.dataSources.filter(
            (source) => source.label === "urlSource"
        )
    ).toHaveLength(1);
    probe.views.root().datasets.set("weights", [{ key: "b", weight: 999 }]);
    // This ref belongs to the surviving parent. A leaked subscription would
    // submit the removed track's parameter handle on the next settlement.
    probe.root.paramRuntime.setValue("shift", 1);
    unscaledView.paramRuntime.setValue("cutoff", 5);
    await probe.root.paramRuntime.whenPropagated();
    expect(removed).not.toHaveBeenCalled();
    expect(probe.unscaled.snapshot.revision).toBeGreaterThan(siblingRevision);
    expect(unscaled.data.read(all)).toEqual({
        rows: [{ key: "c", pos: 6, score: 11 }],
        truncated: false,
    });
});

test.each([true, false])(
    "reuses inherited columnar data when an inserted track starts visible=%s",
    async (visible) => {
        const fetchCsv = stubCsv();
        const { view: root, context } = await createHeadlessEngine({
            name: "tracks",
            data,
            params: [
                { name: "factor", value: 2 },
                { name: "showInserted", value: visible },
            ],
            transform: [
                {
                    type: "formula",
                    as: "scaled",
                    expr: "datum.pos * factor",
                },
            ],
            vconcat: [{ name: "original", mark: "point" }],
        });
        onTestFinished(() => root.disposeSubtree());

        const views = createViewMutationApi({ viewRoot: root });
        const original = views.get({ scope: [], view: "original" });
        const source = root.getDataSource();
        const inserted = await views.insert("root", {
            name: "inserted",
            visible: { expr: "showInserted" },
            transform: [
                { type: "values", field: "scaled", param: "values" },
                {
                    type: "formula",
                    as: "adjusted",
                    expr: "datum.scaled + values[0]",
                },
            ],
            mark: "point",
        });

        const insertedView = unit(root, "inserted");
        if (!visible) {
            expect(() => inserted.data.read(all)).toThrow(
                "View data is not ready."
            );
            root.paramRuntime.setValue("showInserted", true);
            await waitUntil(() => insertedView.getDataReadout()?.completed);
        }
        expect(inserted.data.read(all).rows.map((row) => row.adjusted)).toEqual(
            [8, 12, 16]
        );

        root.paramRuntime.setValue("factor", 3);
        await root.paramRuntime.whenPropagated();
        expect(original.data.read(all).rows.map((row) => row.scaled)).toEqual([
            6, 12, 18,
        ]);
        expect(inserted.data.read(all).rows.map((row) => row.adjusted)).toEqual(
            [12, 18, 24]
        );

        const removed = vi.fn();
        insertedView.getDataReadout().observe(removed);
        await views.remove(inserted);
        root.paramRuntime.setValue("factor", 4);
        await root.paramRuntime.whenPropagated();
        expect(original.data.read(all).rows.map((row) => row.scaled)).toEqual([
            8, 16, 24,
        ]);
        expect(removed).not.toHaveBeenCalled();
        expect(context.dataFlow.dataSources).toEqual([source]);
        expect(fetchCsv).toHaveBeenCalledTimes(data.url.length);
    }
);

test("an inserted view waits for fonts while the existing graph replays", async () => {
    const fontRequested = Promise.withResolvers();
    const fontReady = Promise.withResolvers();
    const measureWidth = vi.fn(() => 10);
    let waitingForFont = false;
    onTestFinished(() => fontReady.resolve(undefined));

    const { view: root } = await createHeadlessEngine(
        {
            name: "tracks",
            data: { values: [{ label: "a" }] },
            params: [{ name: "factor", value: 1 }],
            vconcat: [
                {
                    name: "original",
                    transform: [{ type: "formula", expr: "factor", as: "out" }],
                    mark: "point",
                },
            ],
        },
        {
            contextOptions: {
                textMetrics: {
                    requestFont({ font }) {
                        if (font === "Delayed") {
                            waitingForFont = true;
                            fontRequested.resolve(undefined);
                        }
                        return { measureWidth, getHeight: () => 10 };
                    },
                    async waitUntilReady() {
                        if (waitingForFont) await fontReady.promise;
                    },
                },
            },
        }
    );
    onTestFinished(() => root.disposeSubtree());
    const views = createViewMutationApi({ viewRoot: root });
    const insertion = views.insert("root", {
        name: "measured",
        transform: [
            {
                type: "measureText",
                field: "label",
                font: "Delayed",
                fontSize: 10,
                as: "length",
            },
            { type: "values", field: "length", param: "lengths" },
        ],
        mark: "point",
    });

    await fontRequested.promise;
    root.paramRuntime.setValue("factor", 2);
    await root.paramRuntime.whenPropagated();
    const original = views.get({ scope: [], view: "original" });
    expect(original.data.read(all).rows).toEqual([{ label: "a", out: 2 }]);
    const earlyMeasurements = measureWidth.mock.calls.length;

    fontReady.resolve(undefined);
    const measured = await insertion;
    expect(earlyMeasurements).toBe(0);
    expect(measured.data.read(all).rows).toEqual([{ label: "a", length: 10 }]);
});

test("rolls back a failed columnar insertion while existing views keep updating", async () => {
    const loading = Promise.withResolvers();
    const loaded = Promise.withResolvers();
    vi.stubGlobal("fetch", async () => {
        loading.resolve(undefined);
        await loaded.promise;
        return new Response("value\n4\n");
    });
    onTestFinished(() => {
        loaded.resolve(undefined);
        vi.unstubAllGlobals();
    });

    const { view: root, context } = await createHeadlessEngine({
        name: "tracks",
        params: [{ name: "count", value: 1 }],
        vconcat: [
            {
                name: "original",
                data: { values: [{}] },
                transform: [{ type: "formula", expr: "count", as: "result" }],
                mark: "point",
            },
        ],
    });
    onTestFinished(() => root.disposeSubtree());
    const sources = context.dataFlow.dataSources;
    const views = createViewMutationApi({ viewRoot: root });
    const original = views.get({ scope: [], view: "original" });
    const failed = expect(
        views.insert("root", {
            name: "inserted",
            data: { url: "new.csv" },
            transform: [
                { type: "formula", expr: "datum.missing + 1", as: "result" },
            ],
            mark: "point",
        })
    ).rejects.toThrow(/missing/);

    await loading.promise;
    root.paramRuntime.setValue("count", 2);
    await root.paramRuntime.whenPropagated();
    expect(original.data.read(all).rows).toEqual([{ result: 2 }]);
    loaded.resolve(undefined);
    await failed;

    expect(views.root().children()).toEqual([original]);
    expect(context.dataFlow.dataSources).toEqual(sources);
    const repaired = await views.insert("root", {
        name: "inserted",
        data: { url: "new.csv" },
        mark: "point",
    });
    expect(repaired.data.read(all).rows).toEqual([{ value: 4 }]);
});

test("binds a hidden outer value producer and owns independent replay timers", async () => {
    /** @param {string} name @param {number} [debounce] @returns {import("../spec/view.js").UnitSpec} */
    const consumer = (name, debounce) => ({
        name,
        data: { name: "points" },
        transform: [
            { type: "filter", expr: "datum.value >= cutoff[0]", debounce },
        ],
        mark: "point",
    });
    const { view: root } = await createHeadlessEngine({
        params: [{ name: "cutoff" }],
        datasets: {
            points: [{ value: 1 }, { value: 3 }, { value: 5 }],
            limits: [{ value: 1 }],
        },
        vconcat: [
            consumer("immediate"),
            consumer("fast", 10),
            consumer("slow", 40),
            {
                name: "producer",
                visible: false,
                data: { name: "limits" },
                transform: [
                    {
                        type: "values",
                        field: "value",
                        param: { name: "cutoff", push: "outer" },
                    },
                ],
                mark: "point",
            },
        ],
    });
    onTestFinished(() => root.disposeSubtree());
    const views = createViewMutationApi({ viewRoot: root });
    const immediate = views.get({ scope: [], view: "immediate" });
    const fast = views.get({ scope: [], view: "fast" });
    const slow = views.get({ scope: [], view: "slow" });
    const slowReadout = unit(root, "slow").getDataReadout();
    const producer = views.get({ scope: [], view: "producer" });
    /** @param {typeof immediate} view */
    const values = (view) => view.data.read(all).rows.map(({ value }) => value);
    expect(unit(root, "producer").isVisible()).toBe(false);
    expect(root.paramRuntime.getValue("cutoff")).toEqual([1]);
    expect(values(immediate)).toEqual([1, 3, 5]);
    expect(values(fast)).toEqual(values(immediate));
    expect(values(slow)).toEqual(values(immediate));
    await expect(views.remove(producer)).rejects.toThrow(
        /producer.*owner survives/i
    );

    vi.useFakeTimers();
    try {
        views.root().datasets.set("limits", [{ value: 3 }]);
        await root.paramRuntime.whenPropagated();
        expect(root.paramRuntime.getValue("cutoff")).toEqual([3]);
        expect(values(immediate)).toEqual([3, 5]);
        // The chart can still display the old rows, but strict reads must wait.
        expect(Array.from(slowReadout.getData(), (d) => d.value)).toEqual([
            1, 3, 5,
        ]);
        expect(() => values(fast)).toThrow(/not ready/);
        await vi.advanceTimersByTimeAsync(10);
        expect(values(fast)).toEqual([3, 5]);
        expect(() => values(slow)).toThrow(/not ready/);

        root.paramRuntime.runInTransaction(() => {
            views.root().datasets.set("limits", [{ value: 4 }]);
            views.root().datasets.set("points", [{ value: 2 }, { value: 6 }]);
        });
        expect(values(fast)).toEqual([6]);
        expect(values(slow)).toEqual([6]);
        const freshRevision = slowReadout.dataRevision;
        await vi.advanceTimersByTimeAsync(40);
        expect(slowReadout.dataRevision).toBe(freshRevision);
        expect(unit(root, "slow").getDataReadout()).toBe(slowReadout);

        views.root().datasets.set("limits", [{ value: 7 }]);
        const removed = vi.fn();
        unit(root, "fast").getDataReadout().observe(removed);
        await views.remove(fast);
        await vi.advanceTimersByTimeAsync(40);
        expect(removed).not.toHaveBeenCalled();
        expect(values(immediate)).toEqual([]);
        expect(values(slow)).toEqual([]);
        expect(root.context.dataFlow.dataSources).toHaveLength(2);
    } finally {
        vi.useRealTimers();
    }
});
