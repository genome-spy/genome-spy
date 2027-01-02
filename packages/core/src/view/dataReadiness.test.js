import { afterEach, describe, expect, it, vi } from "vitest";
import LoadingStatusRegistry from "../genomeSpy/loadingStatusRegistry.js";
import { readoutForSource } from "../data/columnar/tests/sourceFixtures.js";
import { initializeColumnarViewData } from "../data/columnarViewBinding.js";
import DataSource from "../data/sources/dataSource.js";
import SingleAxisLazySource from "../data/sources/lazy/singleAxisLazySource.js";
import IntervalUrlSource from "../data/sources/lazy/intervalUrlSource.js";
import {
    awaitSubtreeLazyReady,
    buildReadinessRequest,
    isSubtreeLazyReady,
    isSubtreeReady,
} from "./dataReadiness.js";
import { createBroadcastingTestViewContext } from "./testUtils.js";
import { registerLazyDataSource } from "../data/sources/lazy/lazyDataSourceRegistry.js";

/**
 * @param {{ready?: boolean, completed?: boolean}} [options]
 */
function createReadySubtree(options = {}) {
    const ready = options.ready ?? true;
    const completed = options.completed ?? true;

    const dataSource = new (class extends DataSource {
        isDataReadyForDomain() {
            return ready;
        }
    })(/** @type {import("./view.js").default} */ (/** @type {any} */ ({})));

    const collector = readoutForSource(dataSource);
    if (completed) {
        dataSource.complete();
    }

    const unitView = {
        spec: { mark: "point" },
        isConfiguredVisible: () => true,
        getDataReadout: () => collector,
        context: {
            columnarBinding: { sourceDependencies: () => [dataSource] },
        },
    };

    return {
        subtreeRoot: /** @type {import("./view.js").default} */ (
            /** @type {any} */ ({
                getDescendants: () => [unitView],
            })
        ),
    };
}

/**
 * @param {{ready?: boolean, visible?: boolean, opacity?: number}} [options]
 */
function createLazySubtree(options = {}) {
    const ready = options.ready ?? true;
    const visible = options.visible ?? true;
    const opacity = { value: options.opacity ?? 1 };
    const readyState = { value: ready };
    /** @type {number[][]} */
    const requests = [];

    const unitView = /** @type {any} */ ({
        spec: { mark: "point" },
        context: {},
        isVisible: () => visible,
        getEffectiveOpacity: () => opacity.value,
        getScaleResolution: () => ({ getDomain: () => [0, 10] }),
    });
    const dataSource = new (class extends SingleAxisLazySource {
        constructor() {
            super(unitView, "x");
        }

        start() {
            this.publishData([], [0, 10]);
        }

        isDataReadyForDomain() {
            return readyState.value;
        }

        /** @param {number[]} domain */
        ensureDataForDomain(domain) {
            requests.push(domain);
        }
    })();

    const collector = readoutForSource(dataSource);
    dataSource.start();

    unitView.getDataReadout = () => collector;
    unitView.context.columnarBinding = {
        sourceDependencies: () => [dataSource],
    };

    return {
        subtreeRoot: /** @type {import("./view.js").default} */ (
            /** @type {any} */ ({
                /**
                 * @param {(view: import("./view.js").default) => void} visitor
                 */
                visit: (visitor) => visitor(unitView),
            })
        ),
        opacity,
        collector,
        dataSource,
        readyState,
        requests,
    };
}

/** @param {ReturnType<typeof createLazySubtree>[]} layers */
function combineLayers(...layers) {
    return /** @type {import("./view.js").default} */ ({
        visit(visitor) {
            for (const layer of layers) layer.subtreeRoot.visit(visitor);
        },
    });
}

function createContextStub() {
    /** @type {Set<(message: any) => void>} */
    const listeners = new Set();

    /** @type {Set<(message: any) => void>} */
    const frames = new Set();

    return {
        present: () => frames.forEach((fn) => fn({ type: "framePresented" })),
        /**
         * @param {string} type
         * @param {(message: any) => void} listener
         */
        addBroadcastListener: (type, listener) => {
            if (type === "subtreeDataReady") {
                listeners.add(listener);
            } else if (type === "framePresented") {
                frames.add(listener);
            }
        },
        /**
         * @param {string} type
         * @param {(message: any) => void} listener
         */
        removeBroadcastListener: (type, listener) => {
            if (type === "subtreeDataReady") {
                listeners.delete(listener);
            } else if (type === "framePresented") {
                frames.delete(listener);
            }
        },
        getListenerCount: () => listeners.size + frames.size,
        dataFlow: { loadingStatusRegistry: new LoadingStatusRegistry() },
    };
}

