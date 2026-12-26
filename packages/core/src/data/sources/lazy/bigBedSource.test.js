import {
    assert,
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    onTestFinished,
    vi,
} from "vitest";
import {
    readoutForSource,
    workerFixture,
} from "../../columnar/tests/sourceFixtures.js";
import { isDictionaryColumn } from "../../columnar/dictionaryColumn.js";
import ColumnarReadout from "../../columnarReadout.js";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import ViewParamRuntime from "../../../paramRuntime/viewParamRuntime.js";
import { createBigBedReader } from "./bigBedWindow.js";
import { materializeRows } from "../../columnar/block.js";
import BigBedSource from "./bigBedSource.js";

/** @type {string[]} */
const openedUrls = [];
/** @type {Map<string, { start: number, end: number, rest: string }[]>} */
const featuresByUrl = new Map();
/** @type {{ chrom: string, start: number, end: number }[]} */
const requestedIntervals = [];
/** @type {Set<string>} */
const failingHeaderUrls = new Set();
/** @type {Map<string, string>} */
const autoSqlByUrl = new Map();
/** @type {Map<number, Promise<{ start: number, end: number, rest: string }[]>>} */
const pendingFeatures = new Map();

vi.mock("generic-filehandle2", () => ({
    RemoteFile: class RemoteFile {
        /** @param {string} url */
        constructor(url) {
            this.url = url;
            openedUrls.push(url);
        }
    },
}));

vi.mock("@gmod/bbi", () => ({
    BigBed: class BigBed {
        /** @param {{ filehandle: { url: string } }} options */
        constructor(options) {
            this.url = options.filehandle.url;
        }

        async getHeader() {
            if (failingHeaderUrls.has(this.url)) {
                throw new Error("Missing BigBed");
            }
            return {
                autoSql:
                    autoSqlByUrl.get(this.url) ??
                    `table feature
                "Features"
                (
                    string chrom; "Chromosome"
                    uint chromStart; "Start"
                    uint chromEnd; "End"
                    string name; "Name"
                )`,
            };
        }

        /**
         * @param {string} chrom
         * @param {number} start
         * @param {number} end
         */
        async getFeatures(chrom, start, end) {
            requestedIntervals.push({ chrom, start, end });
            return (
                pendingFeatures.get(start) ??
                featuresByUrl.get(this.url + "#" + chrom) ??
                featuresByUrl.get(this.url) ??
                []
            );
        }
    },
}));

/**
 * @param {string[]} initialVisibleSamples
 */
function createViewStub(initialVisibleSamples = ["A", "B"]) {
    let domain = [0, 100];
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

    const scale = /** @type {any} */ (
        /** @returns {undefined} */ () => undefined
    );
    scale.type = "locus";
    scale.genome = () => ({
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
    });

    scaleResolution = {
        addEventListener: /** @returns {undefined} */ () => undefined,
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
        getBaseUrl: () => "https://example.org/spec/",
        getScaleResolution: () => scaleResolution,
        isVisible: () => true,
        context: {
            addBroadcastListener: /** @returns {undefined} */ () => undefined,
            dataFlow: {
                loadingStatusRegistry: {
                    setSource: (
                        /** @type {any} */ _view,
                        /** @type {import("../../../types/viewContext.js").DataLoadingStatus} */ status,
                        /** @type {string | undefined} */ detail
                    ) => loadingStatuses.push({ status, detail }),
                },
            },
        },
    };
}

