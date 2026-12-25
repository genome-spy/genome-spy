import { Buffer } from "node:buffer";
import { afterEach, expect, test, vi } from "vitest";
import {
    workerFixture,
    readoutForSource,
} from "../../columnar/tests/sourceFixtures.js";
import ColumnarReadout from "../../columnarReadout.js";
import GenomeStore from "../../../genome/genomeStore.js";
import GenomeSpy from "../../../genomeSpyBase.js";
import UnitView from "../../../view/unitView.js";
import Rectangle from "../../../view/layout/rectangle.js";
import { awaitSubtreeLazyReady } from "../../../view/dataReadiness.js";
import {
    createBroadcastingTestViewContext,
    createHeadlessEngine,
    renderToLayout,
} from "../../../view/testUtils.js";
import "./hiGlassSource.js";
import HiGlassTileSource from "./hiGlassTileSource.js";
import {
    decodeTile,
    getTileWindow,
    mirrorDiagonal,
    transposeTile,
} from "./hiGlassTiles.js";

afterEach(() => vi.unstubAllGlobals());

const smallTileset = {
    min_pos: [0, 0],
    max_pos: [8, 8],
    max_width: 8,
    max_zoom: 2,
    bins_per_dimension: 2,
    chromsizes: [["chr1", 8]],
};

test("triangle windows include an offscreen endpoint and key the projected tile set", () => {
    /** @type {import("./hiGlassTiles.js").HiGlassMetadata} */
    const metadata = {
        min_pos: [0, 0],
        max_pos: [32, 32],
        max_width: 32,
        max_zoom: 3,
        bins_per_dimension: 4,
        chromsizes: [["chr1", 32]],
    };
    const short = getTileWindow(metadata, [[8, 16]], [16], 1);
    const tall = getTileWindow(metadata, [[8, 16]], [16], 12);
    /** @param {typeof tall} window @param {number} x @param {number} y */
    const includesTile = (window, x, y) =>
        window.rows.some(
            ([row, start, end]) => row === y && start <= x && x < end
        );
    expect(tall.level).toBe(short.level);
    expect(includesTile(tall, 1, 3)).toBe(true);
    expect(includesTile(short, 1, 3)).toBe(false);
    expect(tall.key).not.toBe(short.key);
    expect(includesTile(tall, 3, 1)).toBe(false);
});

test("decodes float16 cells and mirrors the stored triangle", () => {
    // Little-endian -1, -0, NaN, and the smallest positive subnormal.
    const dense = Buffer.from([0, 188, 0, 128, 0, 126, 1, 0]).toString(
        "base64"
    );
    const values = decodeTile({ dense, dtype: "float16" }, 2);
    expect(Array.from(values)).toEqual([-1, -0, NaN, 2 ** -24]);
    expect(Array.from(transposeTile(values, 2))).toEqual([
        -1,
        NaN,
        -0,
        2 ** -24,
    ]);
    mirrorDiagonal(values, 2);
    expect(Array.from(values)).toEqual([-1, NaN, NaN, 2 ** -24]);
});

