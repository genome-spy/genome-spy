import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test, vi } from "vitest";

import { registerLazyDataSource } from "../data/sources/dataSourceFactory.js";
import IntervalUrlSource from "../data/sources/lazy/intervalUrlSource.js";
import { createViewMutationApi } from "../view/viewMutationApi.js";
import GenomeSpy from "../genomeSpyBase.js";
import Animator from "../utils/animator.js";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import { getRequiredScaleResolution } from "./scaleResolutionTestUtils.js";
import ColumnarReadout from "../data/columnarReadout.js";
import {
    awaitSubtreeLazyReady,
    isSubtreeLazyReady,
} from "../view/dataReadiness.js";

/**
 * @typedef {import("../data/sources/inlineSource.js").default} InlineSource
 * @typedef {import("../view/concatView.js").default} ConcatView
 */

/** @type {(() => void)[]} */
let disposers = [];

afterEach(() => {
    for (const dispose of disposers.reverse()) {
        dispose();
    }
    disposers = [];
    vi.useRealTimers();
    vi.restoreAllMocks();
});

/**
 * Real lazy publication with test-controlled completion order, without timers
 * or remote data. The inherited startup load still emits its dummy completion.
 */
/** @extends {IntervalUrlSource<object, import("../data/dataReadout.js").Datum[][]>} */
class ControlledSource extends IntervalUrlSource {
    /**
     * @param {object} params
     * @param {import("../view/view.js").default} view
     */
    constructor(params, view) {
        super(view, "x");
        this.params = { url: "test", debounce: 0, debounceMode: "domain" };
        this.setupUrlLoading({
            loadModules: async () => /** @type {undefined} */ (undefined),
            createHandle: async () => /** @type {object} */ ({}),
        });
    }

    onDomainChanged() {
        // The test decides when data for a requested interval arrive.
    }

    /**
     * @param {import("../data/dataReadout.js").Datum[]} rows
     * @param {number[]} interval
     */
    publish(rows, interval) {
        this.publishData([rows], interval);
    }
}

function registerControlledSource() {
    disposers.push(
        registerLazyDataSource(
            /** @returns {params is {type: "lifecycleTest"}} */
            (params) => params.type === "lifecycleTest",
            ControlledSource
        )
    );
}

/**
 * @param {string} path
 * @returns {import("../spec/root.js").RootSpec}
 */
function readExample(path) {
    return JSON.parse(
        readFileSync(
            new URL("../../../../examples/" + path, import.meta.url),
            "utf8"
        )
    );
}

/** @param {import("../spec/root.js").RootSpec} spec */
async function createExample(spec) {
    const { view } = await createHeadlessEngine(spec);
    disposers.push(() => view.disposeSubtree());
    return view;
}

