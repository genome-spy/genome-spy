import { describe, expect, test, vi } from "vitest";

import { createTableProcessor } from "../data/worker/tableRunner.js";
import DataSource from "../data/sources/dataSource.js";
import { loadDataSourceOnce } from "../data/flowInit.js";
import { registerLazyDataSource } from "../data/sources/lazy/lazyDataSourceRegistry.js";
import {
    captureMutationAcidIdentities,
    countCollectorRows,
    createDeferred,
    createMutationAcidSnapshot,
    createViewMutationAcidHarness,
    getRequiredView,
    waitUntil,
} from "./viewMutationAcidTestUtils.js";
import AxisView from "./axisView.js";
import { createViewMutationApi } from "./viewMutationApi.js";

// Hold worker replies in the host so the mutation queue and settlement can
// be advanced independently, including after a same-name replacement.
async function workerLayerHarness() {
    const { view, context, api } = await createViewMutationAcidHarness({
        data: { values: [{ x: 1 }, { x: 2 }] },
        params: [{ name: "limit", value: 1 }],
        layer: [
            {
                name: "points",
                mark: "point",
                encoding: { x: { field: "x", type: "quantitative" } },
            },
        ],
    });
    const stop = vi.fn();
    const errors = vi.fn();
    context.reportError = errors;
    /** @type {((error?:Error)=>void)[]} */
    const jobs = [];
    // The first post can be delayed by the lazy worker module import.
    let posted = Promise.withResolvers();

    /** @param {number} count */
    async function waitForJobs(count) {
        while (jobs.length < count) await posted.promise;
        expect(jobs).toHaveLength(count);
    }

    context.dataflowWorkerFactory = () => {
        const compute = createTableProcessor();
        return /** @type {Worker} */ (
            /** @type {unknown} */ ({
                terminate: stop,
                /** @this {Worker} @param {Parameters<typeof compute>[0]} message */
                postMessage(message) {
                    const result = compute(globalThis.structuredClone(message));
                    const data = globalThis.structuredClone(result, {
                        transfer: result.transfer,
                    });
                    if ("blockRequests" in data) {
                        this.onmessage(new MessageEvent("message", { data }));
                        return;
                    }
                    jobs.push((error) =>
                        this.onmessage?.(
                            new MessageEvent("message", {
                                data: error
                                    ? { outcome: { status: "failed", error } }
                                    : data,
                            })
                        )
                    );
                    posted.resolve();
                    posted = Promise.withResolvers();
                },
            })
        );
    };
    /** @type {import("../spec/view.js").LayerSpec} */
    const spec = {
        name: "count",
        execution: "worker",
        transform: [
            { type: "filter", expr: "datum.x <= limit" },
            { type: "aggregate" },
        ],
        layer: [
            {
                name: "value",
                mark: "text",
                encoding: { text: { field: "count" } },
            },
        ],
    };
    return { view, context, api, spec, stop, errors, jobs, waitForJobs };
}

test("worker layers survive reorder and serve a new local child without resending the source", async () => {
    const { view, api, spec, stop, jobs, waitForJobs } =
        await workerLayerHarness();
    const source = view.getDataSource();
    await api.transaction(async (views) => {
        const inserted = views.insert(views.root(), spec);
        await waitForJobs(1);
        view.paramRuntime.setValue("limit", 2);
        view.paramRuntime.flushNow();
        jobs[0]();
        const first = await inserted;
        expect(getCollectorData(getRequiredView(view, "value"))).toMatchObject([
            { count: 1 },
        ]);
        await views.move(first, { index: 0 });
        const pending = views.insert(first, {
            name: "local",
            execution: "main",
            transform: [
                { type: "formula", expr: "datum.count * 2", as: "twice" },
            ],
            mark: "text",
            encoding: { text: { field: "twice" } },
        });
        // Finish the queued update, then activate the newly requested
        // intermediate count without rebuilding the worker.
        jobs[1]();
        await waitForJobs(3);
        jobs[2]();
        const label = await pending;
        expect(getCollectorData(getRequiredView(view, "local"))).toMatchObject([
            { twice: 4 },
        ]);
        view.paramRuntime.setValue("limit", 0);
        view.paramRuntime.flushNow();
        await waitForJobs(4);
        expect(stop).not.toHaveBeenCalled();
        await views.remove(label);
        await views.remove(first);
        expect(stop).toHaveBeenCalledTimes(1);

        // The retired worker still has a reply with count 0.
        view.paramRuntime.setValue("limit", 1);
        view.paramRuntime.flushNow();
        const replacement = views.insert(views.root(), spec);
        await waitForJobs(5);
        jobs[4]();
        const second = await replacement;
        expect(second.id).not.toBe(first.id);
        jobs[3]();
        expect(getCollectorData(getRequiredView(view, "value"))).toMatchObject([
            { count: 1 },
        ]);
        expect(source.disposed).toBe(false);
    });
    view.disposeSubtree();
    expect(stop).toHaveBeenCalledTimes(2);
    expect(source.disposed).toBe(true);
});

test("insertion waits for the worker and rolls back a failed first publication", async () => {
    const { view, context, api, spec, stop, errors, jobs, waitForJobs } =
        await workerLayerHarness();
    const baseline = countReadouts(context);
    const failed = expect(api.insert(api.root(), spec)).rejects.toThrow(
        "first reply failed"
    );
    await waitForJobs(1);
    jobs[0](new Error("first reply failed"));
    await failed;
    expect(countReadouts(context)).toBe(baseline);
    expect(
        api
            .root()
            .children()
            .map((v) => v.name)
    ).toEqual(["points"]);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(countCollectorRows(getRequiredView(view, "points"))).toBe(2);
    view.disposeSubtree();
});