describe("dataReadiness", () => {
    it("cleans up subscriptions when a lazy request throws", async () => {
        const { subtreeRoot, collector, dataSource } = createLazySubtree({
            ready: false,
        });
        const stopped = vi.fn();
        vi.spyOn(collector, "observeOutcome").mockReturnValue(stopped);
        dataSource.ensureDataForDomain = () => {
            throw new Error("unavailable");
        };
        const context = createContextStub();
        await expect(
            awaitSubtreeLazyReady(/** @type {any} */ (context), subtreeRoot, {
                x: [0, 10],
            })
        ).rejects.toThrow("unavailable");
        expect(stopped).toHaveBeenCalledOnce();
        expect(context.getListenerCount()).toBe(0);
    });
    it("builds readiness requests from scale domains", () => {
        const view = /** @type {import("./view.js").default} */ (
            /** @type {any} */ ({
                /**
                 * @param {import("../spec/channel.js").PrimaryPositionalChannel} channel
                 */
                getScaleResolution: (channel) =>
                    channel === "x" ? { getDomain: () => [0, 10] } : undefined,
            })
        );

        expect(buildReadinessRequest(view, ["x"])).toEqual({ x: [0, 10] });
    });

    it("reports readiness when collectors are complete and data is ready", () => {
        const { subtreeRoot } = createReadySubtree();

        expect(isSubtreeReady(subtreeRoot, { x: [0, 10] })).toBe(true);
    });

    it("returns false when collectors are not complete", () => {
        const { subtreeRoot } = createReadySubtree({ completed: false });

        expect(isSubtreeReady(subtreeRoot, { x: [0, 10] })).toBe(false);
    });

    it("returns false when data is not ready for the requested domain", () => {
        const { subtreeRoot } = createReadySubtree({ ready: false });

        expect(isSubtreeReady(subtreeRoot, { x: [0, 10] })).toBe(false);
    });

    it("uses current domains when lazy readiness request is missing", () => {
        const { subtreeRoot, readyState } = createLazySubtree({ ready: false });

        expect(isSubtreeLazyReady(subtreeRoot, undefined)).toBe(false);

        readyState.value = true;
        expect(isSubtreeLazyReady(subtreeRoot, undefined)).toBe(true);
    });

    it("uses lazy source readiness for the requested domain", () => {
        const { subtreeRoot, readyState } = createLazySubtree({ ready: false });

        expect(isSubtreeLazyReady(subtreeRoot, { x: [0, 10] })).toBe(false);

        readyState.value = true;
        expect(isSubtreeLazyReady(subtreeRoot, { x: [0, 10] })).toBe(true);
    });

    it("ignores lazy views with zero effective opacity", () => {
        const { subtreeRoot } = createLazySubtree({
            ready: false,
            opacity: 0,
        });

        expect(isSubtreeLazyReady(subtreeRoot, undefined)).toBe(true);
    });

    it("stops waiting for a faded layer but still waits for visible data", async () => {
        const outgoing = createLazySubtree({ ready: false });
        const visible = createLazySubtree({ ready: false });
        const context = createContextStub();
        const root = combineLayers(outgoing, visible);
        const done = vi.fn();
        const wait = awaitSubtreeLazyReady(/** @type {any} */ (context), root, {
            x: [0, 10],
        }).then(done);

        outgoing.opacity.value = 0;
        context.present();
        await Promise.resolve();
        expect(done).not.toHaveBeenCalled();

        visible.opacity.value = 0.5;
        context.present();
        await Promise.resolve();
        expect(done).not.toHaveBeenCalled();

        visible.opacity.value = 0;
        context.present();
        await Promise.resolve();
        expect(done).toHaveBeenCalledOnce();
        await wait;
        expect(context.getListenerCount()).toBe(0);
    });

    it("resolves when a layer that faded in finishes after the last frame", async () => {
        const outgoing = createLazySubtree({ ready: false });
        const incoming = createLazySubtree({ opacity: 0 });
        incoming.collector.provisional = true;
        const context = createContextStub();
        const done = vi.fn();
        const wait = awaitSubtreeLazyReady(
            /** @type {any} */ (context),
            combineLayers(outgoing, incoming),
            undefined
        ).then(done);

        outgoing.opacity.value = 0;
        incoming.opacity.value = 1;
        context.present();
        await Promise.resolve();
        expect(done).not.toHaveBeenCalled();

        // A worker can confirm the displayed snapshot without publishing a new one.
        incoming.collector.provisional = false;
        incoming.collector.notifyOutcome();
        await Promise.resolve();
        expect(done).toHaveBeenCalledOnce();
        await wait;
        expect(context.getListenerCount()).toBe(0);
    });

    it("awaits lazy readiness after collector completion", async () => {
        const { subtreeRoot, dataSource, readyState } = createLazySubtree({
            ready: false,
        });
        const context = createContextStub();

        const promise = awaitSubtreeLazyReady(
            /** @type {import("../types/viewContext.js").default} */ (
                /** @type {any} */ (context)
            ),
            subtreeRoot,
            { x: [0, 10] }
        );

        readyState.value = true;
        dataSource.complete();

        await expect(promise).resolves.toBeUndefined();
        expect(context.getListenerCount()).toBe(0);
    });

    it("requests unavailable lazy data when awaiting readiness", async () => {
        const { subtreeRoot, requests, readyState, dataSource } =
            createLazySubtree({
                ready: false,
            });
        const context = createContextStub();

        const promise = awaitSubtreeLazyReady(
            /** @type {import("../types/viewContext.js").default} */ (
                /** @type {any} */ (context)
            ),
            subtreeRoot,
            { x: [0, 10] }
        );

        expect(requests).toEqual([[0, 10]]);

        readyState.value = true;
        dataSource.complete();

        await expect(promise).resolves.toBeUndefined();
    });

    it("requests the checked lazy data domain", async () => {
        const { subtreeRoot, requests } = createLazySubtree({
            ready: false,
        });
        const context = createContextStub();
        const controller = new AbortController();

        const promise = awaitSubtreeLazyReady(
            /** @type {import("../types/viewContext.js").default} */ (
                /** @type {any} */ (context)
            ),
            subtreeRoot,
            { x: [2, 8] },
            controller.signal
        );

        expect(requests).toEqual([[2, 8]]);

        controller.abort();
        await expect(promise).rejects.toThrow(
            "Lazy subtree readiness was aborted."
        );
    });

    it("rejects lazy readiness on abort", async () => {
        const { subtreeRoot } = createLazySubtree({ ready: false });
        const context = createContextStub();
        const controller = new AbortController();

        const promise = awaitSubtreeLazyReady(
            /** @type {import("../types/viewContext.js").default} */ (
                /** @type {any} */ (context)
            ),
            subtreeRoot,
            { x: [0, 10] },
            controller.signal
        );

        controller.abort();

        await expect(promise).rejects.toThrow(
            "Lazy subtree readiness was aborted."
        );
        expect(context.getListenerCount()).toBe(0);
    });
});