test.each(/** @type {const} */ (["main", "worker"]))(
    "keeps the %s columnar publication pending until the HiGlass window arrives",
    async (execution) => {
        const genomeStore = new GenomeStore(".");
        await genomeStore.initialize({
            name: "higlassTest",
            contigs: [{ name: "chr1", size: 8 }],
        });
        const requestedTiles = Promise.withResolvers();
        const tiles = Promise.withResolvers();
        vi.stubGlobal("fetch", (/** @type {URL} */ url) => {
            if (url.pathname.endsWith("tileset_info/")) {
                return Promise.resolve(Response.json({ test: smallTileset }));
            }
            requestedTiles.resolve(url.searchParams.getAll("d"));
            return tiles.promise;
        });
        const worker = workerFixture();
        const { view } = await createHeadlessEngine(
            {
                assembly: "higlassTest",
                execution,
                width: 40,
                height: 40,
                data: {
                    lazy: {
                        type: "higlass",
                        metadataParam: "matrix",
                        url: "https://tiles.example/",
                        tileset: "test",
                        debounce: 0,
                    },
                },
                params: [{ name: "hasTiles", expr: "matrix.tileCount > 0" }],
                transform: [{ type: "filter", expr: "hasTiles" }],
                mark: "raster",
                encoding: {
                    x: { dimension: "column", type: "locus" },
                    y: { dimension: "row", type: "locus" },
                    color: { field: "value", type: "quantitative" },
                },
            },
            {
                contextOptions: {
                    genomeStore,
                    dataflowWorkerFactory: worker.factory,
                },
            }
        );
        try {
            const unit = view
                .getDescendants()
                .find((child) => child instanceof UnitView);
            const readout = unit.getDataReadout();
            if (!(readout instanceof ColumnarReadout))
                throw new Error("Expected a columnar raster view.");
            expect(readout.completed).toBe(false);
            expect(readout.failure).toBeUndefined();

            renderToLayout(view, Rectangle.create(0, 0, 40, 40));
            const ready = awaitSubtreeLazyReady(
                view.context,
                view,
                undefined,
                AbortSignal.timeout(1500)
            );
            /** @type {number[]} */
            const observed = [];
            const stop = readout.observe(() =>
                observed.push(readout.getItemCount())
            );
            const ids = await requestedTiles.promise;
            expect(readout.completed).toBe(false);
            const dense = Buffer.from(
                new Float32Array([1, 2, 3, 4]).buffer
            ).toString("base64");
            tiles.resolve(
                Response.json(
                    Object.fromEntries(
                        ids.map((/** @type {string} */ id) => [
                            id,
                            { dense, dtype: "float32" },
                        ])
                    )
                )
            );
            await ready;

            stop();
            expect(unit.getDataSource()).toBeInstanceOf(HiGlassTileSource);
            // Ten unique requests produce sixteen positions after mirroring.
            expect(ids).toHaveLength(10);
            expect(worker.sent.some((m) => m.type === "read")).toBe(
                execution === "worker"
            );
            expect(unit.paramRuntime.getValue("matrix")).toEqual({
                binSize: 1,
                zoomLevel: 2,
                tileCount: 16,
                cellCount: 64,
            });
            expect(observed).toEqual([16]);
            const [tile] =
                /** @type {Iterable<import("../../rasterTile.js").RasterTile & {binSize: number}>} */ (
                    readout.getData()
                );
            expect(tile.fields.value).toBeInstanceOf(Float32Array);
        } finally {
            view.disposeSubtree();
        }
    }
);