test("insertion rolls back when only the lookup side waits on a failed worker", async () => {
    const { view, context, api, spec, stop, jobs, waitForJobs } =
        await workerLayerHarness();
    const baseline = countReadouts(context);
    // No primary consumer of the worker result can hold the transaction open.
    spec.transform.push({ type: "publish", dataset: "counts" });
    spec.layer = [
        {
            name: "joined",
            data: { values: [{ key: 1 }] },
            transform: [
                {
                    type: "lookup",
                    from: { name: "counts" },
                    key: "count",
                    fields: "key",
                    values: ["count"],
                    as: ["matched"],
                },
            ],
            mark: "text",
            encoding: { text: { field: "matched" } },
        },
    ];
    const insertion = expect(api.insert(api.root(), spec)).rejects.toThrow(
        "lookup failed"
    );
    await waitForJobs(1);
    jobs[0](new Error("lookup failed"));
    await insertion;
    expect(countReadouts(context)).toBe(baseline);
    expect(stop).toHaveBeenCalledTimes(1);
    view.disposeSubtree();
});

test("a throwing first observer rolls back the insert and releases the mutation queue", async () => {
    const { view, api, spec, jobs, waitForJobs } = await workerLayerHarness();
    const insertion = expect(api.insert(api.root(), spec)).rejects.toThrow(
        "bad label"
    );
    await waitForJobs(1);
    getRequiredView(view, "value")
        .getDataReadout()
        .observe(() => {
            throw new Error("bad label");
        });
    jobs[0]();
    await insertion;
    const local = await api.insert(api.root(), { name: "next", mark: "point" });
    expect(local.isAlive()).toBe(true);
    view.disposeSubtree();
});

test("disposing a pending worker layer releases its insertion transaction", async () => {
    const { view, api, spec, waitForJobs, stop } = await workerLayerHarness();
    const insertion = expect(api.insert(api.root(), spec)).rejects.toThrow(
        /disposed/
    );
    await waitForJobs(1);
    view.disposeSubtree();
    await insertion;
    expect(stop).toHaveBeenCalledTimes(1);
});

test("host lifecycle wraps transaction layout suppression and every nested mutation", async () => {
    const { view, context } = await createViewMutationAcidHarness({
        vconcat: [],
    });
    const requestLayout = context.requestLayoutReflow;
    /** @type {boolean[]} */
    const layoutEnabled = [];
    let removals = 0;
    const api = createViewMutationApi(
        { viewRoot: view },
        () => true,
        async (operation, removalRoot) => {
            layoutEnabled.push(context.requestLayoutReflow === requestLayout);
            if (removalRoot) {
                expect(removalRoot).toBe(getRequiredView(view, "cohort"));
                removals++;
            }
            try {
                return await operation();
            } finally {
                layoutEnabled.push(
                    context.requestLayoutReflow === requestLayout
                );
            }
        }
    );

    await api.transaction(async (views) => {
        const child = await views.insert(
            views.root(),
            makeTrackSpec("cohort", "Cohort")
        );
        await views.move(child, { index: 0 });
        await views.remove(child);
    });
    // Only the outer boundary runs outside transaction layout suppression.
    expect(layoutEnabled).toEqual([
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
    ]);
    expect(removals).toBe(1);
    layoutEnabled.length = 0;
    await expect(
        api.insert(api.root(), makeTrackSpec("bad", "Bad"), { index: -1 })
    ).rejects.toThrow();
    expect(layoutEnabled).toEqual([]);
    view.disposeSubtree();
});

test("semantic zoom follows shared scales across view mutations", async () => {
    const { view, api } = await createViewMutationAcidHarness({
        width: 1000,
        scales: { x: { type: "linear", domain: [0, 1000000], zoom: true } },
        resolve: { scale: { x: "shared" } },
        vconcat: [
            {
                ...makeTrackSpec("annotation", "Annotation"),
                opacity: { unitsPerPixel: [100, 10], values: [0, 1] },
            },
        ],
    });
    const annotation = getRequiredView(view, "annotation");
    const position = annotation.getScaleResolution("x");
    const scale = position.getScale();

    // Start hidden, as gene details do when a file is opened at whole-genome scale.
    expect(annotation.getEffectiveOpacity()).toBe(0);
    const inserted = await api.insert(
        "root",
        makeTrackSpec("cohort", "Cohort")
    );
    await position.zoomTo([0, 1000]);
    expect(position.getScale()).toBe(scale);
    expect(annotation.getEffectiveOpacity()).toBe(1);

    await api.remove(inserted);
    await position.zoomTo([0, 1000000]);
    expect(position.getScale()).toBe(scale);
    expect(annotation.getEffectiveOpacity()).toBe(0);
    view.disposeSubtree();
});

// These acid scenarios intentionally drive mutations through the public
// ViewMutationApi. The assertions inspect normalized internal state because
// the goal is to catch stale views, dataflow objects, resolutions, and guides
// that remain after realistic public API operations.

/**
 * @typedef {{ pos: number, value: number, group: string }} TrackDatum
 */

/**
 * @param {string} name
 * @param {string} title
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeTrackSpec(name, title) {
    return {
        name,
        title,
        data: {
            values: [
                { pos: 1, value: 2, group: "a" },
                { pos: 2, value: 4, group: "b" },
            ],
        },
        mark: "point",
        encoding: {
            x: { field: "pos", type: "quantitative" },
            y: { field: "value", type: "quantitative" },
            color: { field: "group", type: "nominal" },
        },
    };
}

/**
 * @param {string} name
 * @param {string} title
 * @param {string} sourceId
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeAsyncTrackSpec(name, title, sourceId) {
    return {
        name,
        title,
        data: /** @type {any} */ ({
            lazy: {
                type: "acidAsync",
                sourceId,
            },
        }),
        mark: "point",
        encoding: {
            x: { field: "pos", type: "quantitative" },
            y: { field: "value", type: "quantitative" },
            color: { field: "group", type: "nominal" },
        },
    };
}

