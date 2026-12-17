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
    captureSource,
    readSourceRows,
} from "../../columnar/tests/sourceFixtures.js";
import ViewParamRuntime from "../../../paramRuntime/viewParamRuntime.js";
import { isDictionaryColumn } from "../../columnar/dictionaryColumn.js";
import ColumnarReadout from "../../columnarReadout.js";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import TabixTsvSource from "./tabixTsvSource.js";

/** @type {Map<string, string[]>} */
const linesByUrl = new Map();
/** @type {Map<string, string>} */
const indexUrlByUrl = new Map();
/** @type {string[]} */
const openedUrls = [];
/** @type {{ chrom: string, start: number, end: number }[]} */
const requestedIntervals = [];
/** @type {Map<string, string>} */
const headerByUrl = new Map();
/** @type {Set<string>} */
const failingHeaderUrls = new Set();

vi.mock("generic-filehandle2", () => ({
    RemoteFile: class RemoteFile {
        /** @param {string} url */
        constructor(url) {
            this.url = url;
        }
    },
}));

vi.mock("@gmod/tabix", () => ({
    TabixIndexedFile: class TabixIndexedFile {
        /** @param {{ filehandle: { url: string }, tbiFilehandle: { url: string } }} options */
        constructor(options) {
            this.url = options.filehandle.url;
            this.indexUrl = options.tbiFilehandle.url;
            openedUrls.push(this.url);
            indexUrlByUrl.set(this.url, this.indexUrl);
        }

        async getHeader() {
            if (failingHeaderUrls.has(this.url)) {
                throw new Error("Missing Tabix file");
            }
            return headerByUrl.get(this.url) ?? "#chrom\tstart\tend\tvalue";
        }

        async getReferenceSequenceNames() {
            return Array.from(
                new Set(
                    (linesByUrl.get(this.url) ?? []).map(
                        (line) => line.split("\t")[0]
                    )
                )
            );
        }

        /**
         * @param {string} chrom
         * @param {number} startPos
         * @param {number} endPos
         * @param {{ lineCallback: (line: string) => void }} options
         */
        async getLines(chrom, startPos, endPos, options) {
            requestedIntervals.push({ chrom, start: startPos, end: endPos });
            for (const line of linesByUrl.get(this.url) ?? []) {
                options.lineCallback(line);
            }
        }
    },
}));