/** Controlled loading at the real spec-to-dataflow boundary. */
class ControlledSource extends SingleAxisLazySource {
    requests = 0;

    /** @param {any} params @param {import("./view.js").default} view */
    constructor(params, view) {
        super(view, "x");
    }

    onDomainChanged() {
        this.requests++;
        this.setLoadingStatus("loading");
    }

    fail() {
        this.setLoadingStatus("error", "Indexed data failed");
    }

    succeed() {
        this.publishData([[{ x: 1, key: 1, label: "A" }]], [0, 10]);
        this.setLoadingStatus("complete");
    }
}

/** @type {(() => void)[]} */
const disposers = [];
afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    vi.unstubAllGlobals();
});

/**
 * @param {import("../spec/root.js").RootSpec} spec
 */
async function createLoadingGraph(spec) {
    disposers.push(
        registerLazyDataSource(
            /** @type {(params: import("../spec/data.js").LazyDataParams) => params is any} */
            ((/** @type {any} */ params) => params.type === "controlledStatus"),
            ControlledSource
        )
    );
    const context = createBroadcastingTestViewContext();
    const root = await context.createOrImportView(spec, null, null, "root");
    disposers.push(() => root.disposeSubtree());
    await initializeColumnarViewData(root);
    const lazy = context.dataFlow.dataSources.filter(
        (source) => source instanceof ControlledSource
    );
    return { context, root, lazy };
}

