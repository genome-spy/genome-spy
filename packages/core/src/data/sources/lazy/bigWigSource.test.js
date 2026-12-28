import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    readoutForSource,
    useWorker,
} from "../../columnar/tests/sourceFixtures.js";
import ViewParamRuntime from "../../../paramRuntime/viewParamRuntime.js";
import BigWigSource from "./bigWigSource.js";

/** @type {Map<string, { chrom?: string, start: number, end: number, score: number }[]>} */
const featuresByUrl = new Map();
/** @type {Set<string>} */
const summaryUrls = new Set();
/** @type {{ refName: string, start: number, end: number }[]} */
const requestedIntervals = [];
/** @type {string[]} */
const openedUrls = [];
/** @type {Set<string>} */
const failingHeaderUrls = new Set();
const waitForFeatures = vi.fn(
    async (/** @type {import("@gmod/bbi").RequestOptions2} */ _options) => {}
);

vi.mock("generic-filehandle2", () => ({
    RemoteFile: class RemoteFile {
        /** @param {string} url */
        constructor(url) {
            this.url = url;
        }
    },
}));

vi.mock("@gmod/bbi", () => ({
    BigWig: class BigWig {
        /** @param {{ filehandle: { url: string } }} options */
        constructor(options) {
            this.url = options.filehandle.url;
            openedUrls.push(this.url);
        }

        async getHeader() {
            if (failingHeaderUrls.has(this.url)) {
                throw new Error("Missing BigWig");
            }
            return {
                zoomLevels: [
                    { reductionLevel: this.url === "signals/B.bw" ? 20 : 10 },
                ],
            };
        }

        /**
         * @param {{ refName: string, start: number, end: number }[]} intervals
         * @param {import("@gmod/bbi").RequestOptions2} options
         */
        async getFeaturesAsArraysMulti(intervals, options) {
            requestedIntervals.push(...intervals);
            await waitForFeatures(options);
            const features = featuresByUrl.get(this.url) ?? [];
            const rows = [];
            const regionOffsets = [0];
            for (const { refName, start, end } of intervals) {
                if (end > start) {
                    for (const feature of features) {
                        if (!feature.chrom || feature.chrom === refName)
                            rows.push(feature);
                    }
                }
                regionOffsets.push(rows.length);
            }
            return {
                starts: Int32Array.from(rows, (row) => row.start),
                ends: Int32Array.from(rows, (row) => row.end),
                scores: Float32Array.from(rows, (row) => row.score),
                isSummary: summaryUrls.has(this.url),
                regionOffsets,
            };
        }
    },
}));

/**
 * @param {string[]} initialVisibleSamples
 */
function createViewStub(initialVisibleSamples = ["A", "B"]) {
    let domain = [0, 100];
    let axisLength = 100;
    /** @type {{ status: import("../../../types/viewContext.js").DataLoadingStatus, detail?: string }[]} */
    const loadingStatuses = [];

    /** @type {any} */
    let scaleResolution;
    const paramRuntime = new ViewParamRuntime(
        () => undefined,
        () => scaleResolution
    );
    const setVisibleSamples = paramRuntime.allocateSetter(
        "visibleSamples",
        initialVisibleSamples
    );

    const genome = {
        totalSize: 1000,
        continuousToDiscreteChromosomeIntervals: (
            /** @type {number[]} */ interval
        ) => [
            {
                chrom: "chr1",
                startPos: interval[0],
                endPos: interval[1],
            },
        ],
    };

    const scale = /** @type {any} */ (
        /** @returns {undefined} */ () => undefined
    );
    scale.type = "locus";
    scale.genome = () => genome;

    scaleResolution = {
        addEventListener: /** @returns {undefined} */ () => undefined,
        getAxisLength: () => axisLength,
        getDomain: () => domain,
        getScale: () => scale,
    };

    return {
        paramRuntime,
        setVisibleSamples,
        loadingStatuses,
        setDomain: (/** @type {number[]} */ value) => {
            domain = value;
        },
        setAxisLength: (/** @type {number} */ value) => {
            axisLength = value;
        },
        view: {
            setSourceMetadata: vi.fn(),
            paramRuntime,
            getBaseUrl: () => "",
            getScaleResolution: () => scaleResolution,
            isVisible: () => true,
            context: {
                addBroadcastListener: /** @returns {undefined} */ () =>
                    undefined,
                dataFlow: {
                    loadingStatusRegistry: {
                        setSourceActivity: vi.fn(),
                        setSource: (
                            /** @type {any} */ _view,
                            /** @type {import("../../../types/viewContext.js").DataLoadingStatus} */ status,
                            /** @type {string | undefined} */ detail
                        ) => loadingStatuses.push({ status, detail }),
                    },
                },
            },
        },
    };
}