describe("BigBedSource", () => {
    beforeEach(() => {
        openedUrls.length = 0;
        requestedIntervals.length = 0;
        failingHeaderUrls.clear();
        autoSqlByUrl.clear();
        pendingFeatures.clear();
        featuresByUrl.clear();
        featuresByUrl.set("https://example.org/spec/features/A.bb", [
            { start: 1, end: 2, rest: "feature A" },
        ]);
        featuresByUrl.set("https://example.org/spec/features/B.bb", [
            { start: 3, end: 4, rest: "feature B" },
        ]);
        featuresByUrl.set("https://example.org/spec/features/C.bb", [
            { start: 5, end: 6, rest: "feature C" },
        ]);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it.each(/** @type {const} */ (["main", "worker"]))(
        "encodes strand labels across successive windows on %s",
        async (execution) => {
            const { factory } = workerFixture();
            const url = "https://example.org/strands.bb";
            autoSqlByUrl.set(
                url,
                `table strands
            "Strand labels"
            (
                string chrom; "Chromosome"
                uint chromStart; "Start"
                uint chromEnd; "End"
                char[1] strand; "Strand"
            )`
            );
            // Use enough repeated values to exercise worker dictionary packing.
            /** @param {number} offset @param {string[]} labels */
            const data = (offset, labels) =>
                Array.from({ length: 512 }, (_, i) => ({
                    start: offset + Math.floor(i / 2),
                    end: offset + Math.floor(i / 2) + 1,
                    rest: labels[i % labels.length],
                }));
            pendingFeatures.set(0, Promise.resolve(data(0, ["+"])));
            pendingFeatures.set(
                500,
                Promise.resolve(data(500, ["-", ".", "", "?"]))
            );
            const { view, context } = await createHeadlessEngine(
                {
                    execution,
                    data: {
                        lazy: {
                            type: "bigbed",
                            url,
                            windowSize: 300,
                            debounce: 0,
                        },
                    },
                    mark: "rect",
                    encoding: {
                        x: {
                            chrom: "chrom",
                            pos: "chromStart",
                            type: "locus",
                            scale: {
                                domain: [0, 300],
                                assembly: {
                                    contigs: [{ name: "chr1", size: 1000 }],
                                },
                            },
                        },
                        x2: { chrom: "chrom", pos: "chromEnd" },
                        color: { field: "strand", type: "nominal" },
                    },
                },
                { contextOptions: { dataflowWorkerFactory: factory } }
            );
            onTestFinished(() => view.disposeSubtree());
            const source = context.dataFlow.dataSources.find(
                (source) => source instanceof BigBedSource
            );
            const unit = view
                .getDescendants()
                .find((view) => view.getDataReadout());
            const readout = unit.getDataReadout();
            assert(readout instanceof ColumnarReadout);
            await source.requestWindow([0, 300]);
            await vi.waitFor(() => expect(readout.getItemCount()).toBe(512));
            const first = readout.snapshot.facets[0].blocks[0].columns.strand;
            expect(isDictionaryColumn(first)).toBe(true);
            expect(unit.getScaleResolution("color").getDomain()).toEqual(["+"]);
            await source.requestWindow([500, 800]);
            await vi.waitFor(() =>
                expect(readout.snapshot.readRow(0)).toMatchObject({
                    strand: "-",
                })
            );
            const second = readout.snapshot.facets[0].blocks[0].columns.strand;
            expect(isDictionaryColumn(second)).toBe(true);
            expect(second).not.toBe(first);
            expect(
                Array.from(
                    { length: 4 },
                    (_, i) => readout.snapshot.readRow(i).strand
                )
            ).toEqual(["-", ".", "", "?"]);
            expect(readout.snapshot.facets[0].metadata.loadedDomain).toEqual([
                500, 800,
            ]);
        }
    );

    it("opens a single normalized URL only when requested", async () => {
        const source = new BigBedSource(
            {
                type: "bigbed",
                url: "features.bb",
            },
            /** @type {any} */ (createViewStub())
        );

        expect(openedUrls).toEqual([]);
        await source.requestWindow([0, 100]);

        expect(openedUrls).toEqual(["https://example.org/spec/features.bb"]);
    });

    it("preserves BED item colors declared as integers", async () => {
        // The ENCODE cCRE schema declares reserved as uint even for RGB triples.
        const url = "https://example.org/items.bb";
        autoSqlByUrl.set(
            url,
            `table items
                "Colored intervals"
                (
                    string chrom; "Chromosome"
                    uint chromStart; "Start"
                    uint chromEnd; "End"
                    string name; "Name"
                    uint score; "Score"
                    char[1] strand; "Strand"
                    uint thickStart; "Thick start"
                    uint thickEnd; "Thick end"
                    uint reserved; "RGB color"
                    string label; "Label"
                )`
        );
        featuresByUrl.set(url, [
            { start: 1, end: 4, rest: "a\t10\t+\t1\t4\t255,0,0\tprom" },
            { start: 7, end: 9, rest: "b\t20\t-\t7\t9\t0\tother" },
            { start: 10, end: 11, rest: "c\t.\t+\t10\t11\t.\tunknown" },
        ]);
        const source = new BigBedSource(
            { type: "bigbed", url },
            /** @type {any} */ (createViewStub())
        );
        const readout = readoutForSource(source);
        await source.requestWindow([0, 100]);
        expect(Array.from(readout.getData())).toMatchObject([
            { reserved: "255,0,0", label: "prom" },
            { reserved: 0, label: "other" },
            { score: NaN, reserved: null, label: "unknown" },
        ]);
    });

    it.each([true, false])(
        "preserves BigBed placeholders (array=%s)",
        async (array) => {
            // An array selects the fallback parser regardless of the requested output.
            const extra = array ? 'int[2] lengths; "Lengths"' : "";
            const suffix = array ? "\t1,2," : "";
            const url = "https://example.org/scores.bb";
            autoSqlByUrl.set(
                url,
                `table scores
                "Scored intervals"
                (
                    string chrom; "Chromosome"
                    uint chromStart; "Start"
                    uint chromEnd; "End"
                    string name; "Name"
                    int score; "Score"
                    float weight; "Weight"
                    string geneName; "Symbol"
                    ${extra}
                )`
            );
            featuresByUrl.set(url, [
                { start: 1, end: 2, rest: "a\t-2\t0.25\tHBB" + suffix },
                { start: 2, end: 3, rest: ".\t.\t\t." + suffix },
                { start: 3, end: 4, rest: "\t\t.\t" + suffix },
                { start: 4, end: 5, rest: "b\t0\t-0.5\tHBA" + suffix },
            ]);
            const source = new BigBedSource(
                { type: "bigbed", url },
                /** @type {any} */ (createViewStub())
            );
            const readout = readoutForSource(source);
            await source.requestWindow([0, 100]);
            const rows = Array.from(readout.getData());
            if (array) expect(rows[0].lengths).toEqual([1, 2]);
            expect(rows).toMatchObject([
                { name: "a", score: -2, weight: 0.25, geneName: "HBB" },
                { name: null, score: NaN, weight: NaN, geneName: null },
                { name: null, score: NaN, weight: NaN, geneName: null },
                { name: "b", score: 0, weight: -0.5, geneName: "HBA" },
            ]);
        }
    );

    it.each(["int", "float"])(
        "preserves sample order, signs and missing values in %s columns",
        async (type) => {
            const url = "https://example.org/samples.bb";
            autoSqlByUrl.set(
                url,
                `table samples
            "Measurements"
            (
                string chrom; "Chromosome"
                uint chromStart; "Start"
                uint chromEnd; "End"
                ${type} a; "Sample A"
                ${type} b; "Sample B"
                ${type} c; "Sample C"
            )`
            );
            featuresByUrl.set(url, [
                { start: 1, end: 2, rest: "0\t30\t-1" },
                { start: 3, end: 4, rest: "42\t.\t100" },
                { start: 5, end: 6, rest: "-0\t+12\t" },
                { start: 7, end: 8, rest: "42" },
                { start: 9, end: 10, rest: "1e2\t-0.125\t12345678901234567" },
            ]);
            const source = new BigBedSource(
                { type: "bigbed", url },
                /** @type {any} */ (createViewStub())
            );
            const readout = readoutForSource(source, { acceptColumns: true });
            const publish = vi.spyOn(source, "acceptColumnBlock");
            await source.requestWindow([0, 100]);
            // A placeholder must not force a numeric sample into a boxed array.
            expect(publish.mock.calls[0][1].columns.b).toBeInstanceOf(
                Float64Array
            );
            expect(Array.from(readout.getData())).toMatchObject([
                { a: 0, b: 30, c: -1 },
                { a: 42, b: NaN, c: 100 },
                { a: -0, b: 12, c: NaN },
                { a: 42, b: NaN, c: NaN },
                { a: 100, b: -0.125, c: Number("12345678901234567") },
            ]);
        }
    );

    it("keeps placeholder fields on BED12 records without AutoSQL", async () => {
        const url = "https://example.org/blocks.bb";
        autoSqlByUrl.set(url, "");
        featuresByUrl.set(url, [
            { start: 1, end: 9, rest: ".\t.\t+\t1\t9\t0\t2\t2,3\t0,5" },
            { start: 11, end: 19, rest: "b\t0\t-\t11\t19\t0\t2\t2,3\t0,5" },
        ]);
        const source = new BigBedSource(
            { type: "bigbed", url },
            /** @type {any} */ (createViewStub())
        );
        const readout = readoutForSource(source);
        await source.requestWindow([0, 100]);
        expect(Array.from(readout.getData())).toMatchObject([
            { name: null, score: NaN, strand: 1, blockSizes: [2, 3] },
            { name: "b", score: 0, strand: -1, blockSizes: [2, 3] },
        ]);
    });

    it("publishes native windows with the same records, descriptor, and coverage as the row path", async () => {
        const url = "https://example.org/spec/features/A.bb";
        autoSqlByUrl.set(
            url,
            `table example
            "Source fields"
            (
                string chrom; "Chromosome"
                uint chromStart; "Start"
                uint chromEnd; "End"
                string name; "Label"
                int score; "Score"
                float weight; "Weight"
            )`
        );
        pendingFeatures.set(
            90,
            Promise.resolve([{ start: 91, end: 92, rest: "first\t-3\t0.125" }])
        );
        pendingFeatures.set(
            0,
            Promise.resolve([{ start: 3, end: 4, rest: "second\t-0\t2.5" }])
        );
        pendingFeatures.set(20, Promise.resolve([]));
        const stale = Promise.withResolvers();
        pendingFeatures.set(10, stale.promise);

        const { context, view } = await createHeadlessEngine({
            data: {
                lazy: {
                    type: "bigbed",
                    metadataParam: "stats",
                    url: {
                        template:
                            "https://example.org/spec/features/{sample}.bb",
                        field: "sample",
                        values: ["A"],
                    },
                },
            },
            mark: "rect",
            encoding: {
                x: {
                    chrom: "chrom",
                    pos: "chromStart",
                    type: "locus",
                    scale: {
                        assembly: {
                            contigs: [
                                { name: "chr1", size: 100 },
                                { name: "chr2", size: 100 },
                            ],
                        },
                    },
                },
                x2: { chrom: "chrom", pos: "chromEnd" },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const source = /** @type {BigBedSource} */ (
            context.dataFlow.dataSources.find(
                (source) => source instanceof BigBedSource
            )
        );
        const publish = vi.spyOn(source, "acceptColumnBlock");
        const readout = view.getDataReadout();

        await source.requestWindow([90, 110]);
        expect(source.paramRuntime.getValue("stats")).toEqual({
            rowCount: 2,
            fileCount: 1,
            windowSpan: 20,
            loadedDomain: [90, 110],
        });
        const rows = Array.from(readout.getData());
        expect(rows).toMatchObject([
            {
                chrom: "chr1",
                chromStart: 91,
                chromEnd: 92,
                name: "first",
                score: -3,
                weight: 0.125,
                sample: "A",
            },
            {
                chrom: "chr2",
                chromStart: 3,
                chromEnd: 4,
                name: "second",
                score: -0,
                weight: 2.5,
                sample: "A",
            },
        ]);
        expect(publish).toHaveBeenCalledExactlyOnceWith(
            { type: "file" },
            expect.objectContaining({
                length: 2,
                columns: expect.objectContaining({
                    chrom: expect.objectContaining({ kind: "dictionary" }),
                    chromStart: Uint32Array.of(91, 3),
                    chromEnd: Uint32Array.of(92, 4),
                }),
            })
        );
        expect(source.getLoadedDomain()).toEqual([90, 110]);

        // Exercise the same handle through the existing adapter.
        source.acceptColumnBlock = undefined;
        await source.requestWindow([90, 110]);
        expect(
            Array.from(readout.getData(), ({ __uniqueId, ...row }) => row)
        ).toStrictEqual(rows.map(({ __uniqueId, ...row }) => row));
        source.acceptColumnBlock = publish;

        const current = source.paramRuntime.getValue("stats");
        const metadata = vi.spyOn(source.view, "setSourceMetadata");
        // A failed pan must preserve coverage even if the readiness check resets.
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        onTestFinished(() => error.mockRestore());
        vi.spyOn(source, "loadWindow").mockRejectedValueOnce(
            new Error("Read failed")
        );
        await source.requestWindow([30, 40]);
        expect(error).toHaveBeenCalledOnce();
        expect(source.paramRuntime.getValue("stats")).toBe(current);

        const superseded = source.requestWindow([10, 20]);
        await vi.waitFor(() =>
            expect(requestedIntervals).toContainEqual({
                chrom: "chr1",
                start: 10,
                end: 20,
            })
        );
        expect(source.paramRuntime.getValue("stats")).toBe(current);
        await source.requestWindow([20, 30]);
        const revision = readout.dataRevision;
        stale.resolve([{ start: 11, end: 12, rest: "stale\t1\t1.0" }]);
        await superseded;

        expect(publish).toHaveBeenCalledTimes(2);
        expect(metadata).toHaveBeenCalledOnce();
        expect(readout.isPublicationReady()).toBe(true);
        expect(readout.getItemCount()).toBe(0);
        expect(readout.dataRevision).toBe(revision);
        expect(source.getLoadedDomain()).toEqual([20, 30]);
        expect(source.paramRuntime.getValue("stats")).toEqual({
            rowCount: 0,
            fileCount: 1,
            windowSpan: 10,
            loadedDomain: [20, 30],
        });
    });

    it.each(/** @type {const} */ (["main", "worker"]))(
        "preserves region and file order with heterogeneous BigBed schemas on %s",
        async (execution) => {
            const url = "https://example.org/spec/features/B.bb";
            autoSqlByUrl.set(
                url,
                `table peaks
              "Peaks"
              (
                  string chrom; "Chromosome"
                  uint chromStart; "Start"
                  uint chromEnd; "End"
                  uint n; "Count"
                  int[n] scores; "Scores"
              )`
            );
            featuresByUrl.set(url, [{ start: 3, end: 4, rest: "2\t42,7," }]);
            const { factory, sent } = workerFixture();
            const { view } = await createHeadlessEngine(
                {
                    execution,
                    data: {
                        lazy: {
                            type: "bigbed",
                            metadataParam: "stats",
                            url: {
                                template:
                                    "https://example.org/spec/features/{sample}.bb",
                                values: ["A", "B"],
                                field: "sample",
                            },
                        },
                    },
                    mark: "point",
                    encoding: {
                        x: {
                            type: "locus",
                            chrom: "chrom",
                            pos: "chromStart",
                            scale: {
                                assembly: {
                                    contigs: [
                                        { name: "chr1", size: 100 },
                                        { name: "chr2", size: 100 },
                                    ],
                                },
                            },
                        },
                    },
                },
                { contextOptions: { dataflowWorkerFactory: factory } }
            );
            onTestFinished(() => view.disposeSubtree());
            const source = /** @type {BigBedSource} */ (view.getDataSource());
            await source.requestWindow([90, 110]);
            const readout = view.getDataReadout();
            await vi.waitFor(() =>
                expect(readout.isPublicationReady()).toBe(true)
            );
            const rows = Array.from(readout.getData());
            expect(rows.map(({ chrom, sample }) => [chrom, sample])).toEqual([
                ["chr1", "A"],
                ["chr1", "B"],
                ["chr2", "A"],
                ["chr2", "B"],
            ]);
            expect(rows[0].name).toBe("feature A");
            expect(rows[0]).not.toHaveProperty("scores");
            expect(rows[1].scores).toEqual([42, 7]);
            expect(source.paramRuntime.getValue("stats")).toMatchObject({
                fileCount: 2,
                rowCount: 4,
                loadedDomain: [90, 110],
            });
            if (execution === "worker") {
                expect(factory).toHaveBeenCalledOnce();
                expect(sent.filter((m) => m.type === "read")).toHaveLength(1);
            }
        }
    );

    it("aggregates native BigBed columns without sending the raw features to the host", async () => {
        const url = "https://example.org/spec/features/A.bb";
        const { factory, sent, replies } = workerFixture();
        const { view } = await createHeadlessEngine(
            {
                execution: "worker",
                assembly: "hg38",
                data: { lazy: { type: "bigbed", url } },
                transform: [
                    { type: "aggregate", groupby: ["chrom", "chromStart"] },
                ],
                mark: "point",
                encoding: {
                    x: {
                        type: "locus",
                        chrom: "chrom",
                        pos: "chromStart",
                        scale: { domain: [0, 100] },
                    },
                },
            },
            { contextOptions: { dataflowWorkerFactory: factory } }
        );
        onTestFinished(() => view.disposeSubtree());
        const source = /** @type {BigBedSource} */ (view.getDataSource());
        await source.requestWindow([0, 100]);
        const readout = view.getDataReadout();
        await vi.waitFor(() => expect(readout.isPublicationReady()).toBe(true));
        expect(Array.from(readout.getData())).toMatchObject([
            { chrom: "chr1", chromStart: 1, count: 1 },
        ]);
        expect(sent.some((m) => m.table)).toBe(false);
        const [{ table }] = replies.find((m) => m.outcome).outcome;
        expect(table[0].blocks[0].columns.name).toBeUndefined();
    });

    /** @param {string} type */
    function scoreSchema(type) {
        return `table feature
            "Measurements"
            (
                string chrom; "Chromosome"
                uint chromStart; "Start"
                uint chromEnd; "End"
                ${type} score; "Score"
            )`;
    }

    it("writes compatible files in region and descriptor order after an empty chunk", async () => {
        const reader = createBigBedReader();
        const files = await Promise.all(
            ["A", "B"].map(async (sample, i) => {
                const url = sample + ".bb";
                autoSqlByUrl.set(url, scoreSchema(i ? "float" : "int"));
                return reader.open({ url, fields: { sample } });
            })
        );
        featuresByUrl.set("B.bb#chr1", [{ start: 91, end: 92, rest: "0.5" }]);
        featuresByUrl.set("A.bb#chr2", [{ start: 2, end: 4, rest: "+12" }]);
        featuresByUrl.set("B.bb#chr2", [{ start: 5, end: 6, rest: "." }]);

        const { block } = await reader.read(
            files.map((file) => file.id),
            {
                regions: [
                    { chrom: "chr1", startPos: 90, endPos: 100 },
                    { chrom: "chr2", startPos: 0, endPos: 10 },
                ],
            },
            { signal: new AbortController().signal }
        );
        assert("columns" in block);
        expect(block.columns.score).toBeInstanceOf(Float64Array);
        expect(Array.from(materializeRows([block]))).toMatchObject([
            { chrom: "chr1", sample: "B", chromStart: 91, score: 0.5 },
            { chrom: "chr2", sample: "A", chromStart: 2, score: 12 },
            { chrom: "chr2", sample: "B", chromStart: 5, score: NaN },
        ]);
    });

    it("keeps per-file conversions when scalar fields share a name", async () => {
        const urls = ["https://example.org/a.bb", "https://example.org/b.bb"];
        for (const [i, url] of urls.entries()) {
            autoSqlByUrl.set(url, scoreSchema(i ? "string" : "int"));
            featuresByUrl.set(url, [{ start: 1, end: 2, rest: "007" }]);
        }

        const source = new BigBedSource(
            { type: "bigbed", url: urls },
            /** @type {any} */ (createViewStub())
        );
        const readout = readoutForSource(source);
        await source.requestWindow([0, 100]);
        expect(Array.from(readout.getData(), (row) => row.score)).toEqual([
            7,
            "007",
        ]);
    });

    it("checks overlapping descriptor values on each emitted row", async () => {
        const reader = createBigBedReader();
        const url = "items.bb";
        const { id } = await reader.open({ url, fields: { name: "same" } });
        const read = () =>
            reader.read(
                [id],
                { regions: [{ chrom: "chr1", startPos: 0, endPos: 100 }] },
                { signal: new AbortController().signal }
            );
        featuresByUrl.set(url, [{ start: 1, end: 3, rest: "same" }]);
        expect((await read()).block.length).toBe(1);
        featuresByUrl.get(url).push({ start: 4, end: 8, rest: "different" });
        await expect(read()).rejects.toThrow(
            'Descriptor field "name" conflicts'
        );
    });

    it("loads multiple descriptors and tags parsed rows", async () => {
        const setSourceMetadata = vi.fn();
        const source = new BigBedSource(
            {
                metadataParam: "stats",
                type: "bigbed",
                debounceMode: "domain",
                url: {
                    template: "features/{sample}.bb",
                    values: ["A", "B"],
                    field: "sample",
                },
            },
            /** @type {any} */ ({ ...createViewStub(), setSourceMetadata })
        );
        const collector = readoutForSource(source, { acceptColumns: false });
        /**
         * Collector observers must see descriptor readiness at completion time.
         * @type {boolean[]}
         */
        const readinessAtCompletion = [];
        collector.observe(() =>
            readinessAtCompletion.push(
                source.isDataReadyForDomain({ x: [0, 100] })
            )
        );

        await source.requestWindow([0, 100]);

        expect(openedUrls).toEqual([
            "https://example.org/spec/features/A.bb",
            "https://example.org/spec/features/B.bb",
        ]);
        expect([...collector.getData()]).toEqual([
            {
                sample: "A",
                chrom: "chr1",
                chromStart: 1,
                chromEnd: 2,
                name: "feature A",
            },
            {
                sample: "B",
                chrom: "chr1",
                chromStart: 3,
                chromEnd: 4,
                name: "feature B",
            },
        ]);
        expect(readinessAtCompletion).toEqual([true]);
        expect(setSourceMetadata).toHaveBeenCalledWith({
            rowCount: 2,
            fileCount: 2,
            windowSpan: 100,
            loadedDomain: [0, 100],
        });
    });

    it("skips failed template URLs when configured", async () => {
        const warn = vi
            .spyOn(console, "warn")
            .mockImplementation(() => undefined);
        failingHeaderUrls.add("https://example.org/spec/features/missing.bb");

        const source = new BigBedSource(
            {
                type: "bigbed",
                debounceMode: "domain",
                url: {
                    template: "features/{sample}.bb",
                    values: ["A", "missing"],
                    field: "sample",
                    onLoadError: "skip",
                },
            },
            /** @type {any} */ (createViewStub())
        );
        const collector = readoutForSource(source, { acceptColumns: false });

        await source.requestWindow([0, 100]);

        expect(openedUrls).toEqual([
            "https://example.org/spec/features/A.bb",
            "https://example.org/spec/features/missing.bb",
        ]);
        expect([...collector.getData()]).toEqual([
            {
                sample: "A",
                chrom: "chr1",
                chromStart: 1,
                chromEnd: 2,
                name: "feature A",
            },
        ]);
        expect(warn).toHaveBeenCalledWith(
            expect.stringContaining(
                "Skipping failed URL: https://example.org/spec/features/missing.bb"
            ),
            expect.any(Error)
        );

        failingHeaderUrls.clear();
        await source.requestWindow([100, 200]);
        expect(
            openedUrls.filter((url) => url.endsWith("missing.bb"))
        ).toHaveLength(2);
    });

    it("does not publish a superseded interval", async () => {
        /** @type {(features: { start: number, end: number, rest: string }[]) => void} */
        let resolveFirst = () => undefined;
        pendingFeatures.set(
            0,
            new Promise((resolve) => {
                resolveFirst = resolve;
            })
        );
        const view = createViewStub(["A"]);
        const source = new BigBedSource(
            { type: "bigbed", debounceMode: "domain", url: "features/A.bb" },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source, { acceptColumns: false });

        const first = source.requestWindow([0, 10]);
        await vi.waitFor(() => expect(requestedIntervals).toHaveLength(1));
        await source.requestWindow([20, 30]);
        resolveFirst([{ start: 7, end: 8, rest: "stale" }]);
        await first;

        expect([...collector.getData()]).toEqual([
            {
                chrom: "chr1",
                chromStart: 1,
                chromEnd: 2,
                name: "feature A",
            },
        ]);
        expect(source.getLoadedDomain()).toEqual([20, 30]);
        expect(view.loadingStatuses.at(-1)).toEqual({
            status: "complete",
            detail: undefined,
        });
    });

    it("reloads when restored URL values are cached but not loaded for the current domain", async () => {
        vi.useFakeTimers();
        vi.stubGlobal("window", {
            setTimeout,
            clearTimeout,
        });

        const view = createViewStub();
        const source = new BigBedSource(
            {
                type: "bigbed",
                debounceMode: "domain",
                url: {
                    template: "features/{sample}.bb",
                    values: { expr: "visibleSamples" },
                    field: "sample",
                },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source, { acceptColumns: false });
        const features = () =>
            Array.from(collector.getData(), (row) => [row.sample, row.name]);

        await source.requestWindow([0, 100]);

        expect(openedUrls).toEqual([
            "https://example.org/spec/features/A.bb",
            "https://example.org/spec/features/B.bb",
        ]);
        expect(requestedIntervals).toHaveLength(2);

        view.setVisibleSamples(["B", "A"]);
        await vi.runAllTimersAsync();

        expect(openedUrls).toEqual([
            "https://example.org/spec/features/A.bb",
            "https://example.org/spec/features/B.bb",
        ]);
        expect(requestedIntervals).toHaveLength(4);
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(true);

        view.setVisibleSamples(["A"]);
        await vi.runAllTimersAsync();

        expect(requestedIntervals).toHaveLength(5);
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(true);

        source.onDomainChanged([100, 200]);
        await vi.runAllTimersAsync();

        expect(requestedIntervals).toHaveLength(5);
        expect(features()).toEqual([["A", "feature A"]]);

        view.setVisibleSamples([]);
        await vi.runAllTimersAsync();

        expect(requestedIntervals).toHaveLength(5);
        expect(features()).toEqual([]);
        expect(source.isViewportReady()).toBe(true);

        view.setVisibleSamples(["A", "B"]);
        await vi.runAllTimersAsync();

        expect(openedUrls).toEqual([
            "https://example.org/spec/features/A.bb",
            "https://example.org/spec/features/B.bb",
        ]);
        expect(requestedIntervals).toHaveLength(7);
        expect(features()).toEqual([
            ["A", "feature A"],
            ["B", "feature B"],
        ]);

        view.setVisibleSamples(["A", "C"]);
        await vi.runAllTimersAsync();

        expect(openedUrls).toEqual([
            "https://example.org/spec/features/A.bb",
            "https://example.org/spec/features/B.bb",
            "https://example.org/spec/features/C.bb",
        ]);
        expect(requestedIntervals).toHaveLength(9);
        expect(features()).toEqual([
            ["A", "feature A"],
            ["C", "feature C"],
        ]);
    });

    it("treats maxValues overflow as an empty completed lazy source", async () => {
        const view = createViewStub(["A", "B"]);
        const source = new BigBedSource(
            {
                type: "bigbed",
                debounceMode: "domain",
                url: {
                    template: "features/{sample}.bb",
                    values: { expr: "visibleSamples" },
                    field: "sample",
                    maxValues: 1,
                },
            },
            /** @type {any} */ (view)
        );
        const collector = readoutForSource(source, { acceptColumns: false });

        await source.requestWindow([0, 100]);

        expect(openedUrls).toEqual([]);
        expect(view.loadingStatuses.at(-1)).toEqual({ status: "complete" });
        expect([...collector.getData()]).toEqual([]);
    });
});
