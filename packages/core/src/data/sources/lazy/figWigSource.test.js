import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { materializeRow } from "../../columnar/block.js";
import ViewParamRuntime from "../../../paramRuntime/viewParamRuntime.js";
import FigWigSource from "./figWigSource.js";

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

        close = vi.fn(async () => {});

        /** @param {any[]} regions @param {any} options */
        async getBinsMulti(regions, options) {
            queries.push({ regions, options });
            if (failQuery) throw new Error("Broken chunk");
            if (options.requireSummaries && !summariesAvailable) {
                throw new Error("Required summaries unavailable");
            }
            const names = /** @type {string[]} */ (
                options.tracks ?? ["A", "B"]
            );
            if (names.some((name) => !["A", "B"].includes(name))) {
                throw new Error("Unknown track");
            }
            const result = regions.map((region) => {
                const n = Math.ceil(
                    (region.end - region.start) / options.binSize
                );
                return {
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
                    tracks: names.map((name) => ({
                        track: { name },
                        values: Float64Array.from(
                            { length: n },
                            (_, i) =>
                                [0, NaN, Infinity, -1, name === "A" ? 2 : 3][
                                    i % 5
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
        paramRuntime,
        getBaseUrl: () => "",
        getScaleResolution: () => scaleResolution,
        context: {
            dataFlow: {
                loadingStatusRegistry: {
                    setSourceActivity: vi.fn(),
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
        const source = new FigWigSource(
            { type: "figwig", url: "signals.fw", debounce: 0, ...params },
            /** @type {any} */ (view)
        );
        const publish = vi.fn(
            (
                /** @type {import("../../../types/flowBatch.js").FileBatch} */ _file,
                /** @type {import("../../columnar/block.js").Block} */ _block
            ) => {}
        );
        source.acceptColumnBlock = publish;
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

    it("reports delayed progress for the batched reader and processes before publishing", async () => {
        const { create, view } = createFixture();
        const { source, publish } = create({ mode: "exact" });
        const { setSourceActivity } =
            view.context.dataFlow.loadingStatusRegistry;
        const finished = Promise.withResolvers();
        delayQuery = async (result) => {
            await finished.promise;
            return result;
        };

        const loading = source.requestInterval([0, 100]);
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
        await source.requestInterval([0, 100]);

        expect(publish.mock.lastCall?.[1].columns.start).toBeInstanceOf(
            Uint32Array
        );
        expect(publish.mock.lastCall?.[1].columns.end).toBeInstanceOf(
            Uint32Array
        );
        expect(new Set(rows().map((d) => d.sampleId))).toEqual(
            new Set(["A", "B"])
        );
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
        await source.requestInterval([0, 100]);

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
        await source.requestInterval([1400, 3500]);

        expect(queries[0].regions).toMatchObject([
            { chromosome: "chr1", end: 1500 },
            { chromosome: "chr2", start: 0, end: 1000 },
        ]);
        expect(queries[0].regions[0].start).toBeGreaterThanOrEqual(0);
        expect(queries[0].regions[0].start).toBeLessThanOrEqual(1400);
        expect(new Set(rows().map((d) => d.chrom))).toEqual(
            new Set(["chr1", "chr2"])
        );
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
        const { create, setTracks, paramRuntime } = createFixture();
        const { source, rows } = create({ tracks: { expr: "visibleSamples" } });
        await source.requestInterval([0, 100]);

        setTracks(["B"]);
        await paramRuntime.whenPropagated();
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(false);
        expect(readers[0].close).not.toHaveBeenCalled();
        await vi.runAllTimersAsync();
        expect(new Set(rows().map((d) => d.sampleId))).toEqual(new Set(["B"]));

        const queryCount = queries.length;
        setTracks([]);
        await vi.runAllTimersAsync();
        expect(rows()).toEqual([]);
        expect(queries).toHaveLength(queryCount);
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(true);

        setTracks(["B", "A"]);
        await vi.runAllTimersAsync();
        expect(new Set(rows().map((d) => d.sampleId))).toEqual(
            new Set(["B", "A"])
        );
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
        const pending = source.requestInterval([0, 100]);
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
        await source.requestInterval([0, 100]);
        expect(statuses.at(-1)).toMatchObject({
            status: "error",
            detail: "Missing Figwig",
        });
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(false);
        expect(readers[0].close).toHaveBeenCalledOnce();

        failHeader = false;
        failQuery = true;
        await source.requestInterval([0, 100]);
        expect(statuses.at(-1)).toMatchObject({
            status: "error",
            detail: "Broken chunk",
        });
        failQuery = false;
        await source.requestInterval([0, 100]);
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
        const request = source.requestInterval([0, 100]);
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
        const request = source.requestInterval([0, 100]);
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

    it("reloads at changed viewport resolution and pixelsPerBin, reopening only for URL changes", async () => {
        const { create, setAxisLength, setPixels, setUrl } = createFixture();
        const { source } = create({
            url: { expr: "signalUrl" },
            pixelsPerBin: { expr: "pixels" },
        });
        await source.requestInterval([0, 100]);
        expect(queries.at(-1).options.binSize).toBe(1);
        setAxisLength(20);
        await source.requestInterval([0, 100]);
        expect(queries.at(-1).options.binSize).toBe(5);
        setPixels(2);
        await vi.runAllTimersAsync();
        expect(queries.at(-1).options.binSize).toBe(10);
        expect(readers).toHaveLength(1);
        setUrl("other.fw");
        await vi.runAllTimersAsync();
        expect(readers.map((reader) => reader.url)).toEqual([
            "signals.fw",
            "other.fw",
        ]);
        source.dispose();
        await source.whenDisposed();
        expect(
            readers.every((reader) => reader.close.mock.calls.length === 1)
        ).toBe(true);
    });

    it.each([1, 100, 1000])(
        "bounds prefetch for an axis of %i pixels and reuses coverage while panning inside it",
        async (axisLength) => {
            const { create, setAxisLength } = createFixture();
            setAxisLength(axisLength);
            const { source } = create({ pixelsPerBin: 1 });
            const domain = [1437, 2437];
            await source.requestInterval(domain);

            const loaded = /** @type {number[]} */ (source.getLoadedDomain());
            expect(loaded[0]).toBeLessThanOrEqual(domain[0]);
            expect(loaded[1]).toBeGreaterThanOrEqual(domain[1]);
            expect(loaded[1] - loaded[0]).toBeLessThanOrEqual(1250);

            // Same-span navigation inside published coverage must not repeat decoding.
            const shifted = [domain[0] + 1, domain[1] + 1];
            await source.requestInterval(shifted);
            expect(queries).toHaveLength(1);
            expect(source.isDataReadyForDomain({ x: shifted })).toBe(true);
            source.dispose();
        }
    );

    it("reloads changed resolution in the same bounded window and retries failed loads", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { create, setAxisLength, statuses } = createFixture();
        const { source } = create({ mode: "exact", pixelsPerBin: 1 });
        const domain = [1437, 2437];
        await source.requestInterval(domain);
        const regions = queries[0].regions;
        expect(queries[0].options.binSize).toBe(10);

        setAxisLength(1);
        failQuery = true;
        await source.requestInterval(domain);
        expect(queries).toHaveLength(2);
        expect(queries[1].regions).toEqual(regions);
        expect(queries[1].options.binSize).toBe(1000);
        expect(statuses.at(-1).status).toBe("error");
        expect(source.isDataReadyForDomain({ x: domain })).toBe(false);

        failQuery = false;
        await source.requestInterval(domain);
        expect(queries).toHaveLength(3);
        expect(queries[2].options.binSize).toBe(1000);
        expect(source.isDataReadyForDomain({ x: domain })).toBe(true);
        expect(readers).toHaveLength(1);
        source.dispose();
    });

    it("uses required aligned summaries at coarse fast resolution and clips published bins", async () => {
        const { create, setAxisLength } = createFixture();
        setAxisLength(10);
        const { source, rows } = create({ mode: "fast", pixelsPerBin: 1 });
        await source.requestInterval([1400, 3500]);

        const { regions, options } = queries[0];
        expect(options).toMatchObject({
            binSize: 256,
            aggregation: "mean",
            missing: "zero",
            requireSummaries: true,
        });
        expect(regions.map((r) => r.chromosome)).toEqual(["chr1", "chr2"]);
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
        await source.requestInterval([1600, 2400]);

        expect(queries[0].regions).toEqual([
            { chromosome: "chr2", start: 0, end: 1000 },
        ]);
        expect(rows()).toEqual([
            { chrom: "chr2", start: 0, end: 400, score: 0, sampleId: "A" },
            { chrom: "chr2", start: 0, end: 400, score: 0, sampleId: "B" },
        ]);
        source.dispose();
    });

    it("switches modes and fine/coarse resolutions reactively while retaining the reader", async () => {
        const { create, setMode, setTracks, setDomain, setAxisLength } =
            createFixture();
        setDomain([0, 3000]);
        setAxisLength(10);
        const { source, rows } = create({
            mode: { expr: "signalMode" },
            tracks: { expr: "visibleSamples" },
            pixelsPerBin: 1,
            maxSummaryPixels: 0,
        });
        await source.requestInterval([0, 3000]);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 300,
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

        setAxisLength(3000 / 128);
        await source.requestInterval([0, 3000]);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 128,
            requireSummaries: true,
        });
        setAxisLength(24);
        await source.requestInterval([0, 3000]);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 125,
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
        await source.requestInterval([0, 3200]);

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
        await source.requestInterval([0, 3200]);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 128,
            requireSummaries: true,
        });

        // Both spans request 32-base raw bins, but a summary exceeds four pixels
        // at 3199 bases. The summary threshold uses the unrounded viewport scale.
        await source.requestInterval([0, 3199]);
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
            await source.requestInterval([0, /** @type {number} */ (span)]);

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
        const { source } = create({
            mode: "fast",
            pixelsPerBin: 1,
            maxSummaryPixels: { expr: "summaryPixels" },
        });
        await source.requestInterval([0, 3200]);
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
        expect(queries).toHaveLength(3);
        expect(queries.at(-1).options).toMatchObject({
            binSize: 128,
            missing: "zero",
            requireSummaries: true,
        });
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
        await source.requestInterval([0, 1000]);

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
                    values: ["wrong"],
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
            await source.requestInterval([0, 100]);
            expect(statuses.at(-1).status).toBe("error");
            expect(statuses.at(-1).detail).toContain(detail);
            expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(false);
            source.dispose();
        }
    );
});