/**
 * @returns {import("../spec/view.js").VConcatSpec}
 */
function makeAcidSpec() {
    return {
        name: "tracks",
        vconcat: [
            makeTrackSpec("trackA", "Track A"),
            makeTrackSpec("trackB", "Track B"),
        ],
        resolve: {
            scale: {
                x: "shared",
            },
        },
        config: {
            view: {
                stroke: "lightgray",
            },
        },
    };
}

/**
 * @returns {import("../spec/view.js").VConcatSpec}
 */
function makeAsyncAcidSpec() {
    return {
        name: "tracks",
        vconcat: [makeAsyncTrackSpec("trackA", "Track A", "shared")],
        resolve: {
            scale: {
                x: "shared",
            },
        },
    };
}

/**
 * @returns {import("../spec/view.js").VConcatSpec}
 */
function makeSharedGuideAcidSpec() {
    return {
        name: "tracks",
        vconcat: [
            makeTrackSpec("trackA", "Track A"),
            makeTrackSpec("trackB", "Track B"),
        ],
        resolve: {
            axis: { x: "shared" },
            scale: { x: "shared", color: "shared" },
            legend: { color: "shared" },
        },
    };
}

/**
 * @returns {import("../spec/view.js").VConcatSpec}
 */
function makeInheritedDataAcidSpec() {
    return {
        name: "tracks",
        data: {
            values: [
                { pos: 1, value: 2, group: "a" },
                { pos: 2, value: 4, group: "b" },
            ],
        },
        transform: [
            {
                type: "formula",
                expr: "datum.value * 2",
                as: "scaledValue",
            },
        ],
        vconcat: [makeInheritedTrackSpec("trackA", "Track A")],
    };
}

/**
 * @param {string} name
 * @param {string} title
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeInheritedTrackSpec(name, title) {
    return {
        name,
        title,
        mark: "point",
        encoding: {
            x: { field: "pos", type: "quantitative" },
            y: { field: "scaledValue", type: "quantitative" },
            color: { field: "group", type: "nominal" },
        },
    };
}

/**
 * @returns {import("../spec/view.js").VConcatSpec}
 */
function makeParamAcidSpec() {
    return {
        name: "tracks",
        params: [{ name: "threshold", value: 3 }],
        vconcat: [makeParamTrackSpec("trackA", "Track A")],
    };
}

/**
 * @returns {import("../spec/view.js").VConcatSpec}
 */
function makeEmptyTracksSpec() {
    return {
        name: "tracks",
        vconcat: [],
    };
}

/**
 * @returns {import("../spec/view.js").VConcatSpec}
 */
function makeNestedContainerAcidSpec() {
    return {
        name: "dashboard",
        vconcat: [
            {
                name: "overview",
                vconcat: [makeTrackSpec("overviewTrack", "Overview")],
            },
            {
                name: "tracks",
                vconcat: [
                    makeTrackSpec("trackA", "Track A"),
                    makeTrackSpec("trackB", "Track B"),
                ],
            },
        ],
    };
}

/**
 * @returns {import("../spec/view.js").VConcatSpec}
 */
function makeMoveFreshnessAcidSpec() {
    return {
        name: "tracks",
        vconcat: [
            makeFixedHeightTrackSpec("trackA", "Track A", 40),
            makeFixedHeightTrackSpec("trackB", "Track B", 50),
            makeFixedHeightTrackSpec("trackC", "Track C", 60),
        ],
    };
}

/**
 * @returns {import("../spec/view.js").VConcatSpec}
 */
function makeNamedDataAcidSpec() {
    return {
        name: "tracks",
        vconcat: [makeNamedDataTrackSpec("trackA", "Track A", "dynamicData")],
    };
}