describe("example scale-domain lifecycle contracts", () => {
    test("two-way linked animation publishes every frame without querying contributors", async () => {
        const animator = new Animator(() => undefined);
        vi.spyOn(animator, "requestRender").mockImplementation(() => undefined);
        const { view } = await createHeadlessEngine(
            readExample("core/selection/interval_linked_domain_two_way.json"),
            { contextOptions: { animator } }
        );
        disposers.push(() => {
            view.disposeSubtree();
            animator.finalize();
        });
        const detail = /** @type {ConcatView} */ (view).children[1];
        const x = getRequiredScaleResolution(detail, "x");
        const query = vi.spyOn(
            /** @type {import("../view/unitView.js").default} */ (
                detail
            ).getDataReadout(),
            "getDomain"
        );
        // Chrome observers still check their own visibility. Domain contribution
        // topology must not be rediscovered from the data member on each frame.
        const topologyReads = [
            vi.spyOn(detail, "isConfiguredVisible"),
            vi.spyOn(detail, "getScaleResolution"),
        ];
        /** @type {number[][]} */
        const published = [];
        x.addEventListener("domain", () => {
            const domain = x.getDomain();
            expect(view.paramRuntime.getValue("brush").intervals.x).toEqual(
                domain
            );
            expect(x.scale.domain()).toEqual(domain);
            published.push(domain);
        });
        const promise = x.zoomTo([20, 40], 500);
        const start = performance.now();
        for (const elapsed of [100, 200, 300, 600]) {
            // Parameter transactions must not turn the owner's frame echo into
            // an external brush update that cancels the remaining animation.
            view.paramRuntime.runInTransaction(() => {
                animator.transitions
                    .splice(0)
                    .forEach((frame) => frame(start + elapsed));
            });
        }
        await promise;
        expect(published.length).toBeGreaterThan(2);
        expect(x.getDomain()).toEqual([20, 40]);
        expect(query).not.toHaveBeenCalled();
        expect(topologyReads[0]).not.toHaveBeenCalled();
        // The generated axis may resolve its host scale once on activation.
        expect(topologyReads[1].mock.calls.length).toBeLessThanOrEqual(1);
        for (const read of topologyReads) read.mockRestore();

        let replaced = false;
        const unsubscribe = view.paramRuntime.subscribe("brush", () => {
            if (!replaced) {
                replaced = true;
                view.paramRuntime.setValue("brush", {
                    type: "interval",
                    intervals: { x: [60, 80] },
                });
            }
        });
        disposers.push(unsubscribe);
        const interrupted = x.zoomTo([30, 50], 500);
        animator.transitions
            .splice(0)
            .forEach((frame) => frame(performance.now() + 200));
        animator.transitions
            .splice(0)
            .forEach((frame) => frame(performance.now() + 1000));
        await interrupted;
        expect(x.getDomain()).toEqual([60, 80]);
        expect(published.at(-1)).toEqual([60, 80]);
    });

    test.each([false, true])(
        "zoomable expression domains retain the domainTransition=%s contract",
        async (domainTransition) => {
            const view = await createExample({
                params: [{ name: "upper", value: 10 }],
                data: { values: [{ x: 0 }] },
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: {
                            zoom: true,
                            domain: { expr: "[0, upper]" },
                            domainTransition,
                        },
                    },
                },
            });
            const x = getRequiredScaleResolution(view, "x");
            await x.zoomTo([2, 4]);
            view.paramRuntime.setValue("upper", 20);
            await view.paramRuntime.whenPropagated();
            expect(x.getDomain()).toEqual(domainTransition ? [2, 4] : [0, 20]);
        }
    );

    test("direct index setters use physical normalization and reset converts authored bounds once", async () => {
        const view = await createExample({
            data: { values: [{ x: 0 }, { x: 99 }] },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "index",
                    scale: {
                        domain: [10, 19],
                        zoom: { extent: "data" },
                    },
                },
            },
        });
        const x = getRequiredScaleResolution(view, "x");
        const physical = x.scale.copy();
        for (const domain of [
            [30, 20],
            [2, 2.1],
            [40, 51],
        ]) {
            physical.domain(domain);
            expect(x.scale.domain(domain)).toBe(x.scale);
            expect(x.getDomain()).toEqual(physical.domain());
            expect(x.scale.domain()).toEqual(physical.domain());
        }
        x.resetZoom();
        expect(x.getDomain()).toEqual([10, 20]);
        expect(x.zoomExtent).toEqual([0, 100]);
    });

    test("reset uses the raw configured target at startup and after an expression update", async () => {
        const view = await createExample({
            params: [{ name: "end", value: 8.7 }],
            data: { values: [{ x: 4 }] },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: {
                        domain: [3.2, { expr: "end" }],
                        nice: true,
                        zero: true,
                        zoom: true,
                    },
                },
            },
        });
        const x = getRequiredScaleResolution(view, "x");
        expect(x.getDomain()).toEqual([0, 9]);
        await x.zoomTo([4, 5]);
        x.resetZoom();
        expect(x.getDomain()).toEqual([3.2, 8.7]);

        view.paramRuntime.setValue("end", 12.8);
        await view.paramRuntime.whenPropagated();
        await x.zoomTo([4, 5]);
        x.resetZoom();
        expect(x.getDomain()).toEqual([3.2, 12.8]);
    });

    test("ready-empty shared input ends initial loading so later updates animate", async () => {
        registerControlledSource();
        const animator = new Animator(() => undefined);
        // Use real interpolation and advance its queued frames deterministically.
        vi.spyOn(animator, "requestRender").mockImplementation(() => undefined);
        const { view } = await createHeadlessEngine(
            {
                scales: { x: { domain: [0, 10] } },
                layer: [0, 1].map(() => ({
                    data: {
                        lazy: /** @type {any} */ ({ type: "lifecycleTest" }),
                    },
                    mark: "point",
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                        y: { field: "score", type: "quantitative" },
                    },
                })),
            },
            { contextOptions: { animator } }
        );
        disposers.push(() => {
            view.disposeSubtree();
            animator.finalize();
        });
        view.getDescendants().forEach((v) => v.onBeforeRender());
        const sources = view.context.dataFlow.dataSources.filter(
            (source) => source instanceof ControlledSource
        );
        const y = getRequiredScaleResolution(view, "y");
        sources[0].publish([{ x: 0, score: 4 }], [0, 10]);
        expect(y.getDomain()).toEqual([0, 4]);
        expect(animator.transitions).toHaveLength(0);
        sources[1].publish([], [0, 10]);
        expect(y.getDomain()).toEqual([0, 4]);
        expect(animator.transitions).toHaveLength(0);

        sources[0].publish([{ x: 0, score: 8 }], [0, 10]);
        expect(y.getDomain()).toEqual([0, 4]);
        const start = performance.now();
        const upperBounds = new Set();
        for (const elapsed of [0, 125, 250, 375, 600]) {
            animator.transitions
                .splice(0)
                .forEach((callback) => callback(start + elapsed));
            upperBounds.add(y.getDomain()[1]);
        }
        expect(upperBounds.size).toBeGreaterThan(2);
        expect(y.getDomain()).toEqual([0, 8]);
    });

    test("inherited Dynseq lookup gates its output but not an inline baseline sibling", async () => {
        registerControlledSource();
        const view = await createExample({
            data: { values: [{ x: 0 }, { x: 1 }] },
            transform: [
                {
                    type: "coordinateLookup",
                    from: {
                        data: {
                            lazy: /** @type {any} */ ({
                                type: "lifecycleTest",
                            }),
                        },
                    },
                    key: "x",
                    values: ["score"],
                },
                { type: "filter", expr: "isValid(datum.score)" },
            ],
            scales: { x: { domain: [0, 1] } },
            layer: [
                {
                    mark: "point",
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                        y: { field: "score", type: "quantitative" },
                    },
                },
                {
                    data: { values: [{}] },
                    mark: "rule",
                    encoding: { y: { datum: 0, type: "quantitative" } },
                },
            ],
        });
        const [track, baseline] =
            /** @type {import("../view/layerView.js").default} */ (view)
                .children;
        const source = view.context.dataFlow.dataSources.find(
            (source) => source instanceof ControlledSource
        );
        const output = track.getDataReadout();
        if (!(output instanceof ColumnarReadout))
            throw new Error("Expected a columnar readout.");
        expect(output.isPublicationReady()).toBe(false);
        const subscribe = output.observeOutcome.bind(output);
        const unsubscribed = vi.fn();
        vi.spyOn(output, "observeOutcome").mockImplementation((listener) => {
            const unsubscribe = subscribe(listener);
            return () => {
                unsubscribed();
                return unsubscribe();
            };
        });
        expect(isSubtreeLazyReady(track, { x: [0, 1] })).toBe(false);
        expect(isSubtreeLazyReady(baseline, { x: [0, 1] })).toBe(true);

        const wait = awaitSubtreeLazyReady(view.context, track, { x: [0, 1] });
        // Exercise the embed/screenshot wait's windowed-source view filter
        // without constructing a renderer or DOM surface.
        const engine = Object.create(GenomeSpy.prototype);
        engine.viewRoot = view;
        const screenshotWait = engine.awaitVisibleLazyData();
        const screenshotReady = vi.fn();
        screenshotWait.then(screenshotReady);
        await Promise.resolve();
        expect(screenshotReady).not.toHaveBeenCalled();
        source.publish([], [0, 1]);
        await wait;
        await screenshotWait;
        expect(output.isPublicationReady()).toBe(true);
        expect(Array.from(output.getData())).toEqual([]);
        expect(unsubscribed).toHaveBeenCalledTimes(2);

        // A new requested interval needs coverage without undoing publication.
        expect(output.isPublicationReady()).toBe(true);
        expect(isSubtreeLazyReady(track, { x: [0, 5] })).toBe(false);
        const controller = new AbortController();
        const laterWait = awaitSubtreeLazyReady(
            view.context,
            track,
            { x: [0, 5] },
            controller.signal
        );
        controller.abort();
        await expect(laterWait).rejects.toThrow("aborted");
        expect(unsubscribed).toHaveBeenCalledTimes(3);

        source.publish([{ x: 0, score: 6 }], [0, 5]);
        await view.paramRuntime.whenPropagated();
        expect(isSubtreeLazyReady(track, { x: [0, 5] })).toBe(true);
        expect(getRequiredScaleResolution(track, "y").getDomain()).toEqual([
            0, 6,
        ]);
    });

    test("distinguishes a pending coordinate lookup from a ready-empty result", async () => {
        registerControlledSource();
        // Dynseq's primary sequence can finish before its BigWig lookup. A
        // completed collector alone cannot establish side-input readiness.
        const view = await createExample({
            data: { values: [{ x: 0 }, { x: 1 }] },
            transform: [
                {
                    type: "coordinateLookup",
                    from: {
                        data: {
                            lazy: /** @type {any} */ ({
                                type: "lifecycleTest",
                            }),
                        },
                    },
                    key: "x",
                    values: ["score"],
                },
                { type: "filter", expr: "isValid(datum.score)" },
            ],
            mark: "rule",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 1] },
                },
                y: { datum: 0, type: "quantitative" },
                y2: { field: "score" },
            },
        });
        const source = view.context.dataFlow.dataSources.find(
            (source) => source instanceof ControlledSource
        );
        const collector = view.getDataReadout();
        expect(collector.isPublicationReady()).toBe(false);
        expect(collector.getItemCount()).toBe(0);
        expect(source.isDataReadyForDomain({ x: [0, 1] })).toBe(false);

        source.publish([], [0, 1]);
        expect(collector.isPublicationReady()).toBe(true);
        expect([...collector.getData()]).toEqual([]);
        expect(source.isDataReadyForDomain({ x: [0, 1] })).toBe(true);

        source.publish([{ x: 0, score: 6 }], [0, 1]);
        await view.paramRuntime.whenPropagated();
        expect(getRequiredScaleResolution(view, "y").getDomain()).toEqual([
            0, 6,
        ]);
    });

    test("MSA-style shared index scales keep reset bounds separate from changing data extent", async () => {
        registerControlledSource();
        // msa.json starts with this configured interval and a full-data zoom
        // extent. Separate sources let us deliver shared contributors in order.
        const view = await createExample({
            scales: { x: { domain: [190, 230], zoom: { extent: "data" } } },
            resolve: { scale: { x: "shared" } },
            vconcat: [0, 1].map(() => ({
                data: { lazy: /** @type {any} */ ({ type: "lifecycleTest" }) },
                mark: "point",
                encoding: { x: { field: "pos", type: "index" } },
            })),
        });
        const sources = view.context.dataFlow.dataSources.filter(
            (source) => source instanceof ControlledSource
        );
        const x = getRequiredScaleResolution(view, "x");
        expect(x.getDomain()).toEqual([190, 231]);

        sources[0].publish([{ pos: 190 }, { pos: 230 }], [190, 231]);
        sources[1].publish([{ pos: 0 }, { pos: 399 }], [0, 400]);
        expect(x.getDomain()).toEqual([190, 231]);
        expect(x.zoomExtent).toEqual([0, 400]);

        await x.zoomTo([200, 210]);
        sources[1].publish([{ pos: 0 }, { pos: 499 }], [0, 500]);
        expect(x.getDomain()).toEqual([200, 211]);
        expect(x.zoomExtent).toEqual([0, 500]);

        expect(x.resetZoom()).toBe(true);
        expect(x.getDomain()).toEqual([190, 231]);
        expect(x.zoomExtent).toEqual([0, 500]);
        expect(x.isZoomed()).toBe(false);
    });

    test("late shared data and an empty contributor cannot undo early navigation", async () => {
        registerControlledSource();
        const view = await createExample({
            scales: { x: { zoom: true } },
            resolve: { scale: { x: "shared" } },
            layer: [0, 1, 2].map(() => ({
                data: { lazy: /** @type {any} */ ({ type: "lifecycleTest" }) },
                mark: "point",
                encoding: { x: { field: "x", type: "quantitative" } },
            })),
        });
        const sources = view.context.dataFlow.dataSources.filter(
            (source) => source instanceof ControlledSource
        );
        const x = getRequiredScaleResolution(view, "x");
        sources[0].publish([{ x: 0 }, { x: 10 }], [0, 10]);
        await x.zoomTo([2, 4]);

        const notified = vi.fn();
        x.addEventListener("domain", notified);
        sources[1].publish([{ x: 0 }, { x: 30 }], [0, 30]);
        sources[2].publish([], [0, 30]);
        expect(x.getDomain()).toEqual([2, 4]);
        expect(Array.from(x.getDataDomain())).toEqual([0, 30]);
        expect(x.zoomExtent).toEqual([0, 30]);
        expect(x.getZoomLevel()).toBe(15);
        for (const child of /** @type {import("../view/layerView.js").default} */ (
            view
        ).children) {
            expect(
                child.paramRuntime.createExpression("zoomLevel()")()
            ).toBeCloseTo(Math.sqrt(15));
        }
        expect(notified).not.toHaveBeenCalled();
    });

    test("initialized zoomable domains survive data refresh even without navigation", async () => {
        const view = await createExample({
            data: { values: [{ x: 0 }, { x: 10 }] },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative", scale: { zoom: true } },
            },
        });
        const x = getRequiredScaleResolution(view, "x");
        const source = /** @type {InlineSource} */ (view.getDataSource());
        const notified = vi.fn();
        x.addEventListener("domain", notified);

        source.updateDynamicData([{ x: 0 }, { x: 40 }]);
        expect(Array.from(x.getDataDomain())).toEqual([0, 40]);
        expect(x.getDomain()).toEqual([0, 10]);
        expect(notified).not.toHaveBeenCalled();
    });

    test("two-way linking preserves selection through data refresh and clears to the new fallback", async () => {
        const spec = readExample(
            "core/selection/interval_linked_domain_two_way.json"
        );
        // Keep the real overview/detail and push:outer structure. Inline data
        // makes a later data refresh controllable, and initial exercises clearing.
        spec.data = { values: [{ x: 0 }, { x: 50 }, { x: 100 }] };
        const detailSpec = /** @type {import("../spec/view.js").UnitSpec} */ (
            /** @type {import("../spec/view.js").VConcatSpec} */ (spec)
                .vconcat[1]
        );
        /** @type {import("../spec/channel.js").PositionFieldDef} */ (
            detailSpec.encoding.x
        ).scale.domain = { param: "brush", initial: [20, 40] };
        const view = /** @type {ConcatView} */ (await createExample(spec));
        const x = getRequiredScaleResolution(view.children[1], "x");
        const overview = getRequiredScaleResolution(view.children[0], "x");
        const source = /** @type {InlineSource} */ (view.getDataSource());

        expect(x.getDomain()).toEqual([20, 40]);
        await x.zoomTo([30, 50]);
        expect(view.paramRuntime.getValue("brush").intervals.x).toEqual([
            30, 50,
        ]);

        source.updateDynamicData([{ x: 0 }, { x: 100 }, { x: 200 }]);
        expect(x.getDomain()).toEqual([30, 50]);
        expect(overview.getDomain()).toEqual([0, 200]);

        view.paramRuntime.setValue("brush", {
            type: "interval",
            intervals: { x: null },
        });
        expect(x.getDomain()).toEqual([0, 200]);
        expect(view.paramRuntime.getValue("brush").intervals.x).toBeNull();
    });

    test("data published during an own brush echo updates fallback and loaded extent", async () => {
        const spec = readExample(
            "core/selection/interval_linked_domain_two_way.json"
        );
        spec.data = { values: [{ x: 0 }, { x: 100 }] };
        const detailSpec = /** @type {import("../spec/view.js").UnitSpec} */ (
            /** @type {import("../spec/view.js").VConcatSpec} */ (spec)
                .vconcat[1]
        );
        /** @type {import("../spec/channel.js").ChannelDefWithScale} */ (
            detailSpec.encoding.x
        ).scale.zoom = { extent: "data" };
        const view = await createExample(spec);
        const detail = /** @type {ConcatView} */ (view).children[1];
        const x = getRequiredScaleResolution(detail, "x");
        const source =
            /** @type {import("../data/sources/inlineSource.js").default} */ (
                view.getDataSource()
            );
        let published = false;
        disposers.push(
            view.paramRuntime.subscribe("brush", () => {
                if (!published) {
                    published = true;
                    source.updateDynamicData([{ x: 0 }, { x: 200 }]);
                }
            })
        );
        await x.zoomTo([30, 50]);
        expect(x.getDomain()).toEqual([30, 50]);
        expect(x.zoomExtent).toEqual([0, 200]);
        view.paramRuntime.setValue("brush", {
            type: "interval",
            intervals: { x: null },
        });
        expect(x.getDomain()).toEqual([0, 200]);
    });

    test("viewport autoscaling debounces navigation and retains its last nonempty domain", async () => {
        const spec = readExample("docs/grammar/scale/viewport-autoscale.json");
        // Preserve the example's zoomable x and viewport-derived y, replacing
        // its large random signal with deterministic points and a genuine gap.
        spec.data = {
            values: [
                { x: 0, y: 2 },
                { x: 1, y: 8 },
                { x: 100, y: 20 },
            ],
        };
        delete spec.transform;
        const view = await createExample(spec);
        const x = getRequiredScaleResolution(view, "x");
        const y = getRequiredScaleResolution(view, "y");
        const notified = vi.fn();
        y.addEventListener("domain", notified);
        vi.useFakeTimers();

        await x.zoomTo([0, 2]);
        await vi.advanceTimersByTimeAsync(149);
        expect(y.getDomain()).toEqual([0, 20]);
        await vi.advanceTimersByTimeAsync(1);
        expect(y.getDomain()).toEqual([0, 8]);
        expect(notified).toHaveBeenCalledTimes(1);

        notified.mockClear();
        await x.zoomTo([30, 40]);
        await vi.advanceTimersByTimeAsync(150);
        expect(y.getDomain()).toEqual([0, 8]);
        expect(notified).not.toHaveBeenCalled();
        expect(x.getDomain()).toEqual([30, 40]);
    });
});

