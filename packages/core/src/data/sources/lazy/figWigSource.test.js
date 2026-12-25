import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { materializeRow } from "../../columnar/block.js";
import ViewParamRuntime from "../../../paramRuntime/viewParamRuntime.js";
import { bindMetadata } from "../sourceMetadata.js";
import FigWigSource from "./figWigSource.js";
import {
    useWorker,
    workerFixture,
} from "../../columnar/tests/sourceFixtures.js";
import {
    createTopLevelDatasetApi,
    createViewMutationApi,
} from "../../../view/viewMutationApi.js";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import { initializeVisibleViewData } from "../../../genomeSpy/viewDataInit.js";

/** @type {{ url: string, getHeader: ReturnType<typeof vi.fn>, close: ReturnType<typeof vi.fn> }[]} */
const readers = [];

/** @type {{ regions: import("@genome-spy/figwig").Region[], options: import("@genome-spy/figwig").BinOptions & { signal: AbortSignal } }[]} */
const queries = [];
let failHeader = false;
let failQuery = false;
let summariesAvailable = true;
/** @type {((result: any) => Promise<any>) | undefined} */
let delayQuery;
/** @type {Promise<void> | undefined} */
let pendingHeader;

vi.mock("generic-filehandle2", () => ({
    RemoteFile: class {
        /** @param {string} url */
        constructor(url) {
            this.url = url;
        }
    },
}));

vi.mock("@genome-spy/figwig", () => ({
    FigWig: class {
        /** @param {any} options */
        constructor(options) {
            this.url = options.filehandle.url;
            this.indexUrl = options.fwiUrl;
            readers.push(this);
        }

        getHeader = vi.fn(async () => {
            await pendingHeader;
            if (failHeader) throw new Error("Missing Figwig");
            return {
                tileSize: 128,
                chromosomes: [
                    { name: "chr1", length: 1500 },
                    { name: "chr2", length: 1000 },
                ],
            };
        });

        async getViewLevels() {
            if (this.indexUrl === "broken.fwi") throw new Error("Broken index");
            return this.indexUrl === "signals.fw.fwi" ? [{ binSize: 16 }] : [];
        }

        close = vi.fn(async () => {});

        /** @param {(string | number)[]} [selection] */
        async selectTracks(selection) {
            const names = ["A", "B"];
            return (selection ?? names).map((id) => {
                const index = typeof id === "number" ? id : names.indexOf(id);
                if (!names[index]) throw new Error("Unknown track");
                return { name: names[index], index };
            });
        }

        /** @param {import("@genome-spy/figwig").Region[]} regions @param {any} options */
        async getBinsMulti(regions, options) {
            queries.push({ regions, options });
            if (failQuery) throw new Error("Broken chunk");
            if (options.requireSummaries && !summariesAvailable) {
                throw new Error("Required summaries unavailable");
            }
            const tracks = await this.selectTracks(options.tracks);
            const result = regions.map((region) => {
                const n = Math.ceil(
                    (region.end - region.start) / options.binSize
                );
                return {
                    ...region,
                    starts: Uint32Array.from(
                        { length: n },
                        (_, i) => region.start + i * options.binSize
                    ),
                    ends: Uint32Array.from({ length: n }, (_, i) =>
                        Math.min(
                            region.end,
                            region.start + (i + 1) * options.binSize
                        )
                    ),
                    tracks: tracks.map((track) => ({
                        track,
                        values: Float64Array.from(
                            { length: n },
                            (_, i) =>
                                [
                                    this.url === "other.fw" ? 4 : 0,
                                    NaN,
                                    Infinity,
                                    region.refName === "chr2" ? -2 : -1,
                                    track.name === "A" ? 2 : 3,
                                ][
                                    (Math.floor(
                                        region.start / options.binSize
                                    ) +
                                        i) %
                                        5
                                ]
                        ),
                    })),
                };
            });
            return delayQuery ? delayQuery(result) : result;
        }
    },
}));

function createFixture() {
    let domain = [0, 100];
    let axisLength = 100;
    let visible = false;
    /** @type {{ status: import("../../../types/viewContext.js").DataLoadingStatus, detail?: string }[]} */
    const statuses = [];
    const paramRuntime = new ViewParamRuntime(
        () => undefined,
        () => /** @type {any} */ (scaleResolution)
    );
    const setTracks = paramRuntime.allocateSetter("visibleSamples", ["A", "B"]);
    const setPixels = paramRuntime.allocateSetter("pixels", 1);
    const setUrl = paramRuntime.allocateSetter("signalUrl", "signals.fw");
    const setMode = paramRuntime.allocateSetter("signalMode", "exact");
    const setMaxSummaryPixels = paramRuntime.allocateSetter("summaryPixels", 4);
    const genome = {
        totalSize: 4000,
        toContinuous: (
            /** @type {string} */ chrom,
            /** @type {number} */ pos
        ) => ({ chr1: 0, chr2: 2000, chr3: 3000 })[chrom] + pos,
        continuousToDiscreteChromosomeIntervals: (
            /** @type {number[]} */ interval
        ) =>
            [
                { chrom: "chr1", start: 0, end: 2000 },
                { chrom: "chr2", start: 2000, end: 3000 },
                { chrom: "chr3", start: 3000, end: 4000 },
            ].flatMap((c) => {
                const startPos = Math.max(interval[0], c.start) - c.start;
                const endPos = Math.min(interval[1], c.end) - c.start;
                return endPos > startPos
                    ? [{ chrom: c.chrom, startPos, endPos }]
                    : [];
            }),
    };
    const scaleResolution = {
        getAxisLength: () => axisLength,
        getDomain: () => domain,
        getScale: () => ({ genome: () => genome }),
    };
    const view = {
        setSourceMetadata: vi.fn(),
        isVisible: () => visible,
        paramRuntime,
        getBaseUrl: () => "",
        getScaleResolution: () => scaleResolution,
        context: {
            dataFlow: {
                loadingStatusRegistry: {
                    setSourceActivity: vi.fn(),
                    getSource: () => statuses.at(-1),
                    setSource: (
                        /** @type {any} */ _source,
                        /** @type {import("../../../types/viewContext.js").DataLoadingStatus} */ status,
                        /** @type {string | undefined} */ detail
                    ) => statuses.push({ status, detail }),
                },
            },
        },
    };
    /** @param {Partial<import("../../../spec/data.js").FigWigData>} [params] */
    function create(params = {}) {
        const lazy = {
            type: /** @type {const} */ ("figwig"),
            url: "signals.fw",
            debounce: 0,
            ...params,
        };
        const setMetadata = bindMetadata({ lazy }, paramRuntime);
        if (setMetadata) view.setSourceMetadata.mockImplementation(setMetadata);
        const source = new FigWigSource(lazy, /** @type {any} */ (view));
        source.connectPublication(() => {});
        const publish = vi.spyOn(source, "acceptColumnBlock");
        return {
            source,
            publish,
            rows: () => {
                const block = publish.mock.lastCall?.[1];
                return block
                    ? Array.from({ length: block.length }, (_, i) =>
                          materializeRow(block, i)
                      )
                    : [];
            },
        };
    }
    return {
        create,
        view,
        paramRuntime,
        statuses,
        setTracks,
        setPixels,
        setUrl,
        setMode,
        setMaxSummaryPixels,
        setDomain: (/** @type {number[]} */ value) => {
            domain = value;
        },
        setVisible: (/** @type {boolean} */ value) => {
            visible = value;
        },
        setAxisLength: (/** @type {number} */ value) => {
            axisLength = value;
        },
    };
}

