import {
    afterEach,
    beforeEach,
    describe,
    expect,
    onTestFinished,
    test,
    vi,
} from "vitest";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import { createViewMutationApi } from "../../../view/viewMutationApi.js";
import ViewParamRuntime from "../../../paramRuntime/viewParamRuntime.js";
import { resolveScopedEmbedParam } from "../../../paramRuntime/embedParamApi.js";
import { isDictionaryColumn } from "../../columnar/dictionaryColumn.js";
import { isLazyStringColumn } from "../../columnar/lazyStringColumn.js";
import { isList } from "../../columnar/nestedColumns.js";
import {
    readoutForSource,
    workerFixture,
} from "../../columnar/tests/sourceFixtures.js";
import BamSource, { createBamReadDatum, createTagFields } from "./bamSource.js";

/** @type {{ chrom: string, start: number, end: number }[]} */
const requestedIntervals = [];
let referenceName = "chr1";
/** @type {{ bam: string, bai: string }[]} */
const openedFiles = [];
/** @type {import("@gmod/bam").BamRecord[]} */
let records;
/** @type {Promise<void> | undefined} */
let pendingHeader;

vi.mock("generic-filehandle2", () => ({
    RemoteFile: class RemoteFile {
        /** @param {string} url */
        constructor(url) {
            this.url = url;
        }
    },
}));

vi.mock("@gmod/bam", () => ({
    BamFile: class BamFile {
        indexToChr = [{ refName: referenceName }];

        /** @param {{ bamFilehandle: { url: string }, baiFilehandle: { url: string } }} options */
        constructor(options) {
            openedFiles.push({
                bam: options.bamFilehandle.url,
                bai: options.baiFilehandle.url,
            });
        }

        async getHeader() {
            await pendingHeader;
            return {};
        }

        /**
         * @param {string} chrom
         * @param {number} start
         * @param {number} end
         * @returns {Promise<import("@gmod/bam").BamRecord[]>}
         */
        async getRecordsForRange(chrom, start, end) {
            requestedIntervals.push({ chrom, start, end });
            return records;
        }
    },
}));

/**
 * @typedef {object} FakeBamRecord
 * @prop {number} start
 * @prop {number} end
 * @prop {string} name
 * @prop {string} CIGAR
 * @prop {number | undefined} mq
 * @prop {number} strand
 * @prop {string} seq
 * @prop {import("@gmod/bam").BamRecord["qual"]} qual
 * @prop {number} flags
 * @prop {(tag: string) => string | number | undefined} getTag
 * @prop {() => boolean} isPaired
 * @prop {() => boolean} isProperlyPaired
 * @prop {() => boolean} isDuplicate
 * @prop {() => boolean} isFailedQc
 * @prop {() => boolean} isSecondary
 * @prop {() => boolean} isSupplementary
 */

/** @param {string} name @param {string} seq */
function bamStrings(name, seq) {
    const header = new TextEncoder().encode("_" + name + "\0");
    const byteArray = new Uint8Array(header.length + Math.ceil(seq.length / 2));
    byteArray.set(header);
    for (let i = 0; i < seq.length; i++) {
        const code = "=ACMGRSVTWYHKDBN".indexOf(seq[i]);
        byteArray[header.length + (i >> 1)] |= code << (i % 2 ? 0 : 4);
    }
    return {
        name,
        seq,
        b0: 1,
        read_name_length: name.length + 1,
        byteArray,
        seq_length: seq.length,
        seqStart: header.length,
    };
}

/**
 * @param {number} initialWindowSize
 */