test.each([undefined, /** @type {const} */ ("triangle")])(
    "publishes only the latest tile window after cancellation (projection %s)",
    async (projection) => {
        let domain = [0, 8];
        const scale = Object.assign(new EventTarget(), {
            type: "locus",
            getAxisLength: () => 2,
            getDomain: () => domain,
            getAssembly: () => ({ contigs: [{ name: "chr1", size: 8 }] }),
        });
        // Supply the view graph used by the embed API's lazy-data wait.
        const context = createBroadcastingTestViewContext();
        const view = Object.assign(Object.create(UnitView.prototype), {
            context,
            spec: { mark: "raster", projection },
            getBaseUrl: () => "",
            getScaleResolution: (/** @type {string} */ channel) =>
                projection && channel === "y" ? undefined : scale,
            layoutCoords: Rectangle.create(0, 0, 2, 2),
            getEffectiveOpacity: () => 1,
            getLayoutAncestors: () => [view],
            getPathString: () => "test",
            isVisible: () => true,
            /** @param {(view: UnitView) => void} visitor */
            visit: (visitor) => visitor(view),
            handleBroadcast() {},
        });
        const source = new HiGlassTileSource(
            {
                type: "higlass",
                url: "https://tiles.example/",
                tileset: "test",
            },
            view
        );
        const collector = readoutForSource(source);
        context.columnarBinding = /** @type {any} */ ({
            readout: () => collector,
            sourceDependencies: () => [source],
        });
        const engine = Object.assign(Object.create(GenomeSpy.prototype), {
            viewRoot: view,
        });

        const coarse = Promise.withResolvers();
        const replacement = Promise.withResolvers();
        const fine = Promise.withResolvers();
        const fetch = vi.fn(
            /** @param {URL} url @param {RequestInit} _options */
            (url, _options) => {
                const id = url.searchParams.get("d");
                if (id === "test.0.0.0") {
                    return fetch.mock.calls.length === 2
                        ? coarse.promise
                        : replacement.promise;
                }
                if (id === "test.2.0.0") return fine.promise;
                expect(id).toBe("test");
                return Promise.resolve(
                    Response.json({
                        test: smallTileset,
                    })
                );
            }
        );
        const dense = Buffer.from(
            new Float32Array([1, 0, 2, 3]).buffer
        ).toString("base64");
        vi.stubGlobal("fetch", fetch);

        try {
            await source.load();
            await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
            vi.useFakeTimers();
            try {
                // Zoom frames arrive in separate turns and can change the tile level.
                for (const end of [6, 4, 3]) {
                    domain = [0, end];
                    source.ensureViewportData();
                    await vi.advanceTimersByTimeAsync(16);
                }
                expect(fetch).toHaveBeenCalledTimes(2);
                expect(fetch.mock.calls[1][1].signal.aborted).toBe(false);

                domain = [0, 2];
                source.ensureViewportData();
                await vi.runOnlyPendingTimersAsync();
            } finally {
                vi.useRealTimers();
            }
            await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
            expect(fetch.mock.calls[1][1].signal.aborted).toBe(true);
            const ready = vi.fn();
            const visibleData = engine
                .awaitVisibleLazyData(AbortSignal.timeout(2000))
                .then(ready);
            await Promise.resolve();
            expect(ready).not.toHaveBeenCalled();
            const ids = fetch.mock.calls[2][0].searchParams.getAll("d");
            expect(ids).toEqual(
                projection ? ["test.2.0.0", "test.2.0.1"] : ["test.2.0.0"]
            );
            fine.resolve(
                Response.json(
                    Object.fromEntries(
                        ids.map((id) => [id, { dense, dtype: "float32" }])
                    )
                )
            );
            await visibleData;
            expect(source.isDataReadyForDomain({})).toBe(true);
            const [fineTile] =
                /** @type {Iterable<import("../../rasterTile.js").RasterTile & {binSize: number}>} */ (
                    collector.getData()
                );
            expect(fineTile.dimensions.column.step).toBe(1);
            expect(fineTile.binSize).toBe(1);
            expect([...fineTile.fields.value]).toEqual([1, 2, 2, 3]);

            // A stale response can arrive after a newer request publishes the same window.
            domain = [0, 8];
            source.ensureViewportData();
            await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
            replacement.resolve(
                Response.json({ "test.0.0.0": { dense, dtype: "float32" } })
            );
            await engine.awaitVisibleLazyData(AbortSignal.timeout(2000));
            const revision = collector.dataRevision;
            coarse.resolve(
                Response.json({ "test.0.0.0": { dense, dtype: "float32" } })
            );
            await new Promise((resolve) => setTimeout(resolve, 0));

            expect(collector.dataRevision).toBe(revision);
            expect(source.isDataReadyForDomain({})).toBe(true);

            vi.useFakeTimers();
            /** @type {Set<(timestamp: number) => void>} */
            const frameCallbacks = new Set();
            const requestFrame = vi
                .spyOn(context.animator, "requestTransition")
                .mockImplementation((callback) => {
                    frameCallbacks.add(callback);
                });
            const cancelFrame = vi
                .spyOn(context.animator, "cancelTransition")
                .mockImplementation((callback) => {
                    frameCallbacks.delete(callback);
                });
            const runFrame = () => {
                const callbacks = [...frameCallbacks];
                frameCallbacks.clear();
                for (const callback of callbacks) callback(0);
            };
            try {
                source.activate();
                source.activate();
                domain = [0, 4];
                scale.dispatchEvent(new Event("domain"));
                expect(requestFrame).toHaveBeenCalledTimes(1);
                runFrame();
                await vi.advanceTimersByTimeAsync(100);
                expect(fetch).toHaveBeenCalledTimes(4);

                domain = [0, 2];
                context.emitBroadcast(view, "layoutComputed");
                expect(requestFrame).toHaveBeenCalledTimes(2);
                expect(collector.dataRevision).toBe(revision);
                runFrame();
                expect(source.isDataReadyForDomain({})).toBe(true);
                expect(Array.from(collector.getData())[0]).toMatchObject({
                    dimensions: { column: { step: 1 } },
                });
                await vi.runOnlyPendingTimersAsync();
                expect(fetch).toHaveBeenCalledTimes(4);

                scale.dispatchEvent(new Event("domain"));
                expect(frameCallbacks.size).toBe(1);
                source.dispose();
                expect(frameCallbacks.size).toBe(0);
            } finally {
                requestFrame.mockRestore();
                cancelFrame.mockRestore();
                vi.useRealTimers();
            }
        } finally {
            source.dispose();
        }
    }
);

