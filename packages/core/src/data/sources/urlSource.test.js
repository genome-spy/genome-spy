import { readUrlFiles } from "./urlFiles.js";
import { afterEach, expect, test, vi } from "vitest";
import { tableFromArrays, tableToIPC } from "@uwdata/flechette";
import * as readers from "../formats/builtInReader.js";
import {
    captureSource,
    readSourceRows,
} from "../columnar/tests/sourceFixtures.js";
import { readDataSourceRows } from "../flowInit.js";
import { makeParamRuntimeProvider } from "../flowTestUtils.js";
import "../formats/arrow.js";
import "../formats/bed.js";
import "../formats/bedpe.js";
import { parquetFixture } from "../formats/parquet.test.fixture.js";
import "../formats/wig.js";
import "../formats/vcf.js";
import UrlSource from "./urlSource.js";

/** @type {typeof global.fetch | undefined} */
let originalFetch = global.fetch;

afterEach(() => {
    vi.useRealTimers();
    if (originalFetch) {
        global.fetch = originalFetch;
    }
    vi.restoreAllMocks();
});

/**
 * Uses the platform gzip stream so the test covers the same byte shape that
 * UrlSource sees in browsers.
 *
 * @param {BlobPart} data
 */
async function gzip(data) {
    const stream = new Blob([data])
        .stream()
        .pipeThrough(new CompressionStream("gzip"));

    return await new Response(stream).arrayBuffer();
}

/** @param {(activity: import("../../types/embedApi.js").DataLoadingEntry["activity"]) => void} [onActivity] */
function createViewStub(onActivity = () => {}) {
    /** @type {{ status?: string, detail?: string }} */
    const loadingStatus = {};
    /** @type {import("../../view/view.js").default} */
    const view = /** @type {any} */ (
        Object.assign(makeParamRuntimeProvider(), {
            getBaseUrl: () => "",
            context: {
                dataFlow: {
                    loadingStatusRegistry: {
                        /**
                         * @param {string} status
                         * @param {string} [detail]
                         */
                        setSource: (
                            /** @type {any} */ _view,
                            status,
                            detail
                        ) => {
                            loadingStatus.status = status;
                            loadingStatus.detail = detail;
                        },
                        setSourceActivity: (
                            /** @type {UrlSource} */ _source,
                            /** @type {Parameters<typeof onActivity>[0]} */ activity
                        ) => onActivity(activity),
                    },
                },
            },
        })
    );
    /** @type {any} */ (view).loadingStatus = loadingStatus;
    return view;
}

test("reports the open download after 500 ms and clears its percentage before parsing", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const body = new TransformStream();
    const writer = body.writable.getWriter();
    const response = new Response(body.readable, {
        headers: { "content-length": "10" },
    });
    // A constructed Response is "default", whereas same-origin Fetch is "basic".
    Object.defineProperty(response, "type", { value: "basic" });
    global.fetch = vi.fn(async () => response);

    const onActivity = vi.fn();
    const view = createViewStub(onActivity);
    const source = new UrlSource({ url: "data.csv" }, view);
    const loading = collectSource(source);
    const encoder = new TextEncoder();

    await writer.write(encoder.encode("x\n1\n"));
    await vi.advanceTimersByTimeAsync(499);
    expect(onActivity).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onActivity).toHaveBeenLastCalledWith({
        phase: "download",
        bytes: { received: 4, total: 10 },
    });

    await writer.write(encoder.encode("2\n"));
    await vi.advanceTimersByTimeAsync(99);
    expect(onActivity).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(onActivity).toHaveBeenLastCalledWith({
        phase: "download",
        bytes: { received: 6, total: 10 },
    });

    await writer.write(encoder.encode("3\n4\n"));
    await writer.close();
    expect(await loading).toEqual([{ x: 1 }, { x: 2 }, { x: 3 }, { x: 4 }]);
    expect(onActivity).toHaveBeenLastCalledWith({ phase: "processing" });
    expect(onActivity).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
});