const controlledData = /** @type {any} */ ({
    lazy: { type: "controlledStatus" },
});
const xEncoding = /** @type {import("../spec/channel.js").Encoding} */ ({
    x: { field: "x", type: "quantitative", scale: { domain: [0, 10] } },
});

it("requests shared lazy data only for visible consumers", async () => {
    const {
        context,
        root,
        lazy: [source],
    } = await createLoadingGraph({
        data: controlledData,
        resolve: { scale: { x: "shared" } },
        vconcat: [
            {
                data: { values: [{ x: 1 }] },
                mark: "point",
                encoding: xEncoding,
            },
        ],
    });
    const stack = /** @type {import("./concatView.js").default} */ (
        source.view
    );
    const layout = () => context.emitBroadcast(root, "layoutComputed");
    layout();
    expect.soft(source.requests).toBe(0);

    const track = await stack.addChildSpec({
        mark: "point",
        encoding: xEncoding,
    });
    layout();
    expect.soft(source.requests).toBe(1);

    context.isViewConfiguredVisible = (view) => view !== track;
    layout();
    expect.soft(source.requests).toBe(1);

    context.isViewConfiguredVisible = () => true;
    layout();
    expect.soft(source.requests).toBe(2);

    await stack.removeChildAt(1);
    layout();
    expect(source.requests).toBe(2);
});

it("waits for a lazy endpoint that shares input with a failed eager endpoint", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchData = vi.fn(async () => new Response("key,category\n1,B"));
    vi.stubGlobal("fetch", fetchData);
    const shared = { url: "shared.csv" };
    const {
        context,
        root,
        lazy: [source],
    } = await createLoadingGraph({
        data: shared,
        vconcat: [
            {
                transform: [
                    { type: "formula", expr: "datum.missing", as: "bad" },
                ],
                mark: "point",
            },
            {
                name: "lazy",
                data: controlledData,
                transform: [
                    {
                        type: "lookup",
                        from: shared,
                        key: "key",
                        fields: ["key"],
                        values: ["category"],
                    },
                ],
                mark: "point",
                encoding: xEncoding,
            },
        ],
    });
    const track = root.getDescendants().find((view) => view.name === "lazy");
    expect(fetchData).toHaveBeenCalledOnce();
    expect(context.dataFlow.loadingStatusRegistry.getSnapshot()).toContainEqual(
        expect.objectContaining({ status: "error", errorPhase: "processing" })
    );
    const ready = awaitSubtreeLazyReady(context, track, { x: [0, 10] });
    source.succeed();
    await expect(ready).resolves.toBeUndefined();
    expect([...track.getDataReadout().getData()]).toEqual([
        expect.objectContaining({ x: 1, category: "B" }),
    ]);
});

it.each(["before", "during"])(
    "rejects an inherited loading failure %s a wait without retrying",
    async (timing) => {
        const {
            context,
            root,
            lazy: [source],
        } = await createLoadingGraph({
            data: controlledData,
            encoding: xEncoding,
            layer: [{ mark: "point" }, { mark: "point" }],
        });
        if (timing === "before") source.fail();
        const requests = source.requests;
        const wait = awaitSubtreeLazyReady(context, root, { x: [0, 10] });
        if (timing === "during") source.fail();
        await expect(wait).rejects.toThrow("Indexed data failed");
        expect(source.requests).toBe(requests + (timing === "during" ? 1 : 0));
    }
);

it("reports a later branch's failure while an earlier branch is loading", async () => {
    const {
        context,
        root,
        lazy: [pending, failed],
    } = await createLoadingGraph({
        vconcat: [
            { data: controlledData, mark: "point", encoding: xEncoding },
            { data: controlledData, mark: "point", encoding: xEncoding },
        ],
    });
    pending.requestDataForDomain([0, 10]);
    failed.fail();

    await expect(
        awaitSubtreeLazyReady(context, root, { x: [0, 10] })
    ).rejects.toThrow("Indexed data failed");
});