/**
 * @param {string} name
 * @param {string} title
 * @param {string} dataName
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeNamedDataTrackSpec(name, title, dataName) {
    return {
        name,
        title,
        data: { name: dataName },
        mark: "point",
        encoding: {
            x: { field: "pos", type: "quantitative" },
            y: { field: "value", type: "quantitative" },
            color: { field: "group", type: "nominal" },
        },
    };
}

/**
 * @param {string} name
 * @param {string} title
 * @param {number} height
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeFixedHeightTrackSpec(name, title, height) {
    return {
        ...makeTrackSpec(name, title),
        height,
    };
}

/**
 * @param {string} name
 * @param {string} title
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeParamTrackSpec(name, title) {
    return {
        name,
        title,
        data: {
            values: [
                { pos: 1, value: 2 },
                { pos: 2, value: 4 },
            ],
        },
        mark: "point",
        encoding: {
            x: { field: "pos", type: "quantitative" },
            y: {
                field: "value",
                type: "quantitative",
                scale: { domain: { expr: "[0, threshold]" } },
            },
        },
    };
}

/**
 * @param {string} name
 * @param {string} title
 * @param {number} threshold
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeScopedParamTrackSpec(name, title, threshold) {
    const spec = makeParamTrackSpec(name, title);

    return {
        ...spec,
        params: [
            { name: "threshold", value: threshold },
            { name: "expandedThreshold", expr: "threshold + 1" },
        ],
        encoding: {
            ...spec.encoding,
            y: {
                field: "value",
                type: "quantitative",
                scale: { domain: { expr: "[0, expandedThreshold]" } },
            },
        },
    };
}

describe("View mutation acid scenarios", () => {
    test("restores the internal hierarchy after an immediately canceled mutation sequence", async () => {
        const { view, api } =
            await createViewMutationAcidHarness(makeAcidSpec());
        const baselineIdentity = captureMutationAcidIdentities(view);
        const baselineSnapshot = createMutationAcidSnapshot(view);

        // This is the core acid invariant: a complex no-op mutation round trip
        // must restore the normalized internal hierarchy and preserve the
        // pre-existing view/collector objects.
        await api.transaction(async (views) => {
            const trackA = views.get({ scope: [], view: "trackA" });
            const summary = await views.insert(
                "root",
                makeTrackSpec("summary", "Summary"),
                { index: 1, scope: "summaryScope" }
            );

            await views.move(trackA, { index: 2 });
            await views.move(trackA, { index: 0 });
            await views.remove(summary);
        });

        expect(createMutationAcidSnapshot(view)).toEqual(baselineSnapshot);

        const restoredIdentity = captureMutationAcidIdentities(view);
        expect(restoredIdentity.views).toHaveLength(
            baselineIdentity.views.length
        );
        for (const [index, restoredView] of restoredIdentity.views.entries()) {
            expect(restoredView).toBe(baselineIdentity.views[index]);
            expect(restoredIdentity.collectors[index]).toBe(
                baselineIdentity.collectors[index]
            );
        }
    });

    test("feeds an inserted lazy branch while a shared source is loading", async () => {
        // The deferred second load keeps the shared data source in flight while
        // the new branch is inserted. The inserted view must attach to that
        // source and receive propagated rows once the load completes.
        /** @type {{ promise: Promise<TrackDatum[]>, resolve: (value: TrackDatum[]) => void, reject: (reason?: unknown) => void }} */
        const secondLoad = createDeferred();
        /** @type {Promise<TrackDatum[]>[]} */
        const loadPlans = [
            Promise.resolve([{ pos: 1, value: 2, group: "a" }]),
            secondLoad.promise,
        ];
        /** @type {DataSource[]} */
        const loadCalls = [];

        const unregister = registerControlledAsyncSource(loadPlans, loadCalls);

        try {
            const { view, api } =
                await createViewMutationAcidHarness(makeAsyncAcidSpec());
            const source = getRequiredView(view, "trackA").getDataSource();
            if (!source) {
                throw new Error("Expected trackA to have a data source.");
            }

            const inFlightLoad = loadDataSourceOnce(source);
            const insertPromise = api.insert(
                "root",
                makeAsyncTrackSpec("trackB", "Track B", "shared"),
                { scope: "trackB" }
            );

            await waitUntil(() =>
                view.getDescendants().some((child) => child.name === "trackB")
            );
            secondLoad.resolve([{ pos: 2, value: 3, group: "a" }]);

            await insertPromise;
            await inFlightLoad;

            const insertedView = getRequiredView(view, "trackB");
            expect(loadCalls).toHaveLength(2);
            expect(insertedView.getDataSource()).toBe(source);
            expect(countCollectorRows(insertedView)).toBeGreaterThan(0);
        } finally {
            unregister();
        }
    });

    test("restores hierarchy after canceling an async inserted branch", async () => {
        // Async insertion creates dataflow state that must be fully disposed
        // when the branch is immediately removed again.
        /** @type {Promise<TrackDatum[]>[]} */
        const loadPlans = [
            Promise.resolve([{ pos: 1, value: 2, group: "a" }]),
            Promise.resolve([{ pos: 5, value: 8, group: "b" }]),
        ];
        /** @type {DataSource[]} */
        const loadCalls = [];
        const unregister = registerControlledAsyncSource(loadPlans, loadCalls);

        try {
            const { view, api, context } =
                await createViewMutationAcidHarness(makeAsyncAcidSpec());
            const baselineIdentity = captureMutationAcidIdentities(view);
            const baselineSnapshot = createMutationAcidSnapshot(view);
            const baselineDataSourceCount = context.dataFlow.dataSources.length;
            const baselineCollectorCount = countReadouts(context);

            await api.transaction(async (views) => {
                const trackA = views.get({ scope: [], view: "trackA" });
                const temporary = await views.insert(
                    "root",
                    makeAsyncTrackSpec(
                        "temporary",
                        "Temporary async track",
                        "temporary"
                    ),
                    { index: 1, scope: "temporary" }
                );

                await views.move(trackA, { index: 1 });
                await views.move(trackA, { index: 0 });
                await views.remove(temporary);
            });

            expect(createMutationAcidSnapshot(view)).toEqual(baselineSnapshot);
            expect(context.dataFlow.dataSources).toHaveLength(
                baselineDataSourceCount
            );
            expect(countReadouts(context)).toBe(baselineCollectorCount);

            const restoredIdentity = captureMutationAcidIdentities(view);
            expect(restoredIdentity.views).toHaveLength(
                baselineIdentity.views.length
            );
            for (const [
                index,
                restoredView,
            ] of restoredIdentity.views.entries()) {
                expect(restoredView).toBe(baselineIdentity.views[index]);
                expect(restoredIdentity.collectors[index]).toBe(
                    baselineIdentity.collectors[index]
                );
            }
            expect(loadCalls).toHaveLength(2);
        } finally {
            unregister();
        }
    });

    test("keeps shared guide ownership live after add move and remove", async () => {
        const { view, api } = await createViewMutationAcidHarness(
            makeSharedGuideAcidSpec()
        );
        const trackAView = getRequiredView(view, "trackA");
        const trackA = api.get({ scope: [], view: "trackA" });
        expect(getLegendDefinitionNames(view, "tracks", "color")).toEqual([
            "trackA",
        ]);

        // Removing the original guide owner should transfer shared legend
        // ownership to a remaining live child and should not leave stale
        // resolution members behind.
        const inserted = await api.insert(
            "root",
            makeTrackSpec("trackC", "Track C"),
            { index: 0, scope: "trackC" }
        );
        await api.move(inserted, { index: 2 });
        await api.remove(trackA);

        const liveViews = new Set(view.getDescendants());
        expect(liveViews.has(trackAView)).toBe(false);
        expect(
            getScaleMemberNames(view, "tracks", "x").filter((name) =>
                name.startsWith("track")
            )
        ).toEqual(["trackB", "trackC"]);
        expect(getLegendDefinitionNames(view, "tracks", "color")).toEqual([
            "trackB",
        ]);

        for (const owner of getLegendDefinitionViews(view, "tracks", "color")) {
            expect(liveViews.has(owner)).toBe(true);
        }
    });

    test("keeps shared axis initialized when the penultimate child moves last", async () => {
        const { view, api } = await createViewMutationAcidHarness({
            ...makeSharedGuideAcidSpec(),
            vconcat: [
                makeTrackSpec("trackA", "Track A"),
                makeTrackSpec("trackB", "Track B"),
                makeTrackSpec("trackC", "Track C"),
            ],
        });

        const beforeMoveAxisStates = getAxisDataStates(view, "bottom");
        expect(beforeMoveAxisStates).not.toContain("none");

        // Moving the second-last track to the end changes shared x-axis
        // ownership. The regenerated axis must be initialized immediately, not
        // only after a later insert/remove mutation refreshes chrome again.
        await api.move(api.get({ scope: [], view: "trackB" }), { index: 2 });

        expect(
            api
                .root()
                .children()
                .map((child) => child.name)
        ).toEqual(["trackA", "trackC", "trackB"]);
        expect(getAxisDataStates(view, "bottom")).toEqual(beforeMoveAxisStates);
    });

    test("restores inherited dataflow after inserting and removing an inherited track", async () => {
        const { view, api, context } = await createViewMutationAcidHarness(
            makeInheritedDataAcidSpec()
        );
        const baselineSnapshot = createMutationAcidSnapshot(view);
        const baselineIdentity = captureMutationAcidIdentities(view);
        const baselineDataSourceCount = context.dataFlow.dataSources.length;
        const baselineCollectorCount = countReadouts(context);
        const tracksView = getRequiredView(view, "tracks");

        // The inserted child has no local data declaration. It must inherit the
        // parent branch, including the parent formula transform, and then
        // dispose back to the baseline without reloading or duplicating sources.
        await api.transaction(async (views) => {
            const inserted = await views.insert(
                "root",
                makeInheritedTrackSpec("summary", "Summary"),
                { index: 1, scope: "summary" }
            );
            const insertedView = getRequiredView(view, "summary");

            expect(insertedView.dataParent).toBe(tracksView);
            expect(insertedView.getDataSource()).toBeUndefined();
            expect(
                getCollectorData(insertedView).map((datum) => datum.scaledValue)
            ).toEqual([4, 8]);

            await views.remove(inserted);
        });

        expect(createMutationAcidSnapshot(view)).toEqual(baselineSnapshot);
        expect(context.dataFlow.dataSources).toHaveLength(
            baselineDataSourceCount
        );
        expect(countReadouts(context)).toBe(baselineCollectorCount);

        const restoredIdentity = captureMutationAcidIdentities(view);
        expect(restoredIdentity.views).toHaveLength(
            baselineIdentity.views.length
        );
        for (const [index, restoredView] of restoredIdentity.views.entries()) {
            expect(restoredView).toBe(baselineIdentity.views[index]);
            expect(restoredIdentity.collectors[index]).toBe(
                baselineIdentity.collectors[index]
            );
        }
    });

    test("keeps scoped params independent and disposes inserted subscriptions", async () => {
        const { view, api } =
            await createViewMutationAcidHarness(makeParamAcidSpec());
        const tracksView = getRequiredView(view, "tracks");
        const baselineHierarchy = createMutationAcidSnapshot(view).hierarchy;
        let rootThresholdCalls = 0;
        const unsubscribeRoot = tracksView.paramRuntime.subscribe(
            "threshold",
            () => {
                rootThresholdCalls += 1;
            }
        );

        try {
            /** @type {import("./view.js").default | undefined} */
            let insertedView;
            let expandedThresholdCalls = 0;

            // The inserted branch reuses the ancestor parameter name in its
            // own scope. Updating either scope must not cross-write the other,
            // and the inserted expression subscription must be disposed with
            // the removed branch.
            await api.transaction(async (views) => {
                const inserted = await views.insert(
                    "root",
                    makeScopedParamTrackSpec("scopedTrack", "Scoped", 7),
                    { scope: "sampleA" }
                );
                insertedView = getRequiredView(view, "scopedTrack");
                insertedView.paramRuntime.subscribe("expandedThreshold", () => {
                    expandedThresholdCalls += 1;
                });

                expect(
                    api.get({ scope: ["sampleA"], view: "scopedTrack" })
                ).toBe(inserted);
                expect(insertedView.paramRuntime.findValue("threshold")).toBe(
                    7
                );
                expect(
                    insertedView.paramRuntime.findValue("expandedThreshold")
                ).toBe(8);

                tracksView.paramRuntime.setValue("threshold", 4);
                await tracksView.paramRuntime.whenPropagated();

                expect(rootThresholdCalls).toBe(1);
                expect(insertedView.paramRuntime.findValue("threshold")).toBe(
                    7
                );

                insertedView.paramRuntime.setValue("threshold", 9);
                await insertedView.paramRuntime.whenPropagated();

                expect(
                    insertedView.paramRuntime.findValue("expandedThreshold")
                ).toBe(10);
                expect(expandedThresholdCalls).toBe(1);
                expect(tracksView.paramRuntime.findValue("threshold")).toBe(4);

                tracksView.paramRuntime.setValue("threshold", 3);
                await tracksView.paramRuntime.whenPropagated();
                await views.remove(inserted);
            });

            expect(insertedView?.paramRuntime.getValue("threshold")).toBe(
                undefined
            );

            tracksView.paramRuntime.setValue("threshold", 5);
            await tracksView.paramRuntime.whenPropagated();

            expect(rootThresholdCalls).toBe(3);
            expect(expandedThresholdCalls).toBe(1);

            tracksView.paramRuntime.setValue("threshold", 3);
            await tracksView.paramRuntime.whenPropagated();

            expect(rootThresholdCalls).toBe(4);
            expect(createMutationAcidSnapshot(view).hierarchy).toEqual(
                baselineHierarchy
            );
        } finally {
            unsubscribeRoot();
        }
    });

    test("inserts the same spec object multiple times using independent scopes", async () => {
        const { view, api, context } = await createViewMutationAcidHarness(
            makeEmptyTracksSpec()
        );
        const baselineSnapshot = createMutationAcidSnapshot(view);
        const baselineDataSourceCount = context.dataFlow.dataSources.length;
        const baselineCollectorCount = countReadouts(context);
        const reusableSpec = makeTrackSpec("reusedTrack", "Reusable");
        const originalReusableSpec = structuredClone(reusableSpec);

        // Public insertion must clone the caller's spec. Scopes make the two
        // otherwise identical view names independently addressable.
        const first = await api.insert("root", reusableSpec, {
            scope: "sampleA",
        });
        const second = await api.insert("root", reusableSpec, {
            scope: "sampleB",
        });

        expect(reusableSpec).toEqual(originalReusableSpec);
        expect(first).not.toBe(second);
        expect(first.selector).toEqual({
            scope: ["sampleA"],
            view: "reusedTrack",
        });
        expect(second.selector).toEqual({
            scope: ["sampleB"],
            view: "reusedTrack",
        });
        expect(api.get({ scope: ["sampleA"], view: "reusedTrack" })).toBe(
            first
        );
        expect(api.get({ scope: ["sampleB"], view: "reusedTrack" })).toBe(
            second
        );

        await api.remove(first);

        expect(first.isAlive()).toBe(false);
        expect(second.isAlive()).toBe(true);
        expect(
            api.resolve({ scope: ["sampleA"], view: "reusedTrack" })
        ).toBeUndefined();
        expect(countCollectorRows(getRequiredView(view, "reusedTrack"))).toBe(
            2
        );

        await api.remove(second);

        expect(createMutationAcidSnapshot(view)).toEqual(baselineSnapshot);
        expect(context.dataFlow.dataSources).toHaveLength(
            baselineDataSourceCount
        );
        expect(countReadouts(context)).toBe(baselineCollectorCount);
    });

    test("restores nested container mutations without disturbing sibling branches", async () => {
        const { view, api } = await createViewMutationAcidHarness(
            makeNestedContainerAcidSpec()
        );
        const baselineSnapshot = createMutationAcidSnapshot(view);
        const overviewView = getRequiredView(view, "overview");
        const overviewTrackView = getRequiredView(view, "overviewTrack");
        const overviewTrackCollector = overviewTrackView.getDataReadout();

        // Mutating an inner concat should use that concat's child list and
        // guide/data lifecycle without touching sibling branches.
        await api.transaction(async (views) => {
            const tracks = views.get({ scope: [], view: "tracks" });
            const trackB = views.get({ scope: [], view: "trackB" });
            const inserted = await views.insert(
                tracks,
                makeTrackSpec("trackC", "Track C"),
                { index: 1, scope: "trackC" }
            );

            await views.move(trackB, { index: 1 });
            await views.remove(inserted);
        });

        expect(getRequiredView(view, "overview")).toBe(overviewView);
        expect(getRequiredView(view, "overviewTrack")).toBe(overviewTrackView);
        expect(overviewTrackView.getDataReadout()).toBe(overviewTrackCollector);
        expect(createMutationAcidSnapshot(view)).toEqual(baselineSnapshot);
    });

    test("batches multi-step transactions into one layout reflow", async () => {
        const requestLayoutReflow = vi.fn();
        const { view, api, context } = await createViewMutationAcidHarness(
            makeEmptyTracksSpec(),
            { contextOptions: { requestLayoutReflow } }
        );

        requestLayoutReflow.mockClear();

        /** @type {import("../data/sources/dataSource.js").default | undefined} */
        let removedDataSource;
        /** @type {import("../data/dataReadout.js").DataReadout | undefined} */
        let removedCollector;
        /** @type {import("../types/embedApi.js").ViewHandle | undefined} */
        let removedHandle;

        // Multiple child operations should publish one final layout reflow
        // after the outer transaction, while still cleaning up the branch that
        // was inserted and removed inside the same batch.
        await api.transaction(async (views) => {
            await views.insert("root", makeTrackSpec("trackA", "Track A"));
            removedHandle = await views.insert(
                "root",
                makeTrackSpec("trackB", "Track B")
            );
            const trackC = await views.insert(
                "root",
                makeTrackSpec("trackC", "Track C")
            );
            const removedView = getRequiredView(view, "trackB");
            removedDataSource = removedView.getDataSource();
            removedCollector = removedView.getDataReadout();

            await views.move(trackC, { index: 0 });
            await views.remove(removedHandle);

            expect(requestLayoutReflow).not.toHaveBeenCalled();
        });

        expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
        expect(removedHandle?.isAlive()).toBe(false);
        expect(context.dataFlow.dataSources).not.toContain(removedDataSource);
        expect(
            view.getDescendants().map((child) => child.getDataReadout())
        ).not.toContain(removedCollector);
        expect(
            api
                .root()
                .children()
                .map((child) => child.name)
        ).toEqual(["trackC", "trackA"]);
        expect(countCollectorRows(getRequiredView(view, "trackA"))).toBe(2);
        expect(countCollectorRows(getRequiredView(view, "trackC"))).toBe(2);
    });

    test("rolls back failed insertion without leaving partial lifecycle state", async () => {
        const requestLayoutReflow = vi.fn();
        const { view, api, context } = await createViewMutationAcidHarness(
            makeEmptyTracksSpec(),
            { contextOptions: { requestLayoutReflow } }
        );
        const baselineSnapshot = createMutationAcidSnapshot(view);
        const baselineDataSourceCount = context.dataFlow.dataSources.length;
        const baselineCollectorCount = countReadouts(context);

        requestLayoutReflow.mockClear();

        // The child is structurally inserted before data initialization fails.
        // Rollback must remove the spec, view, dataflow branch, and pending
        // layout work as if the public insert never happened.
        await expect(
            api.insert("root", {
                name: "badTrack",
                mark: "point",
                encoding: {
                    x: { field: "x", type: "quantitative" },
                },
            })
        ).rejects.toThrow(/data source/i);

        expect(requestLayoutReflow).not.toHaveBeenCalled();
        expect(api.root().children()).toEqual([]);
        expect(api.resolve({ scope: [], view: "badTrack" })).toBeUndefined();
        expect(context.dataFlow.dataSources).toHaveLength(
            baselineDataSourceCount
        );
        expect(countReadouts(context)).toBe(baselineCollectorCount);
        expect(createMutationAcidSnapshot(view)).toEqual(baselineSnapshot);
    });

    test("updates layout bounds and listeners after moving a child", async () => {
        /** @type {Set<(message: import("./view.js").BroadcastMessage) => void>} */
        const layoutListeners = new Set();
        /** @type {import("./view.js").default | undefined} */
        let viewRoot;
        const requestLayoutReflow = vi.fn(() => {
            if (viewRoot) {
                createMutationAcidSnapshot(viewRoot);
                for (const listener of layoutListeners) {
                    listener({ type: "layoutComputed" });
                }
            }
        });
        const { view, api } = await createViewMutationAcidHarness(
            makeMoveFreshnessAcidSpec(),
            {
                contextOptions: {
                    requestLayoutReflow,
                    addBroadcastListener: (type, listener) => {
                        if (type === "layoutComputed") {
                            layoutListeners.add(listener);
                        }
                    },
                    removeBroadcastListener: (type, listener) => {
                        if (type === "layoutComputed") {
                            layoutListeners.delete(listener);
                        }
                    },
                },
            }
        );
        viewRoot = view;
        createMutationAcidSnapshot(view);
        requestLayoutReflow.mockClear();

        const trackC = api.get({ scope: [], view: "trackC" });
        const beforeMove = api.getLayoutBounds(trackC);
        let layoutEvents = 0;
        const unsubscribe = api.subscribeToLayout(() => {
            layoutEvents += 1;
        });

        try {
            // Moving an existing view should synchronously request a fresh
            // layout and make overlay-style callers see the new bounds.
            await api.move(trackC, { index: 0 });

            const afterMove = api.getLayoutBounds(trackC);
            expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
            expect(layoutEvents).toBe(1);
            expect(afterMove?.y).not.toBe(beforeMove?.y);
            expect(
                api
                    .root()
                    .children()
                    .map((child) => child.name)
            ).toEqual(["trackC", "trackA", "trackB"]);
        } finally {
            unsubscribe();
        }
    });

    test("addresses an authored unit inside an implicit mutable root", async () => {
        const { api, context } = await createViewMutationAcidHarness(
            makeTrackSpec("authoredTrack", "Authored track"),
            { contextOptions: { viewFactoryOptions: { wrapRoot: true } } }
        );
        const baselineDataSourceCount = context.dataFlow.dataSources.length;
        const baselineCollectorCount = countReadouts(context);
        const root = api.root();
        const authored = api.get({ scope: [], view: "authoredTrack" });

        // Root-unit specs are wrapped in an implicit container for chrome.
        // Mutations should target that layout tree while selectors still find
        // the authored unit view inside it.
        expect(root.type).toBe("concat");
        expect(root.name).toBe("implicitRoot");
        expect(root.children()).toEqual([authored]);
        expect(authored.type).toBe("unit");
        expect(authored.parent()).toBe(root);

        const inserted = await api.insert(
            root,
            makeTrackSpec("summary", "Summary"),
            { scope: "summary" }
        );

        expect(api.root().children()).toEqual([authored, inserted]);
        expect(api.get({ scope: ["summary"], view: "summary" })).toBe(inserted);

        await api.remove(inserted);

        expect(api.root().children()).toEqual([authored]);
        expect(context.dataFlow.dataSources).toHaveLength(
            baselineDataSourceCount
        );
        expect(countReadouts(context)).toBe(baselineCollectorCount);
    });

    test("fails fast for duplicate names outside explicit scopes", async () => {
        const { api } = await createViewMutationAcidHarness(
            makeEmptyTracksSpec()
        );

        const first = await api.insert(
            "root",
            makeTrackSpec("duplicateTrack", "First duplicate"),
            { scope: "first" }
        );
        const second = await api.insert(
            "root",
            makeTrackSpec("duplicateTrack", "Second duplicate"),
            { scope: "second" }
        );

        expect(api.get({ scope: ["first"], view: "duplicateTrack" })).toBe(
            first
        );
        expect(api.get({ scope: ["second"], view: "duplicateTrack" })).toBe(
            second
        );
        expect(() =>
            api.resolve({ scope: [], view: "duplicateTrack" })
        ).toThrow(/ambiguous/i);

        await api.remove(first);

        expect(api.get({ scope: [], view: "duplicateTrack" })).toBe(second);
        expect(
            api.resolve({ scope: ["first"], view: "duplicateTrack" })
        ).toBeUndefined();
    });

    test("updates named data after removing an inserted named-data track", async () => {
        const { view, api, context } = await createViewMutationAcidHarness(
            makeNamedDataAcidSpec(),
            {
                contextOptions: {
                    getNamedDataFromProvider: () => [
                        { pos: 1, value: 2, group: "a" },
                    ],
                },
            }
        );
        const namedSource = context.dataFlow.findNamedDataSource("dynamicData");
        if (!namedSource) {
            throw new Error("Expected named data source.");
        }

        const trackAView = getRequiredView(view, "trackA");
        const inserted = await api.insert(
            "root",
            makeNamedDataTrackSpec("trackB", "Track B", "dynamicData"),
            { scope: "trackB" }
        );
        const trackBView = getRequiredView(view, "trackB");
        const trackBCollector = trackBView.getDataReadout();

        // Both tracks share one named data source. Removing the inserted track
        // must dispose only its collector branch, leaving later named-data
        // updates connected to the original track.
        namedSource.dataSource.updateDynamicData([
            { pos: 1, value: 3, group: "a" },
            { pos: 2, value: 5, group: "b" },
        ]);

        expect(countCollectorRows(trackAView)).toBe(2);
        expect(countCollectorRows(trackBView)).toBe(2);

        await api.remove(inserted);

        namedSource.dataSource.updateDynamicData([
            { pos: 3, value: 8, group: "c" },
        ]);

        expect(countCollectorRows(trackAView)).toBe(1);
        expect(
            view.getDescendants().map((child) => child.getDataReadout())
        ).not.toContain(trackBCollector);
        expect(
            api.resolve({ scope: ["trackB"], view: "trackB" })
        ).toBeUndefined();
    });

    test("marks nested parent and descendant handles stale after subtree removal", async () => {
        const { api } = await createViewMutationAcidHarness(
            makeNestedContainerAcidSpec()
        );
        const overview = api.get({ scope: [], view: "overview" });
        const tracks = api.get({ scope: [], view: "tracks" });
        const trackA = api.get({ scope: [], view: "trackA" });
        const trackB = api.get({ scope: [], view: "trackB" });

        await api.remove(tracks);

        for (const handle of [tracks, trackA, trackB]) {
            expect(handle.isAlive()).toBe(false);
            expect(handle.parent()).toBeUndefined();
            expect(handle.children()).toEqual([]);
            expect(api.resolve(handle)).toBeUndefined();
            expect(() => api.get(handle)).toThrow(/stale/i);
            expect(api.getLayoutBounds(handle)).toBeUndefined();
            await expect(api.move(handle, { index: 0 })).rejects.toMatchObject({
                code: "staleHandle",
            });
            await expect(api.remove(handle)).rejects.toMatchObject({
                code: "staleHandle",
            });
        }

        expect(overview.isAlive()).toBe(true);
        expect(api.root().children()).toEqual([overview]);
    });
});