test("a replacement clears the old download's delayed progress", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const body = new TransformStream();
    const writer = body.writable.getWriter();
    const first = new Response(body.readable, {
        headers: { "content-length": "8" },
    });
    Object.defineProperty(first, "type", { value: "basic" });
    global.fetch = vi
        .fn()
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(new Response("x\n2\n"));
    const onActivity = vi.fn();
    const source = new UrlSource(
        { url: "data.csv" },
        createViewStub(onActivity)
    );
    const publications = captureSource(source);

    const obsolete = source.load();
    await writer.write(new TextEncoder().encode("x\n1\n"));
    await source.load();
    await vi.advanceTimersByTimeAsync(600);
    await writer.close();
    await obsolete;

    expect(onActivity.mock.calls).toEqual([[{ phase: "processing" }]]);
    expect(readSourceRows(publications)).toEqual([{ x: 2 }]);
});

test("reports download progress when a projected Parquet read receives a full response", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const body = new TransformStream();
    const writer = body.writable.getWriter();
    const response = new Response(body.readable, {
        headers: { "content-length": String(parquetFixture.length) },
    });
    Object.defineProperty(response, "type", { value: "basic" });
    global.fetch = vi.fn(async () => response);

    const onActivity = vi.fn();
    const url = "data.parquet";
    const source = new UrlSource({ url }, createViewStub(onActivity));
    source.setFieldProjection(["value"]);
    const loading = collectSource(source);
    const split = Math.floor(parquetFixture.length / 2);

    await writer.write(parquetFixture.subarray(0, split));
    await vi.advanceTimersByTimeAsync(500);
    expect(onActivity).toHaveBeenLastCalledWith({
        phase: "download",
        bytes: { received: split, total: parquetFixture.length },
    });

    await writer.write(parquetFixture.subarray(split));
    await writer.close();
    expect(await loading).toEqual([{ value: 10 }, { value: 20 }]);
    expect(onActivity).toHaveBeenLastCalledWith({ phase: "processing" });
    expect(onActivity).toHaveBeenCalledTimes(2);
    expect(global.fetch).toHaveBeenCalledExactlyOnceWith(
        url,
        expect.objectContaining({ headers: { Range: "bytes=0-0" } })
    );
});

/**
 * @param {UrlSource} source
 */
async function collectSource(source) {
    const publications = captureSource(source);

    await source.load();

    return readSourceRows(publications);
}

test("UrlSource reads BED using format.type bed", async () => {
    const text = "chr1\t0\t10\tfeature";

    global.fetch = /** @type {any} */ (
        vi.fn(async () => new Response(text, { status: 200 }))
    );

    const source = new UrlSource(
        {
            url: "example.bed",
            format: { type: "bed" },
        },
        createViewStub()
    );

    expect(await collectSource(source)).toEqual([
        {
            chrom: "chr1",
            chromStart: 0,
            chromEnd: 10,
            name: "feature",
            strand: 0,
            itemRgb: null,
        },
    ]);
});

test("UrlSource reads BEDPE using format.type bedpe", async () => {
    const text = "chr1\t10\t20\tchr2\t30\t40\teventA\t5\t+\t-";

    global.fetch = /** @type {any} */ (
        vi.fn(async () => new Response(text, { status: 200 }))
    );

    const source = new UrlSource(
        {
            url: "example.bedpe",
            format: { type: "bedpe" },
        },
        createViewStub()
    );

    expect(await collectSource(source)).toEqual([
        {
            chrom1: "chr1",
            start1: 10,
            end1: 20,
            chrom2: "chr2",
            start2: 30,
            end2: 40,
            name: "eventA",
            score: 5,
            strand1: 1,
            strand2: -1,
        },
    ]);
});

test("UrlSource infers and reads WIG data", async () => {
    const text = `fixedStep chrom=chr1 start=10 step=5 span=2
1.5
-2`;

    global.fetch = /** @type {any} */ (
        vi.fn(async () => new Response(text, { status: 200 }))
    );

    const source = new UrlSource(
        {
            url: "example.wig",
        },
        createViewStub()
    );

    expect(await collectSource(source)).toEqual([
        { chrom: "chr1", start: 9, end: 11, score: 1.5 },
        { chrom: "chr1", start: 14, end: 16, score: -2 },
    ]);
});

test.each([
    ["example.arrow", false],
    ["example.arrow.gz", true],
    ["example.arrow.gz", false],
])(
    "UrlSource reads Arrow IPC from %s (compressed: %s)",
    async (url, compressed) => {
        const bytes = tableToIPC(
            tableFromArrays({
                sample: ["S1", "S2"],
                value: [10, 20],
            }),
            { format: "file" }
        );
        const buffer = new Uint8Array(bytes).buffer;
        const body = compressed ? await gzip(buffer) : buffer;

        global.fetch = /** @type {any} */ (
            vi.fn(async () => new Response(body, { status: 200 }))
        );

        const source = new UrlSource({ url }, createViewStub());

        expect(await collectSource(source)).toEqual([
            { sample: "S1", value: 10 },
            { sample: "S2", value: 20 },
        ]);
    }
);