it.each(["primary", "side"])(
    "rejects failed eager %s data required by a lazy branch",
    async (failure) => {
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response("", { status: 404 }))
        );
        const missing = { url: "missing.csv" };
        const {
            context,
            root,
            lazy: [source],
        } = await createLoadingGraph({
            data: failure === "primary" ? missing : controlledData,
            transform: [
                failure === "primary"
                    ? {
                          type: "coordinateLookup",
                          from: { data: controlledData },
                          key: "x",
                          values: ["label"],
                      }
                    : {
                          type: "lookup",
                          from: missing,
                          key: "key",
                          fields: ["key"],
                          values: ["label"],
                      },
            ],
            mark: "point",
            encoding: xEncoding,
        });
        const requests = source.requests;
        await expect(
            awaitSubtreeLazyReady(context, root, undefined)
        ).rejects.toThrow("missing.csv");
        expect(source.requests).toBe(requests);
        expect(consoleError).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                message: expect.stringContaining(
                    "Could not load data: missing.csv"
                ),
            })
        );
    }
);

it("ignores failures under a hidden container and wholly eager failures", async () => {
    const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response("", { status: 404 }))
    );
    const { context, root, lazy } = await createLoadingGraph({
        vconcat: [
            {
                name: "visible",
                data: controlledData,
                mark: "point",
                encoding: xEncoding,
            },
            {
                name: "hidden",
                data: controlledData,
                encoding: xEncoding,
                layer: [{ mark: "point" }],
            },
            { data: { url: "unrelated.csv" }, mark: "point" },
        ],
    });
    context.isViewConfiguredVisible = (view) => view.name !== "hidden";
    lazy.find((source) => source.view.name === "hidden").fail();
    const wait = awaitSubtreeLazyReady(context, root, { x: [0, 10] });
    lazy.find((source) => source.view.name === "visible").succeed();
    await expect(wait).resolves.toBeUndefined();
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            message: expect.stringContaining(
                "Could not load data: unrelated.csv"
            ),
        })
    );
});

it.each(["value", "missing"])(
    "waits for lazy publication to settle with y field %s",
    async (field) => {
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        /** @extends {IntervalUrlSource<object, import("../data/dataReadout.js").Datum[][]>} */
        class PublishingSource extends IntervalUrlSource {
            /** @param {any} params @param {import("./view.js").default} view */
            constructor(params, view) {
                super(view, "x");
                this.params = {
                    ...params,
                    debounce: 0,
                    debounceMode: "window",
                };
                this.setupUrlLoading({
                    loadModules: async () => ({}),
                    createHandle: async () => ({}),
                });
            }

            /** @param {number[]} interval */
            async loadWindow(interval) {
                return { interval, data: [[{ x: 1, value: 1 }]] };
            }
        }
        disposers.push(
            registerLazyDataSource(
                /** @type {(params: import("../spec/data.js").LazyDataParams) => params is any} */
                (
                    (/** @type {any} */ params) =>
                        params.type === "publishingStatus"
                ),
                PublishingSource
            )
        );
        const { context, root } = await createLoadingGraph({
            data: /** @type {any} */ ({
                lazy: { type: "publishingStatus", url: "valid.data" },
            }),
            mark: "point",
            encoding: {
                ...xEncoding,
                y: { field, type: "quantitative" },
            },
        });
        const source = context.dataFlow.dataSources.find(
            (source) => source instanceof PublishingSource
        );
        const wait = awaitSubtreeLazyReady(context, root, { x: [0, 10] });
        const outcome =
            field === "missing"
                ? expect(wait).rejects.toThrow('Invalid field "missing"')
                : expect(wait).resolves.toBeUndefined();

        // Collector completion precedes transaction-end scale processing.
        await source.requestWindow([0, 10]);
        await outcome;
        expect(
            context.dataFlow.loadingStatusRegistry.getSource(source)
        ).toMatchObject(
            field === "missing"
                ? { status: "error", errorPhase: "processing" }
                : { status: "complete" }
        );
        if (field === "missing") {
            expect(consoleError).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({
                    message: expect.stringContaining('Invalid field "missing"'),
                })
            );
        } else {
            expect(consoleError).not.toHaveBeenCalled();
        }
    }
);