function createViewStub(initialWindowSize = 300) {
    /** @type {any} */
    let scaleResolution;
    const paramRuntime = new ViewParamRuntime(
        () => undefined,
        () => scaleResolution
    );
    const setWindowSize = paramRuntime.allocateSetter(
        "windowSize",
        /** @type {number | undefined} */ (initialWindowSize)
    );
    const setUrl = paramRuntime.allocateSetter("bamUrl", "reads.bam");
    const setIndexUrl = paramRuntime.allocateSetter("baiUrl", "reads.bai");

    const scale = /** @type {any} */ (
        /** @returns {undefined} */ () => undefined
    );
    scale.type = "locus";
    scale.genome = () => ({
        totalSize: 1000,
        hasChrPrefix: () => true,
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
        removeEventListener: /** @returns {undefined} */ () => undefined,
        getDomain: () => [0, 200],
        getScale: () => scale,
    };

    return {
        paramRuntime,
        setWindowSize,
        setUrl,
        setIndexUrl,
        getBaseUrl: () => "https://example.org/spec/",
        getScaleResolution: () => scaleResolution,
        isVisible: () => true,
        context: {
            addBroadcastListener: /** @returns {undefined} */ () => undefined,
            removeBroadcastListener: /** @returns {undefined} */ () =>
                undefined,
            dataFlow: {
                loadingStatusRegistry: {
                    setSource: /** @returns {undefined} */ () => undefined,
                    setSourceActivity: vi.fn(),
                },
            },
        },
    };
}

describe("BamSource", () => {
    beforeEach(() => {
        referenceName = "chr1";
        requestedIntervals.length = 0;
        openedFiles.length = 0;
        records = [];
        pendingHeader = undefined;
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    test("shows index loading only while the current viewport waits for setup", async () => {
        vi.useFakeTimers();
        const view = createViewStub();
        const { setSourceActivity } =
            view.context.dataFlow.loadingStatusRegistry;
        const source = new BamSource(
            { type: "bam", url: "reads.bam" },
            /** @type {any} */ (view)
        );
        readoutForSource(source);
        const header = Promise.withResolvers();
        pendingHeader = header.promise;

        const superseded = source.requestWindow([0, 100]);
        // The index timer starts after the lazy reader modules have loaded.
        await vi.dynamicImportSettled();
        await vi.advanceTimersByTimeAsync(200);
        const current = source.requestWindow([100, 200]);
        await vi.advanceTimersByTimeAsync(499);
        expect(setSourceActivity).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        expect(setSourceActivity).toHaveBeenCalledExactlyOnceWith(source, {
            phase: "index",
        });

        header.resolve();
        await Promise.all([superseded, current]);
        expect(setSourceActivity).toHaveBeenLastCalledWith(source, {
            phase: "download",
        });
        setSourceActivity.mockClear();

        await source.requestWindow([200, 300]);
        await vi.advanceTimersByTimeAsync(500);
        expect(openedFiles).toHaveLength(1);
        expect(setSourceActivity).not.toHaveBeenCalled();
        source.dispose();
    });

    test("reloads when expression-driven window size changes", async () => {
        vi.useFakeTimers();
        vi.stubGlobal("window", {
            setTimeout,
            clearTimeout,
        });

        const view = createViewStub(100);
        const source = new BamSource(
            {
                type: "bam",
                url: "reads.bam",
                debounce: 0,
                windowSize: { expr: "windowSize" },
            },
            /** @type {any} */ (view)
        );

        const domainChange = source.onDomainChanged([0, 200]);
        await vi.runAllTimersAsync();
        await domainChange;
        await Promise.resolve();

        expect(requestedIntervals).toEqual([]);

        view.setWindowSize(300);
        await Promise.resolve();
        await Promise.resolve();
        await vi.runAllTimersAsync();
        await Promise.resolve();

        expect(requestedIntervals).toEqual([
            { chrom: "chr1", start: 0, end: 300 },
        ]);
    });

    test.each([undefined, NaN])(
        "skips a queued BAM read when the window size evaluates to %s",
        async (windowSize) => {
            vi.useFakeTimers();
            const view = createViewStub();
            const source = new BamSource(
                {
                    type: "bam",
                    url: "reads.bam",
                    debounceMode: "window",
                    windowSize: { expr: "windowSize" },
                },
                /** @type {any} */ (view)
            );

            source.onDomainChanged([0, 200]);
            view.setWindowSize(windowSize);
            await view.paramRuntime.whenPropagated();
            await vi.runAllTimersAsync();

            expect(openedFiles).toEqual([]);
            source.dispose();
        }
    );

    test.each(
        /** @type {[string, "domain" | "window", number[]][]} */ ([
            ["zooming out during domain debounce", "domain", [0, 500]],
            ["zooming out during window debounce", "window", [0, 500]],
            ["panning past the genome", "window", [1050, 1100]],
        ])
    )(
        "clears the URL reload status after %s",
        async (_, debounceMode, domain) => {
            vi.useFakeTimers();
            const view = createViewStub();
            const report = vi.spyOn(
                view.context.dataFlow.loadingStatusRegistry,
                "setSource"
            );
            const source = new BamSource(
                {
                    type: "bam",
                    url: { expr: "bamUrl" },
                    debounceMode,
                    windowSize: 300,
                },
                /** @type {any} */ (view)
            );

            view.setUrl("other.bam");
            await view.paramRuntime.whenPropagated();
            expect(report).toHaveBeenLastCalledWith(
                source,
                "loading",
                undefined,
                undefined,
                undefined
            );

            source.onDomainChanged(domain);
            await vi.runAllTimersAsync();

            expect(openedFiles).toEqual([]);
            expect(report).toHaveBeenLastCalledWith(
                source,
                "complete",
                undefined,
                undefined,
                undefined
            );
            source.dispose();
        }
    );

    test("replaces the handle once with a grouped URL pair", async () => {
        const view = createViewStub();
        const source = new BamSource(
            {
                type: "bam",
                url: { expr: "bamUrl" },
                indexUrl: { expr: "baiUrl" },
                debounce: 0,
                debounceMode: "window",
                windowSize: 100,
            },
            /** @type {any} */ (view)
        );
        openedFiles.length = 0;

        view.paramRuntime.runInTransaction(() => {
            view.setUrl("other.bam");
            view.setIndexUrl("other.bai");
        });
        await view.paramRuntime.whenPropagated();
        await source.requestWindow([0, 100]);

        expect(openedFiles).toEqual([
            {
                bam: "https://example.org/spec/other.bam",
                bai: "https://example.org/spec/other.bai",
            },
        ]);
    });

    test("keeps spanning reads and duplicates when panning", async () => {
        useBamRecord();
        const [record] = records;
        /** @param {number} start */
        const read = (start) =>
            /** @type {import("@gmod/bam").BamRecord} */ ({
                ...record,
                start,
                end: start + 2,
            });
        const source = new BamSource(
            { type: "bam", url: "reads.bam", windowSize: 100 },
            /** @type {any} */ (createViewStub())
        );
        onTestFinished(() => source.dispose());
        const readout = readoutForSource(source);

        records = [read(20), read(99), record, record];
        await source.requestWindow([0, 200]);
        records = [read(99), record, record, read(230)];
        await source.requestWindow([100, 300]);

        expect(requestedIntervals).toEqual([
            { chrom: "chr1", start: 0, end: 200 },
            { chrom: "chr1", start: 100, end: 300 },
        ]);
        expect(Array.from(readout.getData(), (row) => row.start)).toEqual([
            99, 100, 100, 230,
        ]);
        expect(source.getLoadedDomain()).toEqual([100, 300]);
    });

    test("selects covered reads before debounce and cancels superseded windows", async () => {
        vi.useFakeTimers();
        useBamRecord();
        const [record] = records;
        // The middle two cross or sit on the left edge. The others touch
        // the interval without overlapping it.
        records = [
            [50, 100],
            [90, 101],
            [100, 100],
            [200, 202],
        ].map(([start, end]) =>
            Object.assign(Object.create(record), { start, end })
        );
        const view = createViewStub(300);
        const source = new BamSource(
            {
                type: "bam",
                url: { expr: "bamUrl" },
                indexUrl: { expr: "baiUrl" },
                windowSize: { expr: "windowSize" },
                debounceMode: "window",
            },
            /** @type {any} */ (view)
        );
        onTestFinished(() => source.dispose());
        const readout = readoutForSource(source);
        const starts = () => Array.from(readout.getData(), (row) => row.start);
        await source.requestWindow([0, 300], 300);
        source.onDomainChanged([90, 120]);
        view.setWindowSize(100);
        await view.paramRuntime.whenPropagated();
        expect(source.getLoadedDomain()).toEqual([0, 200]);
        source.onDomainChanged([110, 120]);
        expect(source.getLoadedDomain()).toEqual([100, 200]);
        expect(starts()).toEqual([90, 100]);

        source.onDomainChanged([295, 305]);
        expect(source.getLoadedDomain()).toEqual([100, 200]);
        source.onDomainChanged([220, 230]);
        await vi.runAllTimersAsync();
        expect(requestedIntervals).toHaveLength(1);
        expect(starts()).toEqual([200]);

        // A pending wider request can cover the new viewport too. Returning
        // to an already cached bin must still supersede it.
        const pending = source.requestWindow([200, 400], 100);
        source.onDomainChanged([220, 230]);
        await pending;
        expect(requestedIntervals).toHaveLength(1);

        view.setWindowSize(300);
        await view.paramRuntime.whenPropagated();
        expect(starts()).toEqual([50, 90, 100, 200]);
        records = [];
        view.setIndexUrl("replacement.bai");
        await view.paramRuntime.whenPropagated();
        await vi.runAllTimersAsync();
        expect(openedFiles.at(-1).bai).toContain("replacement.bai");
        expect(starts()).toEqual([]);
    });

    test("publishes owned BAM values including unavailable and missing fields", async () => {
        const qualities = Uint8Array.of(30, 31, 32, 255);
        /** @type {Record<string, string | number>} */
        const tags = { MD: "10A13", HP: 1, CB: "AACGT", NM: 2 };
        const strings = bamStrings("read1", "ACGT");
        /** @type {FakeBamRecord} */
        const record = {
            start: 100,
            end: 125,
            ...strings,
            CIGAR: "10M2I13M",
            mq: 60,
            strand: 1,
            qual: qualities,
            flags: 99,
            getTag: (tag) => tags[tag],
            isPaired: () => true,
            isProperlyPaired: () => true,
            isDuplicate: () => false,
            isFailedQc: () => false,
            isSecondary: () => false,
            isSupplementary: () => false,
        };

        records = [
            record,
            { ...record, qual: null, strand: -1, mq: undefined, CIGAR: "" },
            { ...record, qual: new Uint8Array(), isSupplementary: () => true },
        ].map(
            (read) =>
                /** @type {import("@gmod/bam").BamRecord} */ (
                    /** @type {unknown} */ (read)
                )
        );
        const source = new BamSource(
            { type: "bam", url: "reads.bam", tags: ["HP", "CB", "XX"] },
            /** @type {any} */ (createViewStub())
        );
        const readout = readoutForSource(source);
        await source.requestWindow([90, 150]);
        const { name, seq, qual, isSupplementary } =
            readout.snapshot.facets[0].blocks[0].columns;
        expect(isLazyStringColumn(name)).toBe(true);
        expect(isLazyStringColumn(seq)).toBe(true);
        expect(isDictionaryColumn(isSupplementary)).toBe(true);
        if (!isList(qual)) throw new Error("Expected packed quality scores.");
        expect(qual.values).toEqual(Uint8Array.of(30, 31, 32, 255));

        const single = createBamReadDatum("chr1", records[0], source.tagFields);
        // The reader can release its buffers before any tooltip reads a row.
        strings.byteArray.fill(0);
        qualities[0] = 0;
        const [first, missing, empty] = readout.getData();
        expect(single).toStrictEqual(first);
        expect(first).toStrictEqual({
            chrom: "chr1",
            start: 100,
            end: 125,
            name: "read1",
            cigar: "10M2I13M",
            mapq: 60,
            strand: "+",
            seq: "ACGT",
            qual: [30, 31, 32, 255],
            md: "10A13",
            flags: 99,
            isPaired: true,
            isProperPair: true,
            isDuplicate: false,
            isQcFail: false,
            isSecondary: false,
            isSupplementary: false,
            tag_HP: 1,
            tag_CB: "AACGT",
            tag_XX: undefined,
        });
        expect(Object.hasOwn(missing, "qual")).toBe(true);
        expect(missing).toMatchObject({
            strand: "-",
            mapq: undefined,
            cigar: "*",
            qual: undefined,
        });
        expect(empty.qual).toEqual([]);
        expect(empty.isSupplementary).toBe(true);
        source.dispose();
    });

    test("decodes mixed read lengths without exposing padding", async () => {
        useBamRecord();
        const sequences = ["GTA", "", "=ACMGRSVTWYHKDBN", "ACG".repeat(501)];
        records = sequences.map(
            (seq, i) =>
                /** @type {import("@gmod/bam").BamRecord} */ ({
                    ...records[0],
                    ...bamStrings("r" + i, seq),
                })
        );
        const source = new BamSource(
            { type: "bam", url: "reads.bam" },
            /** @type {any} */ (createViewStub())
        );
        onTestFinished(() => source.dispose());
        const readout = readoutForSource(source);
        await source.requestWindow([90, 150]);
        expect(Array.from(readout.getData(), (row) => row.seq)).toEqual(
            sequences
        );
    });

    test("preserves single-operation CIGARs across changes in length, opcode and mapping", async () => {
        /** @type {typeof import("@gmod/bam")} */
        const { BamRecord } = await vi.importActual("@gmod/bam");

        // Use the reader's actual offsets and reference spans. SEQ is absent.
        /** @param {number} length @param {number} [op] @param {number} [flags] */
        function read(length, op = 0, flags = 0) {
            const bytes = new Uint8Array(42);
            const view = new DataView(bytes.buffer);
            view.setUint32(0, bytes.length - 4, true);
            view.setInt32(8, 100, true);
            bytes[12] = 2; // NUL-terminated name
            bytes[16] = 1; // One CIGAR operation
            bytes[18] = flags;
            bytes[36] = 42; // "*"
            view.setUint32(38, (length << 4) | op, true);
            return new BamRecord(bytes, 0, bytes.length - 1, 0, view);
        }

        records = [read(75), read(75), read(151), read(12, 7), read(25, 0, 4)];
        const source = new BamSource(
            { type: "bam", url: "reads.bam" },
            /** @type {any} */ (createViewStub())
        );
        onTestFinished(() => source.dispose());
        const readout = readoutForSource(source);
        await source.requestWindow([90, 150]);
        expect(Array.from(readout.getData(), (row) => row.cigar)).toEqual([
            "75M",
            "75M",
            "151M",
            "12=",
            "25M",
        ]);
    });

    test("keeps chromosome labels across a window spanning two contigs", async () => {
        useBamRecord();
        const view = createViewStub();
        const scale = view.getScaleResolution().getScale();
        const genome = scale.genome();
        scale.genome = () => ({
            ...genome,
            continuousToDiscreteChromosomeIntervals: () => [
                { chrom: "chr1", startPos: 90, endPos: 150 },
                { chrom: "chr2", startPos: 0, endPos: 120 },
            ],
        });
        const source = new BamSource(
            { type: "bam", url: "reads.bam" },
            /** @type {any} */ (view)
        );
        onTestFinished(() => source.dispose());
        const readout = readoutForSource(source);
        await source.requestWindow([90, 270]);
        expect(Array.from(readout.getData(), (row) => row.chrom)).toEqual([
            "chr1",
            "chr2",
        ]);
    });

    function useBamRecord() {
        /** @type {string[]} */
        const decoded = [];
        /** @type {Record<string, string | number>} */
        const tags = { MD: "0A1", HP: 1 };
        const strings = bamStrings("read1", "TC");
        /** @type {FakeBamRecord & ReturnType<typeof bamStrings> & {num_cigar_ops: number}} */
        const record = {
            start: 100,
            end: 102,
            num_cigar_ops: 3,
            ...strings,
            get b0() {
                decoded.push("name");
                return strings.b0;
            },
            get CIGAR() {
                decoded.push("cigar");
                return "1H1X1=";
            },
            mq: 60,
            strand: 1,
            get seqStart() {
                decoded.push("seq");
                return strings.seqStart;
            },
            get qual() {
                decoded.push("qual");
                return Uint8Array.of(30, 31);
            },
            flags: 0,
            getTag(tag) {
                decoded.push(tag === "MD" ? "md" : "tag_" + tag);
                return tags[tag];
            },
            isPaired: () => false,
            isProperlyPaired: () => false,
            isDuplicate: () => false,
            isFailedQc: () => false,
            isSecondary: () => false,
            isSupplementary: () => false,
        };
        records = [
            /** @type {import("@gmod/bam").BamRecord} */ (
                /** @type {unknown} */ (record)
            ),
        ];
        return decoded;
    }

    const metadataSource = /** @type {const} */ ({
        type: "bam",
        url: "reads.bam",
        metadataParam: "bam",
    });

    test("publishes the matching BAM statistics before a derived filter runs", async () => {
        const decoded = useBamRecord();
        const [record] = records;
        const { view } = await createHeadlessEngine({
            assembly: "hg38",
            data: { lazy: metadataSource },
            params: [
                { name: "detail", expr: "bam.totalBases < 4" },
                {
                    name: "covered",
                    expr: "bam.loadedDomain != null && bam.loadedDomain[0] <= domain('x')[0] && domain('x')[1] <= bam.loadedDomain[1]",
                },
            ],
            transform: [
                { type: "project", fields: ["chrom", "start"] },
                { type: "filter", expr: "detail" },
            ],
            mark: "point",
            encoding: {
                x: {
                    chrom: "chrom",
                    pos: "start",
                    type: "locus",
                    scale: { domain: [96, 120] },
                },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const source = /** @type {BamSource} */ (view.getDataSource());
        const readout = view.getDataReadout();
        const api = resolveScopedEmbedParam(view, "bam");
        const empty = {
            readCount: 0,
            totalBases: 0,
            cigarOpCount: 0,
            windowSpan: 0,
            loadedDomain: /** @type {null} */ (null),
        };
        expect(api.getValue()).toEqual(empty);
        expect(view.paramRuntime.getValue("covered")).toBe(false);
        expect(() => api.setValue(0)).toThrow(/Cannot set/);
        expect(view.paramRuntime.paramConfigs.get("bam")).toMatchObject({
            persist: false,
        });

        // A late parameter update would briefly admit both reads or hide the singleton.
        /** @type {unknown[]} */
        const published = [];
        onTestFinished(
            readout.observe(() =>
                published.push([api.getValue(), readout.getItemCount()])
            )
        );
        records = [record, record];
        await source.requestWindow([90, 150]);
        expect(view.paramRuntime.getValue("covered")).toBe(true);
        expect(Object.isFrozen(api.getValue())).toBe(true);
        expect(
            Object.isFrozen(source.paramRuntime.getValue("bam").loadedDomain)
        ).toBe(true);
        records = [record];
        const superseded = source.requestWindow([100, 200]);
        await Promise.all([superseded, source.requestWindow([95, 140])]);
        records = [];
        await source.requestWindow([200, 300]);
        expect(view.paramRuntime.getValue("covered")).toBe(false);

        const pair = {
            readCount: 2,
            totalBases: 4,
            cigarOpCount: 6,
            windowSpan: 60,
            loadedDomain: [90, 150],
        };
        const single = {
            readCount: 1,
            totalBases: 2,
            cigarOpCount: 3,
            windowSpan: 45,
            loadedDomain: [95, 140],
        };
        expect(published).toEqual([
            [pair, 0],
            [single, 1],
            [{ ...empty, windowSpan: 100, loadedDomain: [200, 300] }, 0],
        ]);
        expect(decoded).toEqual([]);
    });

    test("rejects a BAM metadata writer on a coordinate lookup side input", async () => {
        await expect(
            createHeadlessEngine({
                data: { values: [{ start: 1 }] },
                transform: [
                    {
                        type: "coordinateLookup",
                        from: { data: { lazy: metadataSource } },
                        key: "start",
                        values: ["end"],
                    },
                ],
                mark: "point",
            })
        ).rejects.toThrow(/metadataParam/);
    });

    const allFields = [
        "name",
        "cigar",
        "seq",
        "qual",
        "md",
        "tag_HP",
        "tag_XX",
    ];
    test.each(
        /** @type {{name: string, transform: import("../../../spec/transform.js").TransformParams[], decoded: string[], output?: object, error?: RegExp}[]} */ ([
            {
                name: "coordinate projection",
                transform: [{ type: "project", fields: ["chrom", "start"] }],
                decoded: [],
            },
            {
                name: "projection with read details and a tag",
                transform: [
                    {
                        type: "project",
                        fields: [
                            "chrom",
                            "start",
                            "name",
                            "cigar",
                            "seq",
                            "md",
                            "tag_HP",
                        ],
                    },
                ],
                decoded: ["name", "cigar", "seq", "md", "tag_HP"],
                output: {
                    name: "read1",
                    cigar: "1H1X1=",
                    seq: "TC",
                    md: "0A1",
                    tag_HP: 1,
                },
            },
            {
                name: "requested MD tag without the built-in md field",
                transform: [
                    { type: "project", fields: ["chrom", "start", "tag_MD"] },
                ],
                decoded: ["md"],
                output: { tag_MD: "0A1" },
            },
            {
                name: "nested quality projection",
                transform: [
                    { type: "project", exclude: ["seq"] },
                    {
                        type: "project",
                        fields: ["chrom", "start", "qual[0]"],
                        as: ["chrom", "start", "baseScore"],
                    },
                ],
                decoded: ["qual"],
                output: { baseScore: 30 },
            },
            {
                name: "exclusion and filter before projection",
                transform: [
                    { type: "project", exclude: ["seq"] },
                    { type: "filter", expr: "datum.qual[0] === 30" },
                    { type: "project", fields: ["chrom", "start"] },
                ],
                decoded: allFields,
            },
            {
                name: "leading projection with an unknown field",
                transform: [
                    { type: "project", fields: ["chrom", "start", "mapqq"] },
                ],
                decoded: allFields,
                error: /Invalid field "mapqq".*cigar.*tag_HP/,
            },
            {
                name: "filter with an unknown field",
                transform: [
                    { type: "filter", expr: "datum.mapqq > 0" },
                    { type: "aggregate", groupby: ["chrom", "start"] },
                ],
                decoded: allFields,
                error: /Invalid field "mapqq".*cigar.*tag_HP/,
            },
            {
                // Formula narrows replayable collectors only.
                name: "collector-only mapping before projection",
                transform: [
                    { type: "formula", expr: "datum.start + 1", as: "next" },
                    { type: "project", fields: ["chrom", "start", "next"] },
                ],
                decoded: allFields,
            },
            {
                name: "publication before a summary",
                transform: [
                    { type: "publish", dataset: "raw" },
                    { type: "aggregate", groupby: ["chrom", "start"] },
                ],
                decoded: allFields,
                output: { count: 1 },
            },
            {
                name: "CIGAR summary filtered by a tag",
                transform: [
                    { type: "filter", expr: "datum.tag_HP === 1" },
                    { type: "flattenCigar" },
                    { type: "aggregate", groupby: ["chrom", "start"] },
                ],
                decoded: ["cigar", "tag_HP"],
                output: { count: 3 },
            },
            {
                name: "mismatch summary",
                transform: [
                    { type: "alignmentMismatches" },
                    {
                        type: "aggregate",
                        groupby: ["chrom", "start", "base", "refBase"],
                    },
                ],
                decoded: ["cigar", "seq", "md", "qual"],
                output: { base: "T", refBase: "A", count: 1 },
            },
        ])
    )(
        "honors field requirements for a $name",
        async ({ transform, decoded, output, error }) => {
            const reads = useBamRecord();
            const { view } = await createHeadlessEngine({
                assembly: "hg38",
                data: {
                    lazy: {
                        type: "bam",
                        url: "reads.bam",
                        tags: ["HP", "XX", "MD"],
                    },
                },
                transform,
                mark: "point",
                encoding: {
                    x: {
                        chrom: "chrom",
                        pos: "start",
                        type: "locus",
                        scale: { domain: [90, 150] },
                    },
                },
            });
            onTestFinished(() => view.disposeSubtree());
            const source = /** @type {BamSource} */ (view.getDataSource());
            if (error) vi.spyOn(console, "error").mockImplementation(() => {});
            await source.requestWindow([90, 150]);
            expect(reads.toSorted()).toEqual(decoded.toSorted());
            if (error) {
                expect(console.error).toHaveBeenCalledWith(
                    expect.objectContaining({
                        message: expect.stringMatching(error),
                    })
                );
                return;
            }
            const [row] = view.getDataReadout().getData();
            expect(row).toMatchObject({ chrom: "chr1", start: 100, ...output });
        }
    );

    test("reuses only the current worker's accepted BAM window", async () => {
        useBamRecord();
        const [record] = records;
        records.push(
            Object.assign(Object.create(record), { start: 210, end: 212 })
        );
        const { factory } = workerFixture();
        const { view } = await createHeadlessEngine(
            {
                assembly: "hg38",
                execution: "worker",
                params: [{ name: "size", value: 300 }],
                data: {
                    lazy: {
                        type: "bam",
                        url: "reads.bam",
                        windowSize: { expr: "size" },
                        debounce: 0,
                    },
                },
                transform: [
                    {
                        type: "project",
                        fields: ["chrom", "start", "end", "md", "seq", "cigar"],
                    },
                    { type: "alignmentMismatches" },
                ],
                mark: "point",
                encoding: {
                    x: {
                        type: "locus",
                        chrom: "chrom",
                        pos: "start",
                        scale: { domain: [100, 120] },
                    },
                },
            },
            {
                contextOptions: {
                    dataflowWorkerFactory: factory,
                    reportError: vi.fn(),
                },
            }
        );
        onTestFinished(() => view.disposeSubtree());
        const source = /** @type {BamSource} */ (view.getDataSource());
        const readout = view.getDataReadout();
        const starts = () => Array.from(readout.getData(), (row) => row.start);
        await source.requestWindow([0, 300], 300);
        await vi.waitFor(() => expect(starts()).toEqual([100, 210]));
        view.paramRuntime.setValue("size", 100);
        view.paramRuntime.flushNow();
        await vi.waitFor(() => expect(starts()).toEqual([100]));
        source.onDomainChanged([220, 230]);
        await vi.waitFor(() => expect(starts()).toEqual([210]));
        expect(requestedIntervals).toHaveLength(1);

        records = [];
        source.onDomainChanged([320, 330]);
        expect(starts()).toEqual([210]);
        await vi.waitFor(() => expect(starts()).toEqual([]));
        expect(requestedIntervals.at(-1)).toMatchObject({
            start: 300,
            end: 400,
        });

        // Even while idle, the cached block belongs to the failed worker.
        factory.mock.results[0].value.onmessageerror();
        await vi.waitFor(() =>
            expect(source.getLoadedDomain()).toBeUndefined()
        );
        view.paramRuntime.setValue("size", 50);
        view.paramRuntime.flushNow();
        expect(factory).toHaveBeenCalledOnce();
    });

    test("runs BAM projection and CIGAR expansion in the reader worker", async () => {
        const decoded = useBamRecord();
        referenceName = "1";
        const { factory, sent, replies } = workerFixture();
        const { view } = await createHeadlessEngine(
            {
                assembly: "hg38",
                execution: "worker",
                data: {
                    lazy: {
                        ...metadataSource,
                        indexUrl: "indexes/reads.bai",
                        tags: ["HP", "XX"],
                    },
                },
                params: [{ name: "minimum", value: 0 }],
                transform: [
                    {
                        type: "project",
                        fields: [
                            "chrom",
                            "start",
                            "end",
                            "name",
                            "seq",
                            "cigar",
                            "tag_HP",
                        ],
                    },
                    { type: "filter", expr: "bam.readCount > minimum" },
                    { type: "pileup", start: "start", end: "end" },
                    { type: "window", ops: ["row_number"], as: ["alignment"] },
                    { type: "flattenCigar" },
                ],
                mark: "point",
                encoding: {
                    x: {
                        type: "locus",
                        chrom: "chrom",
                        pos: "cigarStart",
                        scale: { domain: [90, 150] },
                    },
                },
            },
            { contextOptions: { dataflowWorkerFactory: factory } }
        );
        onTestFinished(() => view.disposeSubtree());
        const source = /** @type {BamSource} */ (view.getDataSource());
        const readout = view.getDataReadout();
        await source.requestWindow([90, 150]);
        await vi.waitFor(() => expect(readout.isPublicationReady()).toBe(true));
        expect(openedFiles).toEqual([
            {
                bam: "https://site.test/charts/reads.bam",
                bai: "https://site.test/charts/indexes/reads.bai",
            },
        ]);
        expect(decoded.toSorted()).toEqual(["cigar", "name", "seq", "tag_HP"]);
        expect(requestedIntervals[0].chrom).toBe("1");
        const rows = Array.from(readout.getData());
        expect(rows).toHaveLength(3);
        // The alignment number survives expansion. Picking still addresses each operation.
        expect(rows.map((row) => row.alignment)).toEqual([1, 1, 1]);
        for (const row of rows) {
            expect(readout.findDatumByUniqueId(row.__uniqueId)?.cigarOp).toBe(
                row.cigarOp
            );
        }
        expect(rows.at(-1)).toMatchObject({
            chrom: "chr1",
            name: "read1",
            seq: "TC",
            tag_HP: 1,
            lane: 0,
            cigarStart: 101,
        });
        expect(replies.find((m) => m.resident).resident).toEqual({
            stats: { readCount: 1, totalBases: 2, cigarOpCount: 3 },
        });
        expect(sent.some((m) => m.table)).toBe(false);

        view.paramRuntime.setValue("minimum", 1);
        view.paramRuntime.flushNow();
        await vi.waitFor(() => expect(readout.getItemCount()).toBe(0));
        expect(requestedIntervals).toHaveLength(1);
    });

    test("shares BAM strings across filtered and reordered CIGAR rows in worker replies", async () => {
        useBamRecord();
        // Keep enough operations after filtering to exercise worker packing.
        const cigars = ["1M1I".repeat(512), "2M", "3M"];
        const tags = ["0A".repeat(512) + "0", undefined, null];
        records = cigars.map((CIGAR, i) =>
            Object.assign({}, records[0], {
                CIGAR,
                mq: i,
                getTag: () => tags[i],
            })
        );
        const { factory, replies } = workerFixture();

        /** @param {"main" | "worker"} execution */
        async function expand(execution) {
            const { view } = await createHeadlessEngine(
                {
                    assembly: "hg38",
                    execution,
                    data: {
                        lazy: { type: "bam", url: "reads.bam", tags: ["MD"] },
                    },
                    transform: [
                        {
                            type: "flattenCigar",
                            copyFields: [
                                "chrom",
                                "mapq",
                                "cigar",
                                "md",
                                "tag_MD",
                            ],
                        },
                        { type: "filter", expr: "datum.cigarOp === 'M'" },
                        {
                            type: "collect",
                            sort: { field: "mapq", order: "descending" },
                        },
                    ],
                    mark: "point",
                    encoding: {
                        x: {
                            type: "locus",
                            chrom: "chrom",
                            pos: "cigarStart",
                            scale: { domain: [90, 150] },
                        },
                    },
                },
                { contextOptions: { dataflowWorkerFactory: factory } }
            );
            onTestFinished(() => view.disposeSubtree());
            const source = /** @type {BamSource} */ (view.getDataSource());
            const readout = view.getDataReadout();
            await source.requestWindow([90, 150]);
            await vi.waitFor(() =>
                expect(readout.isPublicationReady()).toBe(true)
            );
            return Array.from(readout.getData(), ({ cigar, md }) => [
                cigar,
                md,
            ]);
        }

        const local = await expand("main");
        const remote = await expand("worker");
        expect(local).toHaveLength(514);
        expect(local.slice(0, 3)).toStrictEqual([
            ["3M", null],
            ["2M", undefined],
            [cigars[0], tags[0]],
        ]);
        expect(remote).toStrictEqual(local);

        const reply = replies.find((r) => Array.isArray(r.outcome));
        const { columns } = reply.outcome[0].table[0].blocks[0];
        expect(columns.cigar.backing.data).toStrictEqual(cigars);
        expect(columns.md.backing.data).toStrictEqual(tags);
        expect(columns.tag_MD.backing).toBe(columns.md.backing);
    });

    test("keeps shared BAM rows ready when a new view requests quality", async () => {
        useBamRecord();
        const { view } = await createHeadlessEngine({
            assembly: "hg38",
            data: { lazy: { type: "bam", url: "reads.bam", debounce: 0 } },
            transform: [{ type: "filter", expr: "datum.start > 0" }],
            encoding: {
                x: {
                    chrom: "chrom",
                    pos: "start",
                    type: "locus",
                    scale: { domain: [90, 150] },
                },
            },
            layer: [
                {
                    name: "reads",
                    mark: "point",
                    transform: [
                        { type: "project", fields: ["chrom", "start"] },
                    ],
                },
            ],
        });
        onTestFinished(() => view.disposeSubtree());
        const source = /** @type {BamSource} */ (view.getDataSource());
        await source.requestWindow([90, 150]);
        const readout = (/** @type {string} */ name) =>
            view
                .getDescendants()
                .find((child) => child.name === name)
                .getDataReadout();
        const [read] = readout("reads").getData();

        await createViewMutationApi({ viewRoot: view }).insert("root", {
            name: "scores",
            mark: "point",
            transform: [{ type: "filter", expr: "datum.qual[0] === 30" }],
        });

        expect(Array.from(readout("reads").getData())).toEqual([read]);
        const [score] = readout("scores").getData();
        expect(score.qual).toEqual([30, 31]);
        expect(requestedIntervals).toHaveLength(1);
    });

    test("validates and deduplicates SAM tag names", () => {
        expect(createTagFields(undefined)).toEqual([]);
        expect(createTagFields(["HP", "HP"])).toEqual([["tag_HP", "HP"]]);
        expect(() => createTagFields(["H"])).toThrow(/Invalid SAM tag/);
        expect(() => createTagFields(["1A"])).toThrow(/Invalid SAM tag/);
        expect(() => createTagFields(/** @type {any} */ ("HP"))).toThrow(
            /must be an array/
        );
    });
});