test("eager row consumers receive labeled Parquet records in file order", async () => {
    global.fetch = vi.fn(async () => new Response(parquetFixture));
    const source = new UrlSource(
        {
            url: {
                template: "{patient}.parquet",
                values: ["B", "A"],
                field: "patient",
            },
        },
        createViewStub()
    );
    expect(await readDataSourceRows(source)).toEqual([
        { patient: "B", sample: "S1", value: 10 },
        { patient: "B", sample: "S2", value: 20 },
        { patient: "A", sample: "S1", value: 10 },
        { patient: "A", sample: "S2", value: 20 },
    ]);
});

test("UrlSource reads gzip-compressed TSV content transparently", async () => {
    const compressed = await gzip("chrom\tstart\nchr1\t10\n");

    global.fetch = /** @type {any} */ (
        vi.fn(
            async () =>
                new Response(compressed, {
                    status: 200,
                    headers: {
                        "Content-Type": "application/gzip",
                    },
                })
        )
    );

    const source = new UrlSource(
        {
            url: "example.tsv.gz",
        },
        createViewStub()
    );

    expect(await collectSource(source)).toEqual([
        {
            chrom: "chr1",
            start: 10,
        },
    ]);
});

test("UrlSource infers and reads a gzip-compressed VCF", async () => {
    const text = `##fileformat=VCFv4.3
#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO
chr1\t101\trs1\tA\tT\t50\tPASS\t.`;
    const compressed = await gzip(text);

    global.fetch = /** @type {any} */ (
        vi.fn(
            async () =>
                new Response(compressed, {
                    status: 200,
                    headers: {
                        "Content-Type": "application/gzip",
                    },
                })
        )
    );

    const source = new UrlSource(
        {
            url: "example.vcf.gz",
        },
        createViewStub()
    );

    expect(await collectSource(source)).toMatchObject([
        {
            CHROM: "chr1",
            POS: 101,
            ID: ["rs1"],
            REF: "A",
            ALT: ["T"],
            QUAL: 50,
            FILTER: "PASS",
            INFO: {},
            SAMPLES: {},
        },
    ]);
});

test("UrlSource accepts already-decoded content behind a .gz URL", async () => {
    global.fetch = /** @type {any} */ (
        vi.fn(
            async () =>
                new Response("chrom\tstart\nchr1\t10\n", {
                    status: 200,
                })
        )
    );

    const source = new UrlSource(
        {
            url: "example.tsv.gz",
        },
        createViewStub()
    );

    expect(await collectSource(source)).toEqual([
        {
            chrom: "chr1",
            start: 10,
        },
    ]);
});

test("UrlSource reads bgzip-compressed TSV content transparently", async () => {
    const compressed = await gzip("chrom\tstart\nchr2\t20\n");

    global.fetch = /** @type {any} */ (
        vi.fn(
            async () =>
                new Response(compressed, {
                    status: 200,
                })
        )
    );

    const source = new UrlSource(
        {
            url: "example.tsv.bgz",
        },
        createViewStub()
    );

    expect(await collectSource(source)).toEqual([
        {
            chrom: "chr2",
            start: 20,
        },
    ]);
});

test("UrlSource accepts explicit columns for headerless TSV", async () => {
    global.fetch = /** @type {any} */ (
        vi.fn(async () => new Response("chr1\t10\nchr2\t20\n", { status: 200 }))
    );

    const source = new UrlSource(
        {
            url: "example.tsv",
            format: {
                type: "tsv",
                columns: ["chrom", "start"],
            },
        },
        createViewStub()
    );

    expect(await collectSource(source)).toEqual([
        {
            chrom: "chr1",
            start: 10,
        },
        {
            chrom: "chr2",
            start: 20,
        },
    ]);
});

test.each(/** @type {const} */ (["json", "tsv"]))(
    "resolves numeric-looking paths from a %s manifest as strings",
    async (type) => {
        global.fetch = vi.fn(async (url) => {
            if (url === "dir/list")
                return new Response(type === "json" ? '["0012"]' : "url\n0012");
            if (url === "dir/0012")
                return new Response('{"list":[{"value":"5"}]}');
            throw new Error("Unexpected URL: " + url);
        });
        const source = new UrlSource(
            {
                url: { urlsFromFile: "dir/list", type },
                format: {
                    type: "json",
                    property: "list",
                    parse: { value: "number" },
                },
            },
            createViewStub()
        );
        expect(await collectSource(source)).toEqual([{ value: 5 }]);
    }
);

