import { expect, onTestFinished, test, vi } from "vitest";
import ColumnarReadout from "./columnarReadout.js";
import { isDataReady } from "./dataReadiness.js";
import { UNIQUE_ID_KEY } from "./transforms/identifier.js";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../genomeSpy/headlessBootstrap.js";
import InteractionController from "../genomeSpy/interactionController.js";
import { createTestEmbed } from "../view/embedTestUtils.js";
import Rectangle from "../view/layout/rectangle.js";
import ViewRenderingContext from "../view/renderingContext/viewRenderingContext.js";
import {
    getRequiredView,
    waitUntil,
} from "../view/viewMutationAcidTestUtils.js";
import { createViewMutationApi } from "../view/viewMutationApi.js";
import UnitView from "../view/unitView.js";

/** @typedef {import("../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("../view/view.js").default} View */

const data = {
    url: ["https://probe.test/first.csv", "https://probe.test/second.csv"],
    format: /** @type {const} */ ({ type: "csv" }),
};
const summarize = { expr: "datum.weight * 2", as: "bonus" };
const publish = { dataset: "summary" };
const lookup = { key: "key", values: ["bonus"], default: 0 };
const filter = { expr: "datum.pos >= cutoff" };
const leftFormula = {
    expr: 'scale("size", datum.pos) + datum.bonus + shift',
    as: "score",
};
const rightFormula = { expr: "datum.pos + cutoff", as: "score" };

/** @returns {import("../spec/root.js").RootSpec} */
function fixture() {
    return {
        name: "probe",
        params: [{ name: "shift", value: 0 }],
        data: { name: "weights" },
        datasets: {
            weights: [
                { key: "b", weight: 1 },
                { key: "c", weight: 2 },
            ],
        },
        transform: [
            { type: "formula", ...summarize },
            { type: "publish", ...publish },
        ],
        resolve: { scale: { y: "independent" } },
        vconcat: [
            {
                name: "scaled",
                data,
                params: [{ name: "cutoff", value: 3 }],
                transform: [
                    { type: "lookup", from: { name: "summary" }, ...lookup },
                    { type: "filter", ...filter },
                    { type: "formula", ...leftFormula },
                ],
                mark: "point",
                encoding: {
                    y: {
                        field: "score",
                        type: "quantitative",
                        axis: null,
                        scale: { zero: false, nice: false },
                    },
                    size: {
                        field: "pos",
                        type: "quantitative",
                        scale: {
                            domain: [0, 10],
                            range: [0, { expr: "width" }],
                        },
                        legend: null,
                    },
                },
            },
            {
                name: "unscaled",
                data,
                params: [{ name: "cutoff", value: 0 }],
                transform: [
                    { type: "filter", ...filter },
                    { type: "formula", ...rightFormula },
                ],
                mark: "point",
                encoding: {
                    y: {
                        field: "score",
                        type: "quantitative",
                        axis: null,
                        scale: { zero: false, nice: false },
                    },
                },
            },
        ],
    };
}

function stubCsv() {
    const first = "key,pos\na,2\n";
    const second = "key,pos\nb,4\nc,6\n";
    vi.stubGlobal(
        "fetch",
        vi.fn((url) =>
            Promise.resolve(
                new Response(String(url) === data.url[0] ? first : second)
            )
        )
    );
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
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
    const { view: root } = await createHeadlessEngine(fixture(), {
        columnar: true,
    });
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

test("settles real Core sources, scoped params and scale mapping through the columnar graph", async () => {
    stubCsv();
    const probe = await openProbe();
    const row = await createTestEmbed(fixture());
    await arrange(row.root, 100);
    const scaled = probe.views.get({ scope: [], view: "scaled" });
    const unscaled = probe.views.get({ scope: [], view: "unscaled" });
    const rowScaled = row.views.get({ scope: [], view: "scaled" });
    const rowUnscaled = row.views.get({ scope: [], view: "unscaled" });
    const scaledView = unit(probe.root, "scaled");
    const y = scaledView.getScaleResolution("y");
    const size = scaledView.getScaleResolution("size");

    expect(
        probe.scaled.snapshot.facets[0].blocks.map(
            ({ file }) => /** @type {FileBatch} */ (file).url
        )
    ).toEqual(data.url);
    expect(y.getDomain()).toEqual([42, 64]);
    expect(scaled.data.read({ ...all, limit: 1 })).toEqual({
        rows: [{ key: "b", pos: 4, bonus: 2, score: 42 }],
        truncated: true,
    });
    expect(scaled.data.read(all)).toEqual(rowScaled.data.read(all));
    expect(unscaled.data.read(all)).toEqual(rowUnscaled.data.read(all));

    const domain = size.getDomain();
    await arrange(probe.root, 200);
    await arrange(row.root, 200);
    expect(size.getDomain()).toEqual(domain);
    expect(y.getDomain()).toEqual([82, 124]);
    expect(scaled.data.read(all)).toEqual(rowScaled.data.read(all));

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
    row.root.paramRuntime.runInTransaction(() => {
        row.views.root().datasets.set("weights", replacement);
        unit(row.root, "scaled").paramRuntime.setValue("cutoff", 2);
        unit(row.root, "unscaled").paramRuntime.setValue("cutoff", 4);
    });
    await Promise.all([
        probe.root.paramRuntime.whenPropagated(),
        row.root.paramRuntime.whenPropagated(),
    ]);
    // Row replay can reload the CSV. That asynchronous load is outside the
    // reactive propagation barrier.
    await waitUntil(() =>
        [unit(row.root, "scaled"), unit(row.root, "unscaled")].every((view) =>
            isDataReady(view.getCollector())
        )
    );
    expect(notified).toHaveBeenCalledOnce();
    expect(notified.mock.results[0].value).toEqual([
        rowScaled.data.read(all),
        rowUnscaled.data.read(all),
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

test("picks the current snapshot and removes only the disposed view's branch", async () => {
    stubCsv();
    const invalidatePicks = vi.fn();
    const probe = await openProbe(invalidatePicks);
    const unscaledView = unit(probe.root, "unscaled");
    const scaled = probe.views.get({ scope: [], view: "scaled" });
    const unscaled = probe.views.get({ scope: [], view: "unscaled" });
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
    expect(probe.root.context.dataFlow.collectors).toEqual([]);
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
    const { view: root } = await createHeadlessEngine(
        {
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
        },
        { columnar: true }
    );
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
        expect(values(fast)).toEqual([1, 3, 5]);
        expect(values(slow)).toEqual([1, 3, 5]);
        await vi.advanceTimersByTimeAsync(10);
        expect(values(fast)).toEqual([3, 5]);
        expect(values(slow)).toEqual([1, 3, 5]);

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

test("reports an initial loader error and releases the columnar binding", async () => {
    const error = new Error("Missing sample CSV");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(error));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    onTestFinished(() => {
        vi.unstubAllGlobals();
        log.mockRestore();
    });
    const context = createHeadlessViewContext();
    await expect(
        createHeadlessEngine(
            { data, mark: "point" },
            { context, columnar: true }
        )
    ).rejects.toThrow(/missing sample csv/i);
    expect(context.dataFlow.dataSources).toEqual([]);
    expect(context.columnarBinding).toBeUndefined();
});