test("debounces domain changes within one tile window and honors the cache budget", async () => {
    let domain = [0, 8];
    let axisLength = 2;
    let omitLastTile = false;
    const view = Object.assign(Object.create(UnitView.prototype), {
        context: createBroadcastingTestViewContext(),
        getBaseUrl: () => "",
        getLayoutAncestors: () => [view],
        getPathString: () => "test",
        isVisible: () => true,
        getScaleResolution: () => ({
            type: "locus",
            getDomain: () => domain,
            getAxisLength: () => axisLength,
            getAssembly: () => ({ contigs: [{ name: "chr1", size: 8 }] }),
        }),
    });
    const dense = Buffer.alloc(16).toString("base64");
    const fetch = vi.fn(async (/** @type {URL} */ url) => {
        const ids = url.searchParams.getAll("d");
        if (omitLastTile) ids.pop();
        return Response.json(
            ids[0] === "test"
                ? { test: smallTileset }
                : Object.fromEntries(
                      ids.map((id) => [id, { dense, dtype: "float32" }])
                  )
        );
    });
    vi.stubGlobal("fetch", fetch);
    vi.useFakeTimers();
    const source = new HiGlassTileSource(
        {
            type: "higlass",
            url: "https://tiles.example/",
            tileset: "test",
            cacheSizeMiB: 16 / 1024 ** 2,
            debounce: 100,
        },
        view
    );
    try {
        await source.load();
        await vi.advanceTimersByTimeAsync(0);
        expect(source.isViewportReady()).toBe(true);

        domain = [0, 3.5];
        source.ensureViewportData();
        await vi.advanceTimersByTimeAsync(60);
        domain = [0, 3.75];
        source.ensureViewportData();
        await vi.advanceTimersByTimeAsync(99);
        expect(fetch).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(1);
        expect(fetch.mock.calls[2][0].searchParams.get("d")).toBe("test.1.0.0");
        expect(source.isViewportReady()).toBe(true);

        domain = [0, 8];
        source.ensureViewportData();
        expect(source.isViewportReady()).toBe(false);
        await vi.advanceTimersByTimeAsync(100);
        expect(fetch.mock.calls[3][0].searchParams.get("d")).toBe("test.0.0.0");
        expect(source.isViewportReady()).toBe(true);

        // At the next resolution, the response omits the last of three tiles.
        axisLength = 4;
        omitLastTile = true;
        source.ensureViewportData();
        await vi.advanceTimersByTimeAsync(100);
        expect(source.isViewportReady()).toBe(false);

        omitLastTile = false;
        source.ensureViewportData();
        await vi.advanceTimersByTimeAsync(100);
        expect(fetch.mock.lastCall[0].searchParams.getAll("d")).toEqual([
            "test.1.0.0",
            "test.1.1.1",
        ]);
        expect(source.isViewportReady()).toBe(true);

        domain = [0, 2];
        source.ensureViewportData();
        expect(vi.getTimerCount()).toBe(1);
        source.dispose();
        expect(vi.getTimerCount()).toBe(0);
    } finally {
        source.dispose();
        vi.useRealTimers();
    }
});