test("removing a busy worker releases a public wait on a shared remote source", async () => {
    registerControlledSource();
    const view = await createExample({
        data: { lazy: /** @type {any} */ ({ type: "lifecycleTest" }) },
        scales: { x: { domain: [0, 1] } },
        params: [{ name: "limit", value: 1 }],
        layer: [
            {
                mark: "point",
                encoding: { x: { field: "x", type: "quantitative" } },
            },
        ],
    });
    const source = view.context.dataFlow.dataSources.find(
        (s) => s instanceof ControlledSource
    );
    source.publish([{ x: 0 }], [0, 1]);
    const api = createViewMutationApi({ viewRoot: view });
    // Hold the second reply indefinitely. The shared source stays alive
    // and cannot signal the change in membership to the public wait.
    /** @type {()=>void} */
    let reply;
    view.context.dataflowWorkerFactory = () => {
        const worker = /** @type {Worker} */ (
            /** @type {unknown} */ ({
                terminate() {},
                postMessage() {
                    reply = () =>
                        worker.onmessage(
                            new MessageEvent("message", {
                                data: {
                                    outcome: {
                                        status: "selection",
                                        selections: [[undefined]],
                                    },
                                },
                            })
                        );
                },
            })
        );
        return worker;
    };
    const insertion = api.insert(api.root(), {
        name: "worker",
        execution: "worker",
        transform: [{ type: "filter", expr: "datum.x < limit" }],
        mark: "point",
    });
    await vi.waitFor(() => expect(reply).toBeDefined());
    reply();
    const child = await insertion;
    view.paramRuntime.setValue("limit", 2);
    view.paramRuntime.flushNow();
    const engine = Object.create(GenomeSpy.prototype);
    engine.viewRoot = view;
    const ready = vi.fn();
    const wait = engine.awaitVisibleLazyData().then(ready);
    await Promise.resolve();
    expect(ready).not.toHaveBeenCalled();
    await api.remove(child);
    await wait;
});