test("UrlSource reads gzip-compressed URL lists transparently", async () => {
    const list = await gzip("url\npart-1.tsv\npart-2.tsv\n");
    const part1 = await gzip("sample\tvalue\nA\t1\n");
    const part2 = await gzip("sample\tvalue\nB\t2\n");

    global.fetch = /** @type {any} */ (
        vi.fn(async (url) => {
            if (url == "/data/variants.tsv.gz") {
                return new Response(list, {
                    status: 200,
                    headers: {
                        "Content-Type": "application/gzip",
                    },
                });
            } else if (url == "/data/part-1.tsv") {
                return new Response(part1, {
                    status: 200,
                    headers: {
                        "Content-Type": "application/x-gzip",
                    },
                });
            } else if (url == "/data/part-2.tsv") {
                return new Response(part2, {
                    status: 200,
                    headers: {
                        "Content-Type": "application/x-gzip",
                    },
                });
            } else {
                throw new Error(`Unexpected URL: ${url}`);
            }
        })
    );

    const source = new UrlSource(
        {
            url: { urlsFromFile: "/data/variants.tsv.gz", type: "tsv" },
        },
        createViewStub()
    );

    expect(await collectSource(source)).toEqual([
        {
            sample: "A",
            value: 1,
        },
        {
            sample: "B",
            value: 2,
        },
    ]);
});

test("UrlSource expands URL templates and attaches descriptor fields", async () => {
    global.fetch = /** @type {any} */ (
        vi.fn(async (url) => {
            if (url == "segments/A.tsv") {
                return new Response("start\tend\n1\t2\n", { status: 200 });
            }
            if (url == "segments/B.tsv") {
                return new Response("start\tend\n3\t4\n", { status: 200 });
            }
            throw new Error(`Unexpected URL: ${url}`);
        })
    );

    const source = new UrlSource(
        {
            url: {
                template: "segments/{sample}.tsv",
                values: ["A", "B"],
                field: "sample",
            },
            format: { type: "tsv" },
        },
        createViewStub()
    );

    expect(await collectSource(source)).toEqual([
        { sample: "A", start: 1, end: 2 },
        { sample: "B", start: 3, end: 4 },
    ]);
});

test("UrlSource treats maxValues overflow as empty completed data", async () => {
    global.fetch = /** @type {any} */ (vi.fn());

    const view = createViewStub();
    const source = new UrlSource(
        {
            url: {
                template: "segments/{sample}.tsv",
                values: ["A", "B"],
                field: "sample",
                maxValues: 1,
            },
            format: { type: "tsv" },
        },
        view
    );

    expect(await collectSource(source)).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(/** @type {any} */ (view).loadingStatus).toEqual({
        status: "complete",
        detail: undefined,
    });
});

test.each(["json", "json.gz"])(
    "reports malformed %s even when downloads may be skipped",
    async (extension) => {
        const body = extension === "json" ? "[" : await gzip("[");
        global.fetch = vi.fn(async () => new Response(body));
        const url = "A." + extension;
        await expect(
            readUrlFiles(
                {
                    type: "url",
                    descriptors: [{ url, onLoadError: "skip" }],
                    format: { type: "json" },
                },
                new AbortController().signal,
                { report() {}, async beginProcessing() {} }
            )
        ).rejects.toThrow("Cannot parse: " + url);
    }
);

test("UrlSource skips failed template URLs when configured", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    global.fetch = /** @type {any} */ (
        vi.fn(async (url) => {
            if (url == "segments/missing.tsv") {
                return new Response("Not found", {
                    status: 404,
                    statusText: "Not Found",
                });
            }
            return new Response("value\n1\n", { status: 200 });
        })
    );

    const view = createViewStub();
    const source = new UrlSource(
        {
            url: {
                template: "segments/{patient}.tsv",
                values: ["patient1", "missing"],
                field: "patient",
                onLoadError: "skip",
            },
            format: { type: "tsv" },
        },
        view
    );

    expect(await collectSource(source)).toEqual([
        { patient: "patient1", value: 1 },
    ]);
    expect(/** @type {any} */ (view).loadingStatus).toEqual({
        status: "complete",
        detail: undefined,
    });
    expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("Skipping failed URL: segments/missing.tsv"),
        expect.any(Error)
    );
});