/**
 * @param {Promise<TrackDatum[]>[]} loadPlans
 * @param {DataSource[]} loadCalls
 */
function registerControlledAsyncSource(loadPlans, loadCalls) {
    class ControlledAsyncSource extends DataSource {
        /**
         * @param {{ sourceId: string }} params
         * @param {import("./view.js").default} view
         */
        constructor(params, view) {
            super(view);
            this.params = params;
        }

        get identifier() {
            return this.params.sourceId;
        }

        async load() {
            loadCalls.push(this);
            const data = await loadPlans.shift();
            this.reset();
            this.beginBatch({ type: "file" });

            // Propagate rows through the real dataflow path so the tests cover
            // collector wiring, not just source registration.
            for (const datum of data ?? []) {
                this.appendRow(datum);
            }

            this.complete();
        }
    }

    return registerLazyDataSource(
        /** @param {{type: string}} params @returns {params is {type: "acidAsync", sourceId: string}} */
        (params) =>
            params.type === "acidAsync" &&
            "sourceId" in params &&
            typeof params.sourceId === "string",
        ControlledAsyncSource
    );
}

/**
 * @param {import("./view.js").default} viewRoot
 * @param {string} viewName
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 * @returns {string[]}
 */
function getScaleMemberNames(viewRoot, viewName, channel) {
    const resolution = getRequiredView(viewRoot, viewName).resolutions.scale[
        channel
    ];
    if (!resolution) {
        throw new Error("Expected scale resolution for channel: " + channel);
    }

    return resolution.getOrderedMembers().map((member) => member.view.name);
}