/** @param {BigWigSource} source */
function captureRows(source) {
    const readout = readoutForSource(source);
    return () => (readout.completed ? [...readout.getData()] : []);
}

describe("BigWigSource", () => {
    it("publishes ready-empty descriptor output for the requested interval", async () => {
        const { view } = createViewStub([]);
        const source = new BigWigSource(
            {
                type: "bigwig",
                metadataParam: "stats",
                debounceMode: "domain",
                url: {
                    template: "signals/{sample}.bw",
                    values: { expr: "visibleSamples" },
                    field: "sample",
                },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source);
        /** @type {boolean[]} */
        const readiness = [];
        collector.observe(() =>
            readiness.push(source.isDataReadyForDomain({ x: [200, 300] }))
        );
        await source.requestWindow([200, 300]);
        expect(Array.from(collector.getData())).toEqual([]);
        expect(readiness.at(-1)).toBe(true);
        expect(source.getLoadedDomain()).toEqual([200, 300]);
        expect(view.setSourceMetadata).toHaveBeenCalledWith({
            rowCount: 0,
            fileCount: 0,
            summaryFileCount: 0,
            windowSpan: 100,
            loadedDomain: [200, 300],
        });
    });
    beforeEach(() => {
        featuresByUrl.clear();
        summaryUrls.clear();
        requestedIntervals.length = 0;
        openedUrls.length = 0;
        failingHeaderUrls.clear();
        waitForFeatures.mockReset();
        featuresByUrl.set("signals/A.bw", [{ start: 1, end: 2, score: 3 }]);
        featuresByUrl.set("signals/B.bw", [{ start: 4, end: 5, score: 6 }]);
        featuresByUrl.set("signals/C.bw", [{ start: 7, end: 8, score: 9 }]);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("reports delayed progress and processing only for the current viewport read", async () => {
        vi.useFakeTimers();
        const { view, loadingStatuses } = createViewStub();
        const { setSourceActivity } =
            view.context.dataFlow.loadingStatusRegistry;
        const source = new BigWigSource(
            { type: "bigwig", url: "signals/A.bw" },
            /** @type {any} */ (view)
        );
        useWorker(source);
        const rows = captureRows(source);
        const first = Promise.withResolvers();
        const second = Promise.withResolvers();
        waitForFeatures
            .mockImplementationOnce(async ({ onProgress: report }) => {
                report?.(10, 100);
                await first.promise;
                report?.(90, 100);
            })
            .mockImplementationOnce(async ({ onProgress: report }) => {
                report?.(40, 100);
                await second.promise;
                report?.(100, 100);
            });

        const superseded = source.requestWindow([0, 100]);
        await vi.advanceTimersByTimeAsync(250);
        const current = source.requestWindow([100, 200]);
        await vi.advanceTimersByTimeAsync(250);
        first.resolve();
        await superseded;
        // A covered pan must keep the same read even past the debounce delay.
        source.onDomainChanged([110, 210]);
        expect(setSourceActivity).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(250);
        expect(setSourceActivity).toHaveBeenCalledExactlyOnceWith(source, {
            phase: "download",
            bytes: { received: 40, total: 100 },
        });

        expect(waitForFeatures).toHaveBeenCalledTimes(2);
        second.resolve();
        await current;
        expect(setSourceActivity).toHaveBeenCalledTimes(2);
        expect(setSourceActivity).toHaveBeenLastCalledWith(source, {
            phase: "processing",
        });
        expect(loadingStatuses.map(({ status }) => status)).toEqual([
            "loading",
            "loading",
            "complete",
        ]);
        expect(rows()).toEqual([{ chrom: "chr1", start: 1, end: 2, score: 3 }]);
        source.dispose();
    });

    it("keeps file labels aligned with features across chromosomes", async () => {
        const { view, setAxisLength } = createViewStub();
        // At 33 bp per pixel, the two files can use distinct summary levels.
        setAxisLength(3);
        featuresByUrl.set("signals/A.bw", [
            { chrom: "chr1", start: 1, end: 2, score: 3 },
            { chrom: "chr2", start: 9, end: 10, score: 11 },
        ]);
        featuresByUrl.set("signals/B.bw", [
            { chrom: "chr1", start: 4, end: 5, score: 6 },
            { chrom: "chr1", start: 6, end: 7, score: 8 },
        ]);
        const genome = view.getScaleResolution().getScale().genome();
        genome.continuousToDiscreteChromosomeIntervals = () => [
            { chrom: "chr1", startPos: 0, endPos: 50 },
            { chrom: "chr2", startPos: 0, endPos: 50 },
        ];
        const source = new BigWigSource(
            {
                type: "bigwig",
                debounceMode: "domain",
                url: {
                    template: "signals/{sample}.bw",
                    values: { expr: "visibleSamples" },
                    field: "sample",
                },
            },
            /** @type {any} */ (view)
        );
        useWorker(source);
        const rows = captureRows(source);
        const publish = vi.spyOn(source, "acceptColumnBlock");

        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(false);

        await source.requestWindow([0, 100]);

        expect(
            waitForFeatures.mock.calls.map(([{ onProgress, scale }]) => [
                onProgress,
                scale,
            ])
        ).toEqual([
            [undefined, 1 / 40],
            [undefined, 1 / 80],
        ]);
        expect(rows()).toEqual([
            { sample: "A", chrom: "chr1", start: 1, end: 2, score: 3 },
            { sample: "B", chrom: "chr1", start: 4, end: 5, score: 6 },
            { sample: "B", chrom: "chr1", start: 6, end: 7, score: 8 },
            { sample: "A", chrom: "chr2", start: 9, end: 10, score: 11 },
        ]);
        expect(publish.mock.lastCall?.[1].columns).toMatchObject({
            chrom: { kind: "dictionary" },
            sample: { kind: "dictionary" },
            start: Uint32Array.of(1, 4, 6, 9),
            end: Uint32Array.of(2, 5, 7, 10),
            score: Float32Array.of(3, 6, 8, 11),
        });
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(true);
        source.dispose();
    });

    it("preserves unsigned summary coordinates alongside negative raw starts", async () => {
        const { view } = createViewStub();
        summaryUrls.add("signals/A.bw");
        featuresByUrl.set("signals/A.bw", [
            { start: 2 ** 31, end: 2 ** 31 + 1, score: 0.7 },
        ]);
        featuresByUrl.set("signals/B.bw", [{ start: -1, end: 2, score: 4 }]);
        const source = new BigWigSource(
            {
                type: "bigwig",
                metadataParam: "stats",
                url: ["signals/A.bw", "signals/B.bw"],
            },
            /** @type {any} */ (view)
        );
        useWorker(source);
        const rows = captureRows(source);
        await source.requestWindow([0, 100]);

        expect(view.setSourceMetadata).toHaveBeenCalledWith({
            rowCount: 2,
            fileCount: 2,
            summaryFileCount: 1,
            windowSpan: 1000,
            loadedDomain: [0, 1000],
        });
        expect(rows()).toEqual([
            {
                chrom: "chr1",
                start: 2 ** 31,
                end: 2 ** 31 + 1,
                score: Math.fround(0.7),
            },
            { chrom: "chr1", start: -1, end: 2, score: 4 },
        ]);
        source.dispose();
    });

    it("preserves decoded coordinates when a column needs to widen", async () => {
        const { view } = createViewStub();
        featuresByUrl.set("signals/A.bw", [
            { start: 2 ** 31, end: 2 ** 31 + 1, score: 3 },
            { start: -1, end: 2, score: 4 },
        ]);
        const source = new BigWigSource(
            { type: "bigwig", metadataParam: "stats", url: "signals/A.bw" },
            /** @type {any} */ (view)
        );
        const rows = captureRows(source);
        await source.requestWindow([0, 100]);

        expect(view.setSourceMetadata).toHaveBeenCalledWith(
            expect.objectContaining({ fileCount: 1, summaryFileCount: 0 })
        );
        expect(rows().map(({ start, end }) => [start, end])).toEqual([
            [2 ** 31, 2 ** 31 + 1],
            [-1, 2],
        ]);
        source.dispose();
    });

    it("keeps descriptor fields absent from other files and accepts matching overlaps", async () => {
        const { view } = createViewStub();
        view.paramRuntime.allocateSetter("descriptors", [
            {
                url: "signals/A.bw",
                fields: { chrom: "chr1", start: 1, sample: "A" },
            },
            { url: "signals/B.bw" },
        ]);
        const source = new BigWigSource(
            { type: "bigwig", url: { expr: "descriptors" } },
            /** @type {any} */ (view)
        );
        const rows = captureRows(source);
        await source.requestWindow([0, 100]);

        expect(rows()).toEqual([
            { chrom: "chr1", start: 1, end: 2, score: 3, sample: "A" },
            { chrom: "chr1", start: 4, end: 5, score: 6 },
        ]);
        expect(Object.hasOwn(rows()[1], "sample")).toBe(false);
        source.dispose();
    });

    it("rejects descriptor fields that conflict with decoded features", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { view, loadingStatuses } = createViewStub();
        view.paramRuntime.allocateSetter("descriptors", [
            { url: "signals/A.bw", fields: { start: 100 } },
        ]);
        const source = new BigWigSource(
            { type: "bigwig", url: { expr: "descriptors" } },
            /** @type {any} */ (view)
        );
        await source.requestWindow([0, 100]);

        expect(loadingStatuses.at(-1)).toMatchObject({
            status: "error",
            detail: 'Descriptor field "start" conflicts with loaded datum.',
        });
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(false);
        source.dispose();
    });

    it("matches a fresh read when only one file changes resolution in the same window", async () => {
        const { view } = createViewStub();
        view.getScaleResolution().getScale().genome().totalSize = 10_000;
        const create = () =>
            new BigWigSource(
                { type: "bigwig", url: ["signals/A.bw", "signals/B.bw"] },
                /** @type {any} */ (view)
            );
        const scales = () =>
            waitForFeatures.mock.calls.map(([options]) => options.scale);

        // At 100 px, only A has a summary level below 20 bp per pixel.
        const source = create();
        await source.requestWindow([0, 2000]);
        expect(scales()).toEqual([1 / 40, 1 / 4]);
        waitForFeatures.mockClear();

        await source.requestWindow([0, 100]);
        await source.requestWindow([10, 110]);
        const zoomed = scales();
        source.dispose();
        waitForFeatures.mockClear();

        const fresh = create();
        await fresh.requestWindow([0, 100]);
        expect(scales()).toEqual([1 / 4, 1 / 4]);
        expect(zoomed).toEqual(scales());
        fresh.dispose();
    });

    it.each(/** @type {const} */ (["domain", "window"]))(
        "keeps the accepted resolution during %s debounce",
        async (debounceMode) => {
            vi.useFakeTimers();
            const { view, setAxisLength, loadingStatuses } = createViewStub();
            setAxisLength(50);
            const source = new BigWigSource(
                {
                    type: "bigwig",
                    url: "signals/A.bw",
                    debounceMode,
                    metadataParam: "stats",
                },
                /** @type {any} */ (view)
            );
            const rows = captureRows(source);
            const wide = [0, 1000];
            await source.requestWindow(wide);

            // Both zoom levels fit in the minimum window but need different summaries.
            const gate = Promise.withResolvers();
            waitForFeatures.mockImplementationOnce(() => gate.promise);
            const zoom = source.requestWindow([0, 100]);
            await vi.waitFor(() =>
                expect(waitForFeatures).toHaveBeenCalledTimes(2)
            );
            source.onDomainChanged(wide);
            featuresByUrl.set("signals/A.bw", [
                { start: 1, end: 2, score: 99 },
            ]);
            if (debounceMode === "domain") gate.reject(new Error("obsolete"));
            else gate.resolve();
            await zoom;
            expect(loadingStatuses.at(-1).status).toBe("complete");
            expect(rows()[0].score).toBe(3);
            expect(view.setSourceMetadata).toHaveBeenCalledOnce();
            await vi.advanceTimersByTimeAsync(200);
            expect(waitForFeatures).toHaveBeenCalledTimes(2);
            source.dispose();
        }
    );

    it("reloads when layout changes the effective window size", async () => {
        const { view, setAxisLength } = createViewStub(["A"]);
        const source = new BigWigSource(
            { type: "bigwig", debounceMode: "domain", url: "signals/A.bw" },
            /** @type {any} */ (view)
        );

        captureRows(source);
        await source.requestWindow([0, 100_000]);
        setAxisLength(1000);
        await source.requestWindow([0, 100_000]);

        expect(requestedIntervals).toHaveLength(2);
    });

    it("reloads the current scale domain when URL values change before the first domain event", async () => {
        // URL expression updates can arrive before layout/domain events have populated the cached domain.
        vi.useFakeTimers();
        vi.stubGlobal("window", {
            setTimeout,
            clearTimeout,
        });

        const { view, setDomain, setVisibleSamples } = createViewStub([]);
        setDomain([100, 200]);
        const source = new BigWigSource(
            {
                type: "bigwig",
                debounceMode: "domain",
                url: {
                    template: "signals/{sample}.bw",
                    values: { expr: "visibleSamples" },
                    field: "sample",
                },
            },
            /** @type {any} */ (view)
        );
        const rows = captureRows(source);

        setVisibleSamples(["A"]);
        await vi.runAllTimersAsync();

        expect(requestedIntervals.at(-1)).toEqual({
            refName: "chr1",
            start: 0,
            end: 1000,
        });
        expect(rows()).toEqual([
            { sample: "A", chrom: "chr1", start: 1, end: 2, score: 3 },
        ]);
    });

    it("reloads when restored URL values are cached but not loaded for the current domain", async () => {
        vi.useFakeTimers();
        vi.stubGlobal("window", {
            setTimeout,
            clearTimeout,
        });

        const { view, setVisibleSamples, setDomain } = createViewStub();
        const source = new BigWigSource(
            {
                type: "bigwig",
                debounceMode: "domain",
                url: {
                    template: "signals/{sample}.bw",
                    values: { expr: "visibleSamples" },
                    field: "sample",
                },
            },
            /** @type {any} */ (view)
        );
        useWorker(source);
        const rows = captureRows(source);

        await source.requestWindow([0, 100]);

        expect(openedUrls).toEqual(["signals/A.bw", "signals/B.bw"]);
        expect(requestedIntervals).toHaveLength(2);

        setVisibleSamples(["B", "A"]);
        await vi.runAllTimersAsync();

        expect(openedUrls).toEqual(["signals/A.bw", "signals/B.bw"]);
        expect(requestedIntervals).toHaveLength(4);
        expect(rows().map((row) => row.sample)).toEqual(["B", "A"]);
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(true);

        setVisibleSamples(["A"]);
        await vi.runAllTimersAsync();

        expect(openedUrls).toEqual(["signals/A.bw", "signals/B.bw"]);
        expect(requestedIntervals).toHaveLength(5);
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(true);

        setDomain([100, 200]);
        const domainChangePromise = source.onDomainChanged([100, 200]);
        await vi.runAllTimersAsync();
        await domainChangePromise;

        expect(requestedIntervals).toHaveLength(5);
        expect(rows()).toEqual([
            { sample: "A", chrom: "chr1", start: 1, end: 2, score: 3 },
        ]);

        setVisibleSamples(["A", "B"]);
        await vi.runAllTimersAsync();

        expect(openedUrls).toEqual(["signals/A.bw", "signals/B.bw"]);
        expect(requestedIntervals).toHaveLength(7);
        expect(rows()).toEqual([
            { sample: "A", chrom: "chr1", start: 1, end: 2, score: 3 },
            { sample: "B", chrom: "chr1", start: 4, end: 5, score: 6 },
        ]);

        setVisibleSamples(["A", "C"]);
        await vi.runAllTimersAsync();

        expect(openedUrls).toEqual([
            "signals/A.bw",
            "signals/B.bw",
            "signals/C.bw",
        ]);
        expect(requestedIntervals).toHaveLength(9);
        expect(rows()).toEqual([
            { sample: "A", chrom: "chr1", start: 1, end: 2, score: 3 },
            { sample: "C", chrom: "chr1", start: 7, end: 8, score: 9 },
        ]);
        setVisibleSamples([]);
        await vi.runAllTimersAsync();
        expect(rows()).toEqual([]);
        expect(source.isDataReadyForDomain({ x: [100, 200] })).toBe(true);
        source.dispose();
    });

    it("aborts every file in a superseded window without reopening the shared file", async () => {
        vi.useFakeTimers();
        const { view, setVisibleSamples } = createViewStub();
        const source = new BigWigSource(
            {
                type: "bigwig",
                url: {
                    template: "signals/{sample}.bw",
                    values: { expr: "visibleSamples" },
                    field: "sample",
                },
            },
            /** @type {any} */ (view)
        );
        useWorker(source);
        const rows = captureRows(source);
        const gate = Promise.withResolvers();
        // Keep both old reads alive even after the selection has changed.
        waitForFeatures
            .mockImplementationOnce(() => gate.promise)
            .mockImplementationOnce(() => gate.promise);
        const pending = source.requestWindow([0, 100]);
        await vi.waitFor(() =>
            expect(waitForFeatures).toHaveBeenCalledTimes(2)
        );
        const first = waitForFeatures.mock.calls.map(
            ([options]) => options.signal
        );
        setVisibleSamples(["C", "B"]);
        await vi.runAllTimersAsync();
        expect(first.every((signal) => signal.aborted)).toBe(true);
        expect(rows().map((row) => row.sample)).toEqual(["C", "B"]);
        gate.resolve();
        await pending;
        await vi.runAllTimersAsync();
        expect(rows().map((row) => row.score)).toEqual([9, 6]);
        expect(openedUrls).toEqual([
            "signals/A.bw",
            "signals/B.bw",
            "signals/C.bw",
        ]);
        source.dispose();
    });

    it("treats maxValues overflow updates as an empty completed lazy source", async () => {
        const { view, setVisibleSamples, loadingStatuses } = createViewStub([
            "A",
        ]);
        const source = new BigWigSource(
            {
                type: "bigwig",
                debounceMode: "domain",
                url: {
                    template: "signals/{sample}.bw",
                    values: { expr: "visibleSamples" },
                    field: "sample",
                    maxValues: 1,
                },
            },
            /** @type {any} */ (view)
        );
        const rows = captureRows(source);

        await source.requestWindow([0, 100]);

        expect(openedUrls).toEqual(["signals/A.bw"]);
        expect(rows()).toEqual([
            { sample: "A", chrom: "chr1", start: 1, end: 2, score: 3 },
        ]);

        setVisibleSamples(["A", "B"]);
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(false);
        expect(loadingStatuses.at(-1)).toEqual({
            status: "loading",
            detail: undefined,
        });
        await source.requestWindow([0, 100]);

        expect(openedUrls).toEqual(["signals/A.bw"]);
        expect(loadingStatuses.at(-1)).toEqual({ status: "complete" });
        expect(rows()).toEqual([]);
    });

    it("skips failed template URLs when configured", async () => {
        const warn = vi
            .spyOn(console, "warn")
            .mockImplementation(() => undefined);
        failingHeaderUrls.add("signals/missing.bw");

        const { view, loadingStatuses } = createViewStub(["A", "missing"]);
        const source = new BigWigSource(
            {
                type: "bigwig",
                debounceMode: "domain",
                url: {
                    template: "signals/{sample}.bw",
                    values: { expr: "visibleSamples" },
                    field: "sample",
                    onLoadError: "skip",
                },
            },
            /** @type {any} */ (view)
        );
        useWorker(source);
        const rows = captureRows(source);

        await source.requestWindow([0, 100]);

        expect(openedUrls).toEqual(["signals/A.bw", "signals/missing.bw"]);
        expect(loadingStatuses.at(-1)).toEqual({ status: "complete" });
        expect(rows()).toEqual([
            { sample: "A", chrom: "chr1", start: 1, end: 2, score: 3 },
        ]);
        expect(warn).toHaveBeenCalledWith(
            expect.stringContaining("Skipping failed URL: signals/missing.bw"),
            expect.any(Error)
        );
        source.dispose();
    });
});