test("UrlSource can expand URL templates without attaching fields", async () => {
    global.fetch = /** @type {any} */ (
        vi.fn(
            async () => new Response("sample\tvalue\nS1\t1\n", { status: 200 })
        )
    );

    const source = new UrlSource(
        {
            url: {
                template: "variants/{patient}.tsv",
                values: ["patient1"],
                field: "patient",
                attach: false,
            },
            format: { type: "tsv" },
        },
        createViewStub()
    );

    expect(await collectSource(source)).toEqual([{ sample: "S1", value: 1 }]);
});

test("UrlSource reports conflicting template fields", async () => {
    global.fetch = /** @type {any} */ (
        vi.fn(
            async () => new Response("sample\tvalue\nB\t1\n", { status: 200 })
        )
    );
    // The conflict is expected; keep its diagnostic out of the test runner output.
    const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);

    const view = createViewStub();
    const source = new UrlSource(
        {
            url: {
                template: "segments/{sample}.tsv",
                values: ["A"],
                field: "sample",
            },
            format: { type: "tsv" },
        },
        view
    );

    // A projected read must still detect a conflict in an unused column.
    source.headerProjection = {
        required: new Set(["value"]),
        retained: new Set(["value"]),
    };
    captureSource(source);
    await source.load();

    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            cause: expect.objectContaining({
                message:
                    'Descriptor field "sample" conflicts with loaded datum.',
            }),
        })
    );
    expect(/** @type {any} */ (view).loadingStatus).toEqual({
        status: "error",
        detail: expect.stringContaining(
            'Descriptor field "sample" conflicts with loaded datum.'
        ),
    });
});

test("an older request cannot republish after its replacement completes", async () => {
    const older = Promise.withResolvers();
    global.fetch = vi.fn(async (url) =>
        url === "a.json" ? older.promise : new Response('[{"value":"B"}]')
    );
    const source = new UrlSource({ url: "a.json" }, createViewStub());
    const publications = captureSource(source);

    const a = source.load();
    await vi.waitFor(() => expect(global.fetch).toHaveBeenCalledOnce());

    source.params.url = "b.json";
    await source.load();
    older.resolve(new Response('[{"value":"A"}]'));
    await a;

    expect(readSourceRows(publications)).toEqual([{ value: "B" }]);
    // Stale completion can publish another revision even when rows still look correct.
    expect(publications.map(({ status }) => status)).toEqual([
        "pending",
        "pending",
        "ready",
    ]);
});

test.each([false, true])(
    "superseded load cannot publish while a newer load is pending (reject: %s)",
    async (reject) => {
        const a = Promise.withResolvers();
        const b = Promise.withResolvers();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        global.fetch = vi.fn(async (url) =>
            url === "a.json" ? a.promise : b.promise
        );
        const view = createViewStub();
        const source = new UrlSource(
            {
                url: {
                    template: "{part}.json",
                    values: ["a"],
                    field: "part",
                    onLoadError: "skip",
                },
            },
            view
        );
        const publications = captureSource(source);

        const first = source.load();
        await vi.waitFor(() => expect(global.fetch).toHaveBeenCalledOnce());

        source.params.url = "b.json";
        const second = source.load();
        expect(global.fetch).toHaveBeenCalledWith("a.json", {
            signal: expect.objectContaining({ aborted: true }),
        });
        if (reject) {
            a.reject(
                new DOMException("The request was aborted.", "AbortError")
            );
        } else {
            a.resolve(new Response('[{"value":"A"}]'));
        }
        await first;
        expect(warn).not.toHaveBeenCalled();
        expect(publications.map(({ status }) => status)).toEqual([
            "pending",
            "pending",
        ]);
        expect(/** @type {any} */ (view).loadingStatus.status).toBe("loading");
        b.resolve(new Response('[{"value":"B"}]'));
        await second;

        expect(readSourceRows(publications)).toEqual([{ value: "B" }]);
    }
);