function createViewStub() {
    /** @type {{ status: import("../../../types/viewContext.js").DataLoadingStatus, detail?: string }[]} */
    const loadingStatuses = [];
    /** @type {any} */
    let scaleResolution;
    const paramRuntime = new ViewParamRuntime(
        () => undefined,
        () => scaleResolution
    );
    const setVisibleCancers = paramRuntime.allocateSetter("visibleCancers", [
        "ovarian",
        "breast",
    ]);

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
        getAxisLength: () => 100,
        getDomain: () => [0, 100],
        getScale: () => scale,
    };

    return {
        paramRuntime,
        setVisibleCancers,
        loadingStatuses,
        getBaseUrl: () => "",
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

describe("TabixSource", () => {
    beforeEach(() => {
        linesByUrl.clear();
        indexUrlByUrl.clear();
        openedUrls.length = 0;
        requestedIntervals.length = 0;
        headerByUrl.clear();
        failingHeaderUrls.clear();
        linesByUrl.set("variants/ovarian.vcf.gz", ["chr1\t1\t2\tA"]);
        linesByUrl.set("variants/breast.vcf.gz", ["chr1\t3\t4\tB"]);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("encodes annotated categories independently for each file in a lazy publication", async () => {
        for (const [file, labels] of [
            ["A", ["exon", "gene"]],
            ["B", ["gene", "UTR"]],
        ]) {
            linesByUrl.set(
                "https://example.org/" + file + ".tsv.gz",
                Array.from(
                    { length: 160 },
                    (_, i) =>
                        `chr1\t${i}\t${i + 1}\t${labels[i % labels.length]}`
                )
            );
        }
        const { view, context } = await createHeadlessEngine({
            baseUrl: "https://example.org/",
            data: {
                lazy: {
                    type: "tabix",
                    url: {
                        template: "{part}.tsv.gz",
                        field: "part",
                        values: ["A", "B"],
                    },
                    debounce: 0,
                },
            },
            mark: "point",
            encoding: {
                x: {
                    field: "start",
                    type: "locus",
                    scale: {
                        domain: [0, 200],
                        assembly: { contigs: [{ name: "chr1", size: 1000 }] },
                    },
                },
                color: { field: "value", type: "nominal" },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const source = context.dataFlow.dataSources.find(
            (source) => source instanceof TabixTsvSource
        );
        await source.requestInterval([0, 200]);
        const unit = view
            .getDescendants()
            .find((view) => view.getDataReadout());
        const readout = unit.getDataReadout();
        assert(readout instanceof ColumnarReadout);
        const { blocks } = readout.snapshot.facets[0];
        expect(
            blocks.every((block) => isDictionaryColumn(block.columns.value))
        ).toBe(true);
        expect(
            Array.from(new Set(blocks.map((block) => block.file)))
        ).toMatchObject([
            { url: "https://example.org/A.tsv.gz" },
            { url: "https://example.org/B.tsv.gz" },
        ]);
        expect(unit.getScaleResolution("color").getDomain()).toEqual([
            "exon",
            "gene",
            "UTR",
        ]);
        expect(
            Array.from(readout.getData()).find((row) => row.part === "B")
        ).toMatchObject({
            part: "B",
            value: "gene",
        });
    });

    it("loads multiple URL/index descriptors and tags parsed rows", async () => {
        const source = new TabixTsvSource(
            /** @type {any} */ ({
                type: "tabix",
                debounceMode: "domain",
                url: {
                    template: "variants/{cancer}.vcf.gz",
                    values: { expr: "visibleCancers" },
                    field: "cancer",
                },
                indexUrl: {
                    template: "variants/{cancer}.vcf.gz.tbi",
                },
            }),
            /** @type {any} */ (createViewStub())
        );
        const publications = captureSource(source);

        await source.requestInterval([0, 100]);

        expect(indexUrlByUrl).toEqual(
            new Map([
                ["variants/ovarian.vcf.gz", "variants/ovarian.vcf.gz.tbi"],
                ["variants/breast.vcf.gz", "variants/breast.vcf.gz.tbi"],
            ])
        );
        expect(readSourceRows(publications)).toEqual([
            {
                cancer: "ovarian",
                chrom: "chr1",
                start: 1,
                end: 2,
                value: "A",
            },
            {
                cancer: "breast",
                chrom: "chr1",
                start: 3,
                end: 4,
                value: "B",
            },
        ]);
    });

    it("publishes once across file batches and genomic chunks, including empty replacements", async () => {
        const view = createViewStub();
        const genome = view.getScaleResolution().getScale().genome();
        genome.continuousToDiscreteChromosomeIntervals = () => [
            { chrom: "chr1", startPos: 0, endPos: 50 },
            { chrom: "chr1", startPos: 50, endPos: 100 },
        ];
        const source = new TabixTsvSource(
            {
                url: ["variants/ovarian.vcf.gz", "variants/breast.vcf.gz"],
            },
            /** @type {any} */ (view)
        );
        const publications = captureSource(source);

        await source.requestInterval([0, 100]);
        expect(readSourceRows(publications)).toHaveLength(4);
        expect(publications.map(({ status }) => status)).toEqual([
            "pending",
            "ready",
        ]);
        expect(publications.at(-1)).toMatchObject({
            loadedDomain: [0, 100],
            files: [
                { file: { url: "variants/ovarian.vcf.gz" } },
                { file: { url: "variants/breast.vcf.gz" } },
            ],
        });

        linesByUrl.clear();
        await source.requestInterval([100, 200]);
        expect(readSourceRows(publications)).toEqual([]);
        expect(publications.map(({ status }) => status)).toEqual([
            "pending",
            "ready",
            "pending",
            "ready",
        ]);
        expect(publications.at(-1)).toMatchObject({ loadedDomain: [100, 200] });
        source.dispose();
    });

    it("can expand URL templates without attaching fields", async () => {
        linesByUrl.set("variants/patient1.vcf.gz", ["chr1\t5\t6\tC"]);

        const source = new TabixTsvSource(
            /** @type {any} */ ({
                type: "tabix",
                debounceMode: "domain",
                url: {
                    template: "variants/{patient}.vcf.gz",
                    values: ["patient1"],
                    field: "patient",
                    attach: false,
                },
            }),
            /** @type {any} */ (createViewStub())
        );
        const publications = captureSource(source);

        await source.requestInterval([0, 100]);

        expect(readSourceRows(publications)).toEqual([
            {
                chrom: "chr1",
                start: 5,
                end: 6,
                value: "C",
            },
        ]);
    });

    it("skips failed template URLs when configured", async () => {
        const warn = vi
            .spyOn(console, "warn")
            .mockImplementation(() => undefined);
        failingHeaderUrls.add("variants/missing.vcf.gz");

        const source = new TabixTsvSource(
            /** @type {any} */ ({
                type: "tabix",
                debounceMode: "domain",
                url: {
                    template: "variants/{cancer}.vcf.gz",
                    values: ["ovarian", "missing"],
                    field: "cancer",
                    onLoadError: "skip",
                },
                indexUrl: {
                    template: "variants/{cancer}.vcf.gz.tbi",
                },
            }),
            /** @type {any} */ (createViewStub())
        );
        const publications = captureSource(source);

        await source.requestInterval([0, 100]);

        expect(indexUrlByUrl).toEqual(
            new Map([
                ["variants/ovarian.vcf.gz", "variants/ovarian.vcf.gz.tbi"],
                ["variants/missing.vcf.gz", "variants/missing.vcf.gz.tbi"],
            ])
        );
        expect(readSourceRows(publications)).toEqual([
            {
                cancer: "ovarian",
                chrom: "chr1",
                start: 1,
                end: 2,
                value: "A",
            },
        ]);
        expect(warn).toHaveBeenCalledWith(
            expect.stringContaining(
                "Skipping failed URL: variants/missing.vcf.gz"
            ),
            expect.any(Error)
        );
    });

    it("propagates separate file batches for Tabix partitions with different columns", async () => {
        headerByUrl.set(
            "variants/patient1.tsv.gz",
            "#chrom\tstart\tend\tS1_ref\tS1_alt"
        );
        headerByUrl.set(
            "variants/patient2.tsv.gz",
            "#chrom\tstart\tend\tS2_ref\tS2_alt"
        );
        linesByUrl.set("variants/patient1.tsv.gz", ["chr1\t1\t2\t10\t11"]);
        linesByUrl.set("variants/patient2.tsv.gz", ["chr1\t3\t4\t20\t21"]);

        const { view, context } = await createHeadlessEngine({
            data: {
                lazy: {
                    type: "tabix",
                    debounceMode: "domain",
                    url: {
                        template: "variants/{patient}.tsv.gz",
                        values: ["patient1", "patient2"],
                        field: "patient",
                    },
                },
            },
            transform: [
                {
                    type: "regexFold",
                    columnRegex: ["(.+)_ref", "(.+)_alt"],
                    asKey: "sample",
                    asValue: ["ref", "alt"],
                },
            ],
            mark: "point",
            encoding: {
                x: {
                    field: "start",
                    type: "locus",
                    axis: null,
                    scale: {
                        assembly: { contigs: [{ name: "chr1", size: 1000 }] },
                        domain: [0, 100],
                    },
                },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const source = context.dataFlow.dataSources.find(
            (source) => source instanceof TabixTsvSource
        );
        await source.requestInterval([0, 100]);

        expect([...view.getDataReadout().getData()]).toMatchObject([
            {
                patient: "patient1",
                chrom: "chr1",
                start: 1,
                end: 2,
                sample: "S1",
                ref: 10,
                alt: 11,
            },
            {
                patient: "patient2",
                chrom: "chr1",
                start: 3,
                end: 4,
                sample: "S2",
                ref: 20,
                alt: 21,
            },
        ]);
    });

    it("keeps a covered publication and replays recent windows on backtracking", async () => {
        vi.useFakeTimers();
        vi.stubGlobal("window", { setTimeout, clearTimeout });
        const source = new TabixTsvSource(
            {
                url: "variants/ovarian.vcf.gz",
                windowSize: 160,
                windowCacheSize: 2,
                debounceMode: "window",
            },
            /** @type {any} */ (createViewStub())
        );
        onTestFinished(() => source.dispose());
        const publications = captureSource(source);

        /** @param {number[]} domain */
        const pan = async (domain) => {
            source.onDomainChanged(domain);
            await vi.runAllTimersAsync();
            await vi.dynamicImportSettled();
        };
        await pan([100, 180]);
        const first = source.getLoadedDomain();
        const end = first[1];
        expect(end).toBeGreaterThan(180);

        // A queued replacement also covers the return trip. Keep the original.
        source.onDomainChanged([end - 30, end + 1]);
        await pan([end - 30, end - 1]);
        expect(publications.map((p) => p.status)).toEqual(["pending", "ready"]);
        expect(requestedIntervals).toHaveLength(1);

        linesByUrl.clear();
        await pan([400, 480]);
        expect(readSourceRows(publications)).toEqual([]);
        await pan([110, 170]);
        expect(source.getLoadedDomain()).toEqual(first);
        expect(readSourceRows(publications)).toMatchObject([{ value: "A" }]);
        expect(requestedIntervals).toHaveLength(2);

        await pan([700, 780]);
        await pan([400, 480]);
        expect(requestedIntervals).toHaveLength(4);
    });

    it("keeps the overview while replacing detail windows at the same resolution", async () => {
        vi.useFakeTimers();
        vi.stubGlobal("window", { setTimeout, clearTimeout });
        const view = createViewStub();
        const size = view.paramRuntime.allocateSetter("size", 1000);
        const source = new TabixTsvSource(
            {
                url: "variants/ovarian.vcf.gz",
                windowSize: { expr: "size" },
                windowCacheSize: 2,
            },
            /** @type {any} */ (view)
        );
        onTestFinished(() => source.dispose());
        const publications = captureSource(source);
        await source.requestInterval([0, 1000]);
        const overview = publications.at(-1);
        size(100);
        await vi.runAllTimersAsync();
        source.onDomainChanged([500, 600]);
        await vi.runAllTimersAsync();
        size(1000);
        await vi.runAllTimersAsync();
        expect(requestedIntervals).toHaveLength(3);
        const replay = publications.at(-1);
        assert(overview.status === "ready" && replay.status === "ready");
        expect(overview.reuseKey).toBeDefined();
        expect(replay.reuseKey).toBe(overview.reuseKey);
    });

    it("reuses handles but respects file order in cached windows", async () => {
        vi.useFakeTimers();
        vi.stubGlobal("window", {
            setTimeout,
            clearTimeout,
        });

        const view = createViewStub();
        const source = new TabixTsvSource(
            /** @type {any} */ ({
                type: "tabix",
                debounceMode: "domain",
                windowCacheSize: 2,
                url: {
                    template: "variants/{cancer}.vcf.gz",
                    values: { expr: "visibleCancers" },
                    field: "cancer",
                },
            }),
            /** @type {any} */ (view)
        );

        onTestFinished(() => source.dispose());
        const publications = captureSource(source);
        source.onDomainChanged([0, 100]);
        await vi.runAllTimersAsync();
        await vi.dynamicImportSettled();

        expect(openedUrls).toEqual([
            "variants/ovarian.vcf.gz",
            "variants/breast.vcf.gz",
        ]);
        expect(requestedIntervals).toHaveLength(2);

        view.setVisibleCancers(["breast", "ovarian"]);
        await vi.runAllTimersAsync();

        expect(openedUrls).toEqual([
            "variants/ovarian.vcf.gz",
            "variants/breast.vcf.gz",
        ]);
        expect(requestedIntervals).toHaveLength(4);
        expect(source.isDataReadyForDomain({ x: [0, 100] })).toBe(true);
        expect(readSourceRows(publications)).toMatchObject([
            { value: "B" },
            { value: "A" },
        ]);

        view.setVisibleCancers(["ovarian", "breast"]);
        await vi.runAllTimersAsync();
        expect(requestedIntervals).toHaveLength(4);
        expect(readSourceRows(publications)).toMatchObject([
            { value: "A" },
            { value: "B" },
        ]);
    });

    it("treats maxValues overflow as an empty completed lazy source", async () => {
        const view = createViewStub();
        const source = new TabixTsvSource(
            /** @type {any} */ ({
                type: "tabix",
                debounceMode: "domain",
                url: {
                    template: "variants/{cancer}.vcf.gz",
                    values: { expr: "visibleCancers" },
                    field: "cancer",
                    maxValues: 1,
                },
            }),
            /** @type {any} */ (view)
        );
        const publications = captureSource(source);

        await source.requestInterval([0, 100]);

        expect(openedUrls).toEqual([]);
        expect(view.loadingStatuses.at(-1)).toEqual({ status: "complete" });
        expect(readSourceRows(publications)).toEqual([]);
    });
});