/**
 * @param {import("./view.js").default} viewRoot
 * @param {string} viewName
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 * @returns {string[]}
 */
function getLegendDefinitionNames(viewRoot, viewName, channel) {
    return getLegendDefinitionViews(viewRoot, viewName, channel).map(
        (view) => view.name
    );
}

/**
 * @param {import("./view.js").default} viewRoot
 * @param {string} viewName
 * @param {import("../spec/channel.js").ChannelWithScale} channel
 * @returns {import("./view.js").default[]}
 */
function getLegendDefinitionViews(viewRoot, viewName, channel) {
    const resolution = getRequiredView(viewRoot, viewName).resolutions.legend[
        channel
    ];
    if (!resolution) {
        throw new Error("Expected legend resolution for channel: " + channel);
    }

    return resolution.getLegendDefs().map((definition) => definition.view);
}

/**
 * @param {import("./view.js").default} viewRoot
 * @param {import("../spec/axis.js").AxisOrient} orient
 * @returns {string[]}
 */
function getAxisDataStates(viewRoot, orient) {
    const axisView = viewRoot
        .getDescendants()
        .find(
            (view) =>
                view instanceof AxisView && view.axisProps.orient === orient
        );

    if (!axisView) {
        throw new Error("Expected shared axis with orient: " + orient);
    }

    return axisView
        .getDescendants()
        .map((view) => view.getDataInitializationState());
}

/**
 * @param {import("./view.js").default} view
 * @returns {import("../data/dataReadout.js").Datum[]}
 */
function getCollectorData(view) {
    const collector = view.getDataReadout();
    if (!collector) {
        throw new Error("Expected view to have a collector.");
    }

    return Array.from(collector.getData());
}

/** @param {import("../types/viewContext.js").default} context */
function countReadouts(context) {
    return Array.from(
        context.columnarBinding
            .debugNodes()
            .filter((node) => node.kind === "collector")
    ).length;
}