test("replacing a pending URL list skips the superseded manifest entries", async () => {
    const manifest = Promise.withResolvers();
    global.fetch = vi.fn(async (url) =>
        url === "parts.tsv" ? manifest.promise : new Response('[{"value":"B"}]')
    );
    const source = new UrlSource(
        { url: { urlsFromFile: "parts.tsv" } },
        createViewStub()
    );
    const publications = captureSource(source);

    const pending = source.load();
    await vi.waitFor(() => expect(global.fetch).toHaveBeenCalledOnce());

    source.params.url = "b.json";
    await source.load();
    manifest.resolve(new Response("url\na.json\n"));
    await pending;

    expect(global.fetch).toHaveBeenCalledWith("parts.tsv", {
        signal: expect.objectContaining({ aborted: true }),
    });
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(readSourceRows(publications)).toEqual([{ value: "B" }]);
});

test("disposal aborts a pending URL list and prevents future loading", async () => {
    const response = Promise.withResolvers();
    global.fetch = vi.fn(async () => response.promise);
    const view = createViewStub();
    const source = new UrlSource({ url: { urlsFromFile: "parts.tsv" } }, view);
    const publications = captureSource(source);

    const pending = source.load();
    await vi.waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    source.dispose();
    expect(global.fetch).toHaveBeenCalledWith("parts.tsv", {
        signal: expect.objectContaining({ aborted: true }),
    });
    response.resolve(new Response("url\na.json\n"));
    await pending;
    await source.load();

    expect(publications.map(({ status }) => status)).toEqual(["pending"]);
    expect(global.fetch).toHaveBeenCalledTimes(1);
});

test("a superseded asynchronous format reader cannot emit a file batch", async () => {
    const parsed = Promise.withResolvers();
    const started = Promise.withResolvers();
    const reader = (/** @type {string} */ text) => {
        if (text === "A") {
            started.resolve();
            return parsed.promise;
        }
        return [{ value: text }];
    };
    vi.spyOn(readers, "readFileRows").mockImplementation(reader);
    global.fetch = vi.fn(
        async (url) => new Response(url === "a.data" ? "A" : "B")
    );
    const source = new UrlSource(
        {
            url: "a.data",
            format: { type: "bed" },
        },
        createViewStub()
    );
    const publications = captureSource(source);

    const first = source.load();
    await started.promise;

    source.params.url = "b.data";
    await source.load();
    parsed.resolve([{ value: "A" }]);
    await first;

    expect(readSourceRows(publications)).toEqual([{ value: "B" }]);
    expect(publications.map(({ status }) => status)).toEqual([
        "pending",
        "pending",
        "ready",
    ]);
});

test("superseded fetched content never invokes its format reader", async () => {
    const response = Promise.withResolvers();
    const reader = vi.fn((text) => [{ value: text }]);
    vi.spyOn(readers, "readFileRows").mockImplementation(reader);
    global.fetch = vi.fn(async (url) =>
        url === "a.data" ? response.promise : new Response("B")
    );
    const source = new UrlSource(
        {
            url: "a.data",
            format: { type: "bed" },
        },
        createViewStub()
    );
    const publications = captureSource(source);
    const first = source.load();
    await vi.waitFor(() => expect(global.fetch).toHaveBeenCalledOnce());
    source.params.url = "b.data";
    await source.load();
    response.resolve(new Response("A"));
    await first;

    expect(reader).toHaveBeenCalledTimes(1);
    expect(reader.mock.calls[0][0]).toBe("B");
    expect(readSourceRows(publications)).toEqual([{ value: "B" }]);
});

test("publishes files in declaration order after asynchronous readers finish", async () => {
    const first = Promise.withResolvers();
    const secondRead = Promise.withResolvers();
    vi.spyOn(readers, "readFileRows").mockImplementation(
        (/** @type {string} */ text) => {
            if (text === "first") return first.promise;
            secondRead.resolve(undefined);
            return [{ value: text }];
        }
    );
    global.fetch = vi.fn(
        async (url) => new Response(url === "a.data" ? "first" : "second")
    );

    const source = new UrlSource(
        {
            url: ["a.data", "b.data"],
            format: { type: "bed" },
        },
        createViewStub()
    );
    const publications = captureSource(source);
    const load = source.load();
    await secondRead.promise;
    expect(publications).toEqual([{ status: "pending" }]);
    first.resolve([{ value: "first" }]);
    await load;

    expect(readSourceRows(publications)).toEqual([
        { value: "first" },
        { value: "second" },
    ]);
    expect(publications.at(-1)).toMatchObject({
        status: "ready",
        files: [{ file: { url: "a.data" } }, { file: { url: "b.data" } }],
    });
});