describe("FigWigSource", () => {
    beforeEach(() => {
        readers.length = 0;
        queries.length = 0;
        failHeader = false;
        failQuery = false;
        summariesAvailable = true;
        delayQuery = undefined;
        pendingHeader = undefined;
        vi.useFakeTimers();
        vi.stubGlobal("window", { setTimeout, clearTimeout });
    });

    it.each([false, true])(
        "places a hidden FigWig reader on first show with aggregate=%s",
        async (aggregate) => {
            vi.useRealTimers();
            const { factory, sent, replies, terminate } = workerFixture();
            const { view } = await createHeadlessEngine(
                {
                    assembly: "hg38",
                    vconcat: [
                        {
                            name: "signal",
                            visible: false,
                            execution: "worker",
                            data: {
                                lazy: {
                                    type: "figwig",
                                    url: "signals.fw",
                                    tracks: ["A"],
                                    debounce: 0,
                                },
                            },
                            transform: aggregate
                                ? [
                                      {
                                          type: "aggregate",
                                          groupby: ["chrom", "start"],
                                      },
                                  ]
                                : undefined,
                            mark: "point",
                            encoding: {
                                x: {
                                    type: "locus",
                                    chrom: "chrom",
                                    pos: "start",
                                    scale: { domain: [0, 100] },
                                },
                            },
                        },
                    ],
                },
                {
                    contextOptions: {
                        dataflowWorkerFactory: factory,
                        isViewConfiguredVisible: (v) => v.isVisibleInSpec(),
                    },
                }
            );
            const signal = view
                .getDescendants()
                .find((v) => v.name === "signal");
            expect(signal.getDataReadout()).toBeUndefined();
            signal.spec.visible = true;
            await initializeVisibleViewData(view);
            expect(factory).not.toHaveBeenCalled();
            const source = /** @type {FigWigSource} */ (signal.getDataSource());
            await source.requestWindow([0, 100]);
            await vi.waitFor(() =>
                expect(signal.getDataReadout().getItemCount()).toBeGreaterThan(
                    0
                )
            );
            const first = Array.from(signal.getDataReadout().getData())[0];
            expect(first).toMatchObject(
                aggregate ? { count: 1 } : { sampleId: "A", score: 0 }
            );
            expect(factory).toHaveBeenCalledOnce();
            expect(sent.find((m) => m.type === "open").descriptor.url).toBe(
                "https://site.test/charts/signals.fw"
            );
            expect(sent.some((m) => m.table)).toBe(false);
            expect(replies.find((m) => m.resident).resident).toEqual({
                trackCount: 1,
            });
            // The first window may already have been replaced by a wider
            // prefetch while the worker was waiting for its initial ID grant.
            const [exported] = replies.findLast((m) => m.outcome).outcome;
            expect(exported.status).toBe("ready");
            const block = exported.table[0].blocks[0];
            if (aggregate) {
                expect(block.columns.score).toBeUndefined();
            } else {
                expect(block.file).toEqual({ type: "file" });
                expect(exported.table[0].metadata.loadedDomain).toEqual(
                    source.getLoadedDomain()
                );
            }
            view.disposeSubtree();
            await source.whenDisposed();
            expect(terminate).toHaveBeenCalledOnce();
        }
    );

    /** @param {ReturnType<typeof workerFixture>} worker */
    async function createWorkerLayer({ factory }) {
        const { view } = await createHeadlessEngine(
            {
                assembly: "hg38",
                execution: "worker",
                params: [{ name: "threshold", value: -2 }],
                datasets: { labels: [{ chrom: "chr1", label: "first" }] },
                data: {
                    lazy: {
                        type: "figwig",
                        url: "signals.fw",
                        tracks: ["A"],
                        debounce: 0,
                        metadataParam: "stats",
                    },
                },
                encoding: {
                    x: {
                        type: "locus",
                        chrom: "chrom",
                        pos: "start",
                        scale: { domain: [0, 100] },
                    },
                },
                layer: [
                    {
                        name: "counts",
                        transform: [
                            { type: "filter", expr: "datum.score > threshold" },
                            { type: "aggregate", groupby: ["chrom", "start"] },
                            {
                                type: "lookup",
                                from: { name: "labels" },
                                key: "chrom",
                                values: ["label"],
                            },
                        ],
                        mark: "point",
                    },
                ],
            },
            { contextOptions: { dataflowWorkerFactory: factory } }
        );
        const source = /** @type {FigWigSource} */ (view.getDataSource());
        const counts = view
            .getDescendants()
            .find((v) => v.name === "counts")
            .getDataReadout();
        await source.requestWindow([0, 100]);
        await vi.waitFor(() =>
            expect(counts.getItemCount()).toBeGreaterThan(0)
        );
        return { view, source, counts };
    }

    it("exports a resident window only when a nested worker attaches to the raw source", async () => {
        vi.useRealTimers();
        const worker = workerFixture();
        const { factory, sent, replies, terminate } = worker;
        const { view, source, counts } = await createWorkerLayer(worker);
        const total = counts.getItemCount();
        expect(view.paramRuntime.getValue("stats")).toMatchObject({
            rowCount: total,
            loadedDomain: source.getLoadedDomain(),
        });
        expect(sent.some((m) => m.table)).toBe(false);
        expect(
            replies
                .flatMap((m) => m.outcome ?? [])
                .every(
                    (result) =>
                        result.status === "ready" &&
                        !result.table[0].blocks[0].columns.score
                )
        ).toBe(true);
        const reads = sent.filter((m) => m.type === "read").length;
        const api = createViewMutationApi({ viewRoot: view });
        const child = await api.insert(api.root(), {
            name: "nested",
            execution: "worker",
            transform: [{ type: "filter", expr: "datum.score > 0" }],
            mark: "point",
        });
        expect(factory).toHaveBeenCalledTimes(2);
        expect(sent.filter((m) => m.type === "read")).toHaveLength(reads);
        expect(sent.filter((m) => m.table)).toHaveLength(1);
        expect(
            child.data.read({ scope: "all", limit: 1 }).rows[0]
        ).toMatchObject({ sampleId: "A", score: 2 });
        await api.remove(child);
        expect(terminate).toHaveBeenCalledOnce();
        view.disposeSubtree();
        expect(terminate).toHaveBeenCalledTimes(2);
    });

    it("keeps loading until the worker settles the current window and lookup", async () => {
        vi.useRealTimers();
        // Let reads finish while holding the worker's transform results.
        const results = /** @type {(() => void)[]} */ ([]);
        let hold = false;
        const worker = workerFixture((reply, deliver) => {
            if (hold && reply.outcome) results.push(deliver);
            else queueMicrotask(deliver);
        });
        const { view, source, counts } = await createWorkerLayer(worker);
        const status = () =>
            view.context.dataFlow.loadingStatusRegistry.getSource(source);
        hold = true;
        await source.requestWindow([1000, 1100]);
        expect(status()).toMatchObject({
            status: "loading",
            activity: { phase: "processing" },
        });
        // A cache hit and an older reply must both preserve the indicator.
        await source.requestWindow([1000, 1100]);
        expect(status().status).toBe("loading");
        await source.requestWindow([1300, 1400]);
        results.shift()();
        expect(status().activity?.phase).toBe("processing");
        // Same window, but the result for the previous lookup is discarded.
        const datasets = createTopLevelDatasetApi({ viewRoot: view });
        datasets.set("labels", [{ chrom: "chr1", label: "updated" }]);
        results.shift()();
        expect(status().status).toBe("loading");
        results.shift()();
        expect(status().status).toBe("complete");
        expect(Array.from(counts.getData())[0].label).toBe("updated");

        view.paramRuntime.setValue("threshold", 0);
        view.paramRuntime.flushNow();
        expect(status().status).toBe("complete");
        results.shift()();
        view.disposeSubtree();
    });

    it("keeps the accepted input through a discarded read and a failed replacement", async () => {
        vi.useRealTimers();
        // Hold the window after packing, when it could overwrite the active table.
        const held = /** @type {PromiseWithResolvers<()=>void>} */ (
            Promise.withResolvers()
        );
        let hold = false;
        const worker = workerFixture((reply, deliver) => {
            if (hold && reply.resident) held.resolve(deliver);
            else queueMicrotask(deliver);
        });
        const { view, source, counts } = await createWorkerLayer(worker);
        const initial = counts.getItemCount();
        const firstStart = () => Array.from(counts.getData())[0]?.start;
        hold = true;
        const pending = source.requestWindow([1000, 1100]);
        const release = await held.promise;
        view.paramRuntime.setValue("threshold", 0);
        view.paramRuntime.flushNow();
        expect(counts.isPublicationReady()).toBe(false);
        await vi.waitFor(() => expect(counts.isPublicationReady()).toBe(true));
        expect(counts.getItemCount()).toBeLessThan(initial);
        expect(firstStart()).toBeLessThan(100);

        hold = false;
        await source.requestWindow([0, 100]);
        release();
        await pending;
        expect(firstStart()).toBeLessThan(100);

        vi.spyOn(console, "error").mockImplementation(() => undefined);
        failQuery = true;
        await source.requestWindow([1300, 1400]);
        expect(source.getLoadedDomain()).toBeUndefined();
        failQuery = false;
        await source.requestWindow([1300, 1400]);
        await vi.waitFor(() => expect(firstStart()).toBeGreaterThan(1200));
        expect(worker.factory).toHaveBeenCalledOnce();
        view.disposeSubtree();
    });

    it("releases a pending worker open on disposal without waiting for its header", async () => {
        const { create } = createFixture();
        const { source, publish } = create();
        useWorker(source);
        const gate = Promise.withResolvers();
        pendingHeader = gate.promise;
        const loading = source.requestWindow([0, 100]);
        await vi.waitFor(() => expect(readers).toHaveLength(1));
        source.dispose();
        await Promise.all([source.whenDisposed(), loading]);
        gate.resolve();
        expect(publish).not.toHaveBeenCalled();
    });

    it("reports delayed progress for the batched reader and processes before publishing", async () => {
        const { create, view } = createFixture();
        const { source, publish } = create({ mode: "exact" });
        useWorker(source);
        const { setSourceActivity } =
            view.context.dataFlow.loadingStatusRegistry;
        const finished = Promise.withResolvers();
        delayQuery = async (result) => {
            await finished.promise;
            return result;
        };

        const loading = source.requestWindow([0, 100]);
        await vi.advanceTimersByTimeAsync(0);
        queries[0].options.onProgress?.(30, 100);
        await vi.advanceTimersByTimeAsync(499);
        expect(setSourceActivity).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(setSourceActivity).toHaveBeenLastCalledWith(source, {
            phase: "download",
            bytes: { received: 30, total: 100 },
        });

        finished.resolve();
        await loading;
        expect(setSourceActivity).toHaveBeenLastCalledWith(source, {
            phase: "processing",
        });
        expect(setSourceActivity.mock.invocationCallOrder.at(-1)).toBeLessThan(
            publish.mock.invocationCallOrder[0]
        );
        source.dispose();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("loads fine views as missing-aware raw bins and preserves finite zeros and signed values", async () => {
        const { create } = createFixture();
        const { source, rows, publish } = create();
        await source.requestWindow([0, 100]);

        expect(publish.mock.lastCall[1].columns).toMatchObject({
            chrom: { kind: "dictionary" },
            sampleId: { kind: "dictionary" },
            start: expect.any(Uint32Array),
            end: expect.any(Uint32Array),
        });
        expect(rows().some((d) => d.score === 0)).toBe(true);
        expect(rows().some((d) => d.score === -1)).toBe(true);
        expect(rows().every((d) => Number.isFinite(d.score))).toBe(true);
        expect(rows()[0]).toEqual({
            chrom: "chr1",
            start: 0,
            end: 2,
            score: 0,
            sampleId: "A",
        });
        expect(queries[0].options).toMatchObject({
            binSize: 2,
            aggregation: "mean",
            missing: "omit",
            requireSummaries: false,
        });
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(true);
        source.dispose();
        await source.whenDisposed();
        expect(readers[0].close).toHaveBeenCalledOnce();
    });

    it("attaches URL descriptor fields to the published block", async () => {
        const { create } = createFixture();
        const { source, rows, publish } = create({
            url: {
                template: "{condition}.fw",
                field: "condition",
                values: ["control"],
            },
        });
        await source.requestWindow([0, 100]);

        expect(publish).toHaveBeenCalledOnce();
        expect(rows()[0]).toMatchObject({
            sampleId: "A",
            condition: "control",
        });
        expect(rows().every((datum) => datum.condition === "control")).toBe(
            true
        );
        source.dispose();
    });

    it("clips chromosome ends, omits unavailable chromosomes, and batches the remaining regions", async () => {
        const { create } = createFixture();
        const { source, rows } = create({ pixelsPerBin: 1 });
        await source.requestWindow([1400, 3500]);

        expect(queries).toHaveLength(1);
        const { regions } = queries[0];
        const chr1 = regions.filter((region) => region.refName === "chr1");
        const chr2 = regions.filter((region) => region.refName === "chr2");
        expect(chr1[0].start).toBeLessThanOrEqual(1400);
        expect(chr1.at(-1).end).toBe(1500);
        expect(chr2[0].start).toBe(0);
        expect(chr2.at(-1).end).toBe(1000);
        expect(chr1.length + chr2.length).toBe(regions.length);
        expect(
            Array.from(new Set(rows().map((d) => `${d.chrom}/${d.sampleId}`)))
        ).toEqual(["chr1/A", "chr1/B", "chr2/A", "chr2/B"]);
        expect(
            rows().every(
                (d) =>
                    typeof d.end === "number" &&
                    d.end <= (d.chrom === "chr1" ? 1500 : 1000)
            )
        ).toBe(true);
        source.dispose();
    });

    it("reactively selects, empties and restores tracks while retaining the reader", async () => {
        const { create, setTracks, paramRuntime, view } = createFixture();
        const { source, rows } = create({
            tracks: { expr: "visibleSamples" },
            metadataParam: "stats",
        });
        await source.requestWindow([0, 100]);

        const first = paramRuntime.getValue("stats");
        expect(first.loadedDomain).toEqual(source.getLoadedDomain());
        setTracks(["B"]);
        await paramRuntime.whenPropagated();
        expect(paramRuntime.getValue("stats")).toEqual({
            ...first,
            loadedDomain: null,
        });
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(false);
        expect(readers[0].close).not.toHaveBeenCalled();
        await vi.runAllTimersAsync();
        expect(new Set(rows().map((d) => d.sampleId))).toEqual(new Set(["B"]));

        const queryCount = queries.length;
        setTracks([]);
        await vi.runAllTimersAsync();
        expect(rows()).toEqual([]);
        expect(view.setSourceMetadata).toHaveBeenLastCalledWith(
            expect.objectContaining({
                rowCount: 0,
                trackCount: 0,
                loadedDomain: source.getLoadedDomain(),
            })
        );
        expect(queries).toHaveLength(queryCount);
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(true);

        setTracks(["B", "A"]);
        await vi.runAllTimersAsync();
        expect(Array.from(new Set(rows().map((d) => d.sampleId)))).toEqual([
            "B",
            "A",
        ]);
        expect(queries).toHaveLength(queryCount);
        expect(readers).toHaveLength(1);
        expect(readers[0].getHeader).toHaveBeenCalledTimes(1);
        source.dispose();
        await source.whenDisposed();
        expect(readers[0].close).toHaveBeenCalledOnce();
    });

    it("aborts superseded selection queries and never publishes their stale data", async () => {
        const { create, setTracks } = createFixture();
        const { source, rows } = create({ tracks: { expr: "visibleSamples" } });
        /** @type {() => void} */
        let release = () => {
            throw new Error("No pending query");
        };
        // The obsolete reader ignores cancellation, exercising the source's publication guard.
        delayQuery = (result) =>
            new Promise((resolve) => {
                release = () => resolve(result);
            });
        const pending = source.requestWindow([0, 100]);
        await vi.waitFor(() => expect(queries).toHaveLength(1));
        delayQuery = undefined;
        setTracks(["B"]);
        await vi.runAllTimersAsync();

        expect(queries[0].options.signal.aborted).toBe(true);
        release();
        await pending;
        expect(new Set(rows().map((d) => d.sampleId))).toEqual(new Set(["B"]));
        expect(readers).toHaveLength(1);
        source.dispose();
        expect(queries.at(-1).options.signal.aborted).toBe(true);
    });

    it("reports header and query failures and retries without retaining failed handles", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { create, statuses } = createFixture();
        const { source, rows } = create();
        failHeader = true;
        await source.requestWindow([0, 100]);
        expect(statuses.at(-1)).toMatchObject({
            status: "error",
            detail: "Missing Figwig",
        });
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(false);
        expect(readers[0].close).toHaveBeenCalledOnce();

        failHeader = false;
        failQuery = true;
        await source.requestWindow([0, 100]);
        expect(statuses.at(-1)).toMatchObject({
            status: "error",
            detail: "Broken chunk",
        });
        failQuery = false;
        await source.requestWindow([0, 100]);
        expect(rows().length).toBeGreaterThan(0);
        expect(readers).toHaveLength(2);
        expect(statuses.at(-1).status).toBe("complete");
        source.dispose();
        await source.whenDisposed();
        expect(
            readers.every((reader) => reader.close.mock.calls.length === 1)
        ).toBe(true);
    });

    it("waits for a pending handle acquisition and closes its reader", async () => {
        const gate = Promise.withResolvers();
        pendingHeader = gate.promise;
        const { create } = createFixture();
        const { source } = create();
        const request = source.requestWindow([0, 100]);
        await vi.waitFor(() => expect(readers).toHaveLength(1));

        source.dispose();
        let settled = false;
        const cleanup = source.whenDisposed().then(() => {
            settled = true;
        });
        await Promise.resolve();
        expect(settled).toBe(false);
        expect(readers[0].close).not.toHaveBeenCalled();

        gate.resolve(undefined);
        await Promise.all([request, cleanup]);
        expect(readers[0].close).toHaveBeenCalledOnce();
        expect(queries).toHaveLength(0);
    });

    it("closes a reader with a pending query and prevents late publication", async () => {
        const gate = Promise.withResolvers();
        // Even work that ignores cancellation must not publish after removal.
        delayQuery = async (result) => {
            await gate.promise;
            return result;
        };
        const { create, statuses } = createFixture();
        const { source, publish } = create();
        const request = source.requestWindow([0, 100]);
        await vi.waitFor(() => expect(queries).toHaveLength(1));

        source.dispose();
        await source.whenDisposed();
        expect(readers[0].close).toHaveBeenCalledOnce();
        expect(queries[0].options.signal.aborted).toBe(true);

        gate.resolve(undefined);
        await request;
        expect(publish).not.toHaveBeenCalled();
        expect(statuses).toEqual([{ status: "loading", detail: undefined }]);
    });

    it("reuses the reader when viewport resolution and pixelsPerBin change", async () => {
        const { create, setAxisLength, setPixels } = createFixture();
        const { source } = create({
            pixelsPerBin: { expr: "pixels" },
        });
        await source.requestWindow([0, 100]);
        expect(queries.at(-1).options.binSize).toBe(1);
        setAxisLength(20);
        await source.requestWindow([0, 100]);
        expect(queries.at(-1).options.binSize).toBe(8);
        setPixels(2);
        await vi.runAllTimersAsync();
        expect(queries.at(-1).options.binSize).toBe(16);
        expect(readers).toHaveLength(1);
        source.dispose();
    });

    it.each([1, 100, 1024])(
        "bounds prefetch for an axis of %i pixels and reuses coverage at the same resolution",
        async (axisLength) => {
            const { create, setAxisLength, statuses } = createFixture();
            setAxisLength(axisLength);
            const { source, publish } = create({ pixelsPerBin: 1 });
            // Both edges are on the request grid at each tested axis width.
            const domain = [1408, 2432];
            source.onDomainChanged(domain);
            await vi.runAllTimersAsync();

            const loaded = /** @type {number[]} */ (source.getLoadedDomain());
            expect(loaded[0]).toBeLessThanOrEqual(domain[0]);
            expect(loaded[1]).toBeGreaterThanOrEqual(domain[1]);
            expect(loaded[1] - loaded[0]).toBeLessThanOrEqual(1280);
            const statusCount = statuses.length;

            source.onDomainChanged([1398, 2422]);
            await vi.runAllTimersAsync();
            expect(source.isDataReadyForDomain({ x: [1398, 2422] })).toBe(true);

            source.onDomainChanged([1418, 2442]);
            await vi.runAllTimersAsync();
            expect(source.isDataReadyForDomain({ x: [1418, 2442] })).toBe(true);

            const zoomed = [1420, 2420];
            source.onDomainChanged(zoomed);
            await vi.runAllTimersAsync();
            expect(queries).toHaveLength(1);
            expect(publish).toHaveBeenCalledOnce();
            expect(statuses).toHaveLength(statusCount);
            expect(source.isDataReadyForDomain({ x: zoomed })).toBe(true);

            const acrossEdge = [loaded[1] - 999, loaded[1] + 1];
            source.onDomainChanged(acrossEdge);
            await vi.runAllTimersAsync();
            expect(queries).toHaveLength(2);
            expect(source.isDataReadyForDomain({ x: acrossEdge })).toBe(true);
            source.dispose();
        }
    );

    it.each([false, true])(
        "reuses handles and invalidates bins across files with worker=%s",
        async (worker) => {
            const { create, setUrl } = createFixture();
            const { source, rows } = create({
                url: { expr: "signalUrl" },
                tracks: ["A"],
                mode: "exact",
            });
            if (worker) useWorker(source);
            await source.requestWindow([0, 100]);
            expect(rows()[0].score).toBe(0);
            setUrl("other.fw");
            await vi.runAllTimersAsync();
            expect(rows()[0].score).toBe(4);
            setUrl("signals.fw");
            await vi.runAllTimersAsync();
            expect(rows()[0].score).toBe(0);
            expect(readers.map((reader) => reader.url)).toEqual([
                "signals.fw",
                "other.fw",
            ]);
            source.dispose();
            await source.whenDisposed();
            if (!worker)
                expect(
                    readers.every(
                        (reader) => reader.close.mock.calls.length === 1
                    )
                ).toBe(true);
        }
    );

    it("keeps cached scores separate at identical positions on different chromosomes", async () => {
        const { create } = createFixture();
        const { source, rows } = create({ mode: "exact", pixelsPerBin: 1 });
        for (const offset of [0, 2000, 0]) {
            await source.requestWindow([offset, offset + 100]);
            expect(rows().find((row) => row.start === 3)).toMatchObject(
                offset === 0
                    ? { chrom: "chr1", score: -1 }
                    : { chrom: "chr2", score: -2 }
            );
        }
        expect(queries).toHaveLength(2);
        source.dispose();
    });

    it("downsamples only entering blocks and reuses them when panning back", async () => {
        const { create, setAxisLength } = createFixture();
        setAxisLength(128);
        const { source, rows } = create({ mode: "exact", pixelsPerBin: 1 });
        const initial = [384, 896];
        await source.requestWindow(initial);
        const initialRows = rows();
        const firstReadEnd = queries[0].regions.at(-1).end;

        await source.requestWindow([480, 992]);
        expect(queries).toHaveLength(2);
        expect(queries[1].regions[0].start).toBe(firstReadEnd);
        expect(queries[1].regions.at(-1).end).toBeGreaterThan(992);
        /** @param {{start?: unknown, end?: unknown}} row */
        const inOverlap = (row) =>
            Number(row.start) >= 480 && Number(row.end) <= 896;
        expect(rows().filter(inOverlap)).toEqual(initialRows.filter(inOverlap));

        await source.requestWindow(initial);
        expect(queries).toHaveLength(2);
        expect(rows()).toEqual(initialRows);
        source.dispose();
    });

    it("publishes the visible range before filling the margin with adjacent blocks", async () => {
        const { create, setAxisLength, setDomain, setVisible, statuses, view } =
            createFixture();
        setAxisLength(128);
        setVisible(true);
        const { source, publish } = create({
            mode: "exact",
            pixelsPerBin: 1,
            metadataParam: "stats",
        });
        useWorker(source);
        const domain = [384, 896];
        setDomain(domain);
        await source.requestWindow(domain);

        expect(queries).toHaveLength(1);
        expect(publish).toHaveBeenCalledOnce();
        expect(source.isDataReadyForDomain({ x: domain })).toBe(true);
        const requested = new Set(queries[0].regions.map(({ start }) => start));
        const statusCount = statuses.length;

        await vi.runAllTimersAsync();
        const prefetched = queries.slice(1).flatMap(({ regions }) => regions);
        expect(prefetched.length).toBeGreaterThan(0);
        expect(prefetched.every(({ start }) => !requested.has(start))).toBe(
            true
        );
        expect(statuses).toHaveLength(statusCount);
        expect(publish).toHaveBeenCalledTimes(2);
        expect(source.isDataReadyForDomain({ x: [128, 1152] })).toBe(true);
        expect(view.setSourceMetadata).toHaveBeenCalledTimes(2);
        expect(view.setSourceMetadata).toHaveBeenLastCalledWith({
            rowCount: publish.mock.lastCall[1].length,
            trackCount: 2,
            binSize: 4,
            useSummaries: false,
            windowSpan: 1024,
            loadedDomain: [128, 1152],
        });
        source.dispose();
    });

    it("keeps the visible publication ready if a prefetch fails", async () => {
        const { create, setAxisLength, setDomain, setVisible, statuses } =
            createFixture();
        setAxisLength(128);
        setVisible(true);
        const { source, publish } = create({ mode: "exact", pixelsPerBin: 1 });
        const domain = [384, 896];
        setDomain(domain);
        await source.requestWindow(domain);

        failQuery = true;
        await vi.runAllTimersAsync();
        expect(queries).toHaveLength(2);
        expect(statuses.map(({ status }) => status)).toEqual([
            "loading",
            "complete",
        ]);
        expect(publish).toHaveBeenCalledOnce();
        expect(source.isDataReadyForDomain({ x: domain })).toBe(true);
        source.dispose();
    });

    it("keeps the previous window when a pending prefetch no longer covers the viewport", async () => {
        const { create, setAxisLength, setDomain, setVisible } =
            createFixture();
        setAxisLength(128);
        setVisible(true);
        const { source, publish } = create({ mode: "exact", pixelsPerBin: 1 });
        const domain = [512, 1024];
        setDomain(domain);
        await source.requestWindow(domain);
        await vi.runAllTimersAsync();
        const readCount = queries.length;
        const coverage = source.getLoadedDomain();

        const gate = Promise.withResolvers();
        delayQuery = async (result) => {
            await gate.promise;
            return result;
        };
        const left = [260, 525];
        setDomain(left);
        await source.requestWindow(left);
        await vi.waitFor(() => expect(queries).toHaveLength(readCount + 1));

        // The previous window still covers the new viewport, but the left-side
        // prefetch would narrow that coverage before a debounced read starts.
        const right = [1000, 1265];
        setDomain(right);
        gate.resolve(undefined);
        await vi.runAllTimersAsync();
        expect(queries).toHaveLength(readCount + 1);
        expect(publish).toHaveBeenCalledTimes(2);
        expect(source.getLoadedDomain()).toEqual(coverage);
        expect(source.isDataReadyForDomain({ x: right })).toBe(true);
        source.dispose();
    });

    it("cancels a pending read when navigation returns to published coverage", async () => {
        const { create, statuses } = createFixture();
        const { source, publish } = create();
        useWorker(source);
        const initial = [100, 350];
        await source.requestWindow(initial);

        const gate = Promise.withResolvers();
        delayQuery = async (result) => {
            await gate.promise;
            return result;
        };
        const pending = source.requestWindow([300, 550]);
        await vi.waitFor(() => expect(queries).toHaveLength(2));
        await source.requestWindow(initial);
        expect(queries[1].options.signal.aborted).toBe(true);
        expect(statuses.at(-1).status).toBe("complete");

        gate.resolve(undefined);
        await pending;
        expect(queries).toHaveLength(2);
        expect(publish).toHaveBeenCalledOnce();
        expect(source.isDataReadyForDomain({ x: initial })).toBe(true);
        source.dispose();
    });

    it("reloads changed resolution in the same bounded window and retries failed loads", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { create, setAxisLength, statuses } = createFixture();
        const { source } = create({ mode: "exact", pixelsPerBin: 1 });
        useWorker(source);
        const domain = [1437, 2437];
        await source.requestWindow(domain);
        const loaded = source.getLoadedDomain();
        expect(queries[0].options.binSize).toBe(16);

        setAxisLength(1);
        failQuery = true;
        await source.requestWindow(domain);
        expect(queries).toHaveLength(2);
        expect(queries[1].options.binSize).toBe(1024);
        expect(statuses.at(-1).status).toBe("error");
        expect(source.isDataReadyForDomain({ x: domain })).toBe(false);

        failQuery = false;
        await source.requestWindow(domain);
        expect(queries).toHaveLength(3);
        expect(queries[2].options.binSize).toBe(1024);
        expect(source.isDataReadyForDomain({ x: domain })).toBe(true);
        expect(source.getLoadedDomain()).toEqual(loaded);
        expect(readers).toHaveLength(1);
        source.dispose();
    });

    it("uses view summaries at intermediate widths and keeps exact bins separate", async () => {
        const { create, setAxisLength, setMode, setTracks, setDomain, view } =
            createFixture();
        setAxisLength(32);
        setDomain([0, 1024]);
        setMode("fast");
        const { source, rows } = create({
            url: {
                template: "{condition}.fw",
                field: "condition",
                values: ["signals"],
            },
            indexUrl: { template: "{condition}.fw.fwi" },
            mode: { expr: "signalMode" },
            tracks: { expr: "visibleSamples" },
            metadataParam: "stats",
            pixelsPerBin: 1,
        });
        useWorker(source);
        await source.requestWindow([0, 1024]);
        expect(queries[0].options).toMatchObject({
            binSize: 32,
            summarySource: "view",
            requireSummaries: true,
            missing: "omit",
        });
        expect(view.setSourceMetadata).toHaveBeenLastCalledWith(
            expect.objectContaining({ binSize: 32, useSummaries: true })
        );

        setTracks(["B"]);
        await vi.runAllTimersAsync();
        expect(queries).toHaveLength(1);
        expect(rows()[0]).toMatchObject({
            sampleId: "B",
            condition: "signals",
        });

        setMode("exact");
        await vi.runAllTimersAsync();
        expect(queries).toHaveLength(2);
        expect(queries[1].options).toMatchObject({
            binSize: 32,
            requireSummaries: false,
            missing: "omit",
        });
        expect(queries[1].options.summarySource).toBeUndefined();
        source.dispose();
    });

    it("changes the finest summary with the index and falls back for a stale index", async () => {
        const { create, setUrl, setDomain, setVisible } = createFixture();
        setDomain([0, 400]);
        setVisible(true);
        setUrl("signals.fw.fwi");
        const { source, publish } = create({
            indexUrl: { expr: "signalUrl" },
            pixelsPerBin: 1,
        });
        // At four bases per pixel only the 16-base view level fits.
        await source.requestWindow([0, 400]);
        expect(queries[0].options).toMatchObject({
            binSize: 16,
            summarySource: "view",
        });

        // Replacing the index while the margin loads must discard the old fill.
        const gate = Promise.withResolvers();
        delayQuery = async (result) => {
            await gate.promise;
            return result;
        };
        await vi.waitFor(() => expect(queries).toHaveLength(2));
        const prefetch = queries[1].options;
        expect(prefetch.summarySource).toBe("view");
        setVisible(false);
        setUrl("stale.fwi");
        gate.resolve(undefined);
        await vi.runAllTimersAsync();
        expect(prefetch.signal.aborted).toBe(true);
        expect(publish).toHaveBeenCalledTimes(2);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 4,
            requireSummaries: false,
        });
        await source.requestWindow([0, 4000]);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 128,
            missing: "zero",
            requireSummaries: true,
        });
        source.dispose();
    });

    it("closes a reader whose explicit view index fails to open", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { create, statuses } = createFixture();
        const { source } = create({ indexUrl: "broken.fwi" });
        await source.requestWindow([0, 100]);
        expect(statuses.at(-1)).toMatchObject({
            status: "error",
            detail: "Broken index",
        });
        expect(readers[0].close).toHaveBeenCalledOnce();
        expect(queries).toHaveLength(0);
        source.dispose();
    });

    it("uses required aligned summaries at coarse fast resolution and clips published bins", async () => {
        const { create, setAxisLength } = createFixture();
        setAxisLength(10);
        const { source, rows } = create({ mode: "fast", pixelsPerBin: 1 });
        await source.requestWindow([1450, 3300]);

        const { regions, options } = queries[0];
        expect(options).toMatchObject({
            binSize: 256,
            aggregation: "mean",
            missing: "zero",
            requireSummaries: true,
        });
        expect(regions.map((r) => r.refName)).toEqual(["chr1", "chr2"]);
        expect(regions.every((r) => r.start % options.binSize === 0)).toBe(
            true
        );
        expect(regions[0].end).toBe(1500);
        expect(regions[1].end).toBe(1000);
        expect(rows()[0]).toMatchObject({
            chrom: "chr1",
            start: source.getLoadedDomain()[0],
            end: 1500,
            score: 0,
        });
        expect(rows()[0].start).toBeGreaterThan(regions[0].start);
        expect(
            rows().every((d) => Number.isFinite(d.score) && d.start < d.end)
        ).toBe(true);
        source.dispose();
    });

    it("does not align an entirely out-of-file chromosome tail back into earlier data", async () => {
        const { create, setAxisLength } = createFixture();
        setAxisLength(1);
        const { source, rows } = create({ mode: "fast", pixelsPerBin: 1 });
        await source.requestWindow([1600, 2400]);

        expect(queries[0].regions).toEqual([
            { refName: "chr2", start: 0, end: 1000 },
        ]);
        expect(rows().map((row) => row.chrom)).toEqual(["chr2", "chr2"]);
        source.dispose();
    });

    it("switches modes and fine/coarse resolutions reactively while retaining the reader", async () => {
        const { create, setMode, setTracks, setDomain, setAxisLength, view } =
            createFixture();
        setDomain([0, 3000]);
        setAxisLength(10);
        const { source, rows } = create({
            mode: { expr: "signalMode" },
            metadataParam: "stats",
            tracks: { expr: "visibleSamples" },
            pixelsPerBin: 1,
            maxSummaryPixels: 0,
        });
        await source.requestWindow([0, 3000]);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 512,
            missing: "omit",
            requireSummaries: false,
        });

        setMode("fast");
        await vi.runAllTimersAsync();
        expect(queries.at(-1).options).toMatchObject({
            binSize: 512,
            missing: "zero",
            requireSummaries: true,
        });
        setTracks(["B"]);
        await vi.runAllTimersAsync();
        expect(new Set(rows().map((d) => d.sampleId))).toEqual(new Set(["B"]));
        expect(view.setSourceMetadata).toHaveBeenLastCalledWith(
            expect.objectContaining({
                binSize: 512,
                trackCount: 1,
                useSummaries: true,
            })
        );

        setAxisLength(3000 / 128);
        await source.requestWindow([0, 3000]);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 128,
            requireSummaries: true,
        });
        setAxisLength(24);
        await source.requestWindow([0, 3000]);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 128,
            missing: "omit",
            requireSummaries: false,
        });
        setMode("exact");
        await vi.runAllTimersAsync();
        expect(queries.at(-1).options.requireSummaries).toBe(false);
        expect(readers).toHaveLength(1);
        expect(readers[0].getHeader).toHaveBeenCalledTimes(1);
        source.dispose();
    });

    it("defaults to fast mode and uses the finest summary at two pixels without requesting sub-tile bins", async () => {
        const { create, setAxisLength } = createFixture();
        setAxisLength(50);
        const { source } = create({ pixelsPerBin: 1 });
        await source.requestWindow([0, 3200]);

        expect(queries).toHaveLength(1);
        expect(queries[0].options).toMatchObject({
            binSize: 128,
            missing: "zero",
            requireSummaries: true,
        });
        source.dispose();
    });

    it("switches from summaries at the actual four-pixel boundary rather than rounded raw bin width", async () => {
        const { create } = createFixture();
        const { source } = create({ mode: "fast", pixelsPerBin: 1 });
        await source.requestWindow([0, 3200]);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 128,
            requireSummaries: true,
        });

        // Both spans request 32-base raw bins, but a summary exceeds four pixels
        // at 3199 bases. The summary threshold uses the unrounded viewport scale.
        await source.requestWindow([0, 3199]);
        expect(queries).toHaveLength(2);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 32,
            missing: "omit",
            requireSummaries: false,
        });
        source.dispose();
    });

    it.each([
        [
            "exact resolution",
            { mode: "exact", pixelsPerBin: 1 },
            3200,
            32,
            false,
        ],
        [
            "fine raw resolution",
            { mode: "fast", pixelsPerBin: 2 },
            800,
            16,
            false,
        ],
        [
            "explicitly coarse resolution",
            { mode: "fast", pixelsPerBin: 16, maxSummaryPixels: 1 },
            1600,
            256,
            true,
        ],
    ])(
        "preserves %s independently of the summary limit",
        async (_name, params, span, binSize, required) => {
            const { create } = createFixture();
            const { source } = create(
                /** @type {Partial<import("../../../spec/data.js").FigWigData>} */ (
                    params
                )
            );
            await source.requestWindow([0, /** @type {number} */ (span)]);

            expect(queries.at(-1).options).toMatchObject({
                binSize,
                missing: required ? "zero" : "omit",
                requireSummaries: required,
            });
            source.dispose();
        }
    );

    it("reactively disables and restores early summaries without reopening the reader", async () => {
        const { create, setDomain, setMaxSummaryPixels, paramRuntime } =
            createFixture();
        setDomain([0, 3200]);
        const { source, publish } = create({
            mode: "fast",
            pixelsPerBin: 1,
            maxSummaryPixels: { expr: "summaryPixels" },
        });
        await source.requestWindow([0, 3200]);
        expect(queries.at(-1).options.requireSummaries).toBe(true);

        setMaxSummaryPixels(0);
        await paramRuntime.whenPropagated();
        expect(source.isDataReadyForDomain({ x: [0, 3200] })).toBe(false);
        await vi.runAllTimersAsync();
        expect(queries.at(-1).options).toMatchObject({
            binSize: 32,
            missing: "omit",
            requireSummaries: false,
        });

        setMaxSummaryPixels(4);
        await vi.runAllTimersAsync();
        expect(queries).toHaveLength(2);
        expect(publish).toHaveBeenCalledTimes(3);
        expect(publish.mock.calls[2][1]).toEqual(publish.mock.calls[0][1]);
        expect(readers).toHaveLength(1);
        expect(readers[0].getHeader).toHaveBeenCalledTimes(1);
        source.dispose();
    });

    it("reports unavailable required summaries without issuing an exact fallback query", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { create, setAxisLength, statuses } = createFixture();
        setAxisLength(1);
        summariesAvailable = false;
        const { source } = create();
        await source.requestWindow([0, 1000]);

        expect(queries).toHaveLength(1);
        expect(queries[0].options).toMatchObject({
            requireSummaries: true,
            missing: "zero",
        });
        expect(statuses.at(-1)).toMatchObject({
            status: "error",
            detail: "Required summaries unavailable",
        });
        expect(source.isDataReadyForDomain({ x: [0, 1000] })).toBe(false);
        source.dispose();
    });

    it.each([
        [{ pixelsPerBin: 0 }, "pixelsPerBin"],
        [{ maxSummaryPixels: -1 }, "maxSummaryPixels"],
        [{ maxSummaryPixels: NaN }, "maxSummaryPixels"],
        [{ maxSummaryPixels: { expr: "1 / 0" } }, "maxSummaryPixels"],
        [{ mode: "approximate" }, "mode must be"],
        [{ tracks: { expr: "42" } }, "array of track names"],
        [{ tracks: ["missing"] }, "Unknown track"],
        [
            {
                url: {
                    template: "{sample}.fw",
                    values: ["A", "B"],
                    field: "sample",
                },
            },
            "exactly one resolved URL",
        ],
        [
            {
                url: {
                    template: "{sampleId}.fw",
                    // Matches the first track, but conflicts with the second.
                    values: ["A"],
                    field: "sampleId",
                },
            },
            "conflicts with loaded datum",
        ],
    ])(
        "rejects invalid configuration or conflicting metadata: %j",
        async (params, detail) => {
            vi.spyOn(console, "error").mockImplementation(() => undefined);
            const { create, statuses } = createFixture();
            const { source } = create(/** @type {any} */ (params));
            await source.requestWindow([0, 100]);
            expect(statuses.at(-1).status).toBe("error");
            expect(statuses.at(-1).detail).toContain(detail);
            expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(false);
            source.dispose();
        }
    );
});
