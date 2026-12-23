import * as hyparquet from "hyparquet";
import { afterEach, assert, expect, onTestFinished, test, vi } from "vitest";
import ColumnarReadout from "../columnarReadout.js";
import { createDataflowDebugSnapshot } from "../../debug/dataflowDebugSnapshot.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import { createViewMutationApi } from "../../view/viewMutationApi.js";
import { readProjectedParquetUrl } from "../formats/parquetColumns.js";
import {
    parquetExpectedRows,
    parquetFixture,
} from "../formats/parquet.test.fixture.js";

vi.mock("hyparquet", { spy: true });

const data = { url: "https://example.org/data.parquet" };

afterEach(() => {
    vi.unstubAllGlobals();
});

test("retain validates the declared empty Parquet schema through bin and project", async () => {
    // Keep the fixture's real column declarations but omit all row groups.
    const metadata = hyparquet.parquetMetadata(parquetFixture.buffer);
    const read = vi
        .mocked(hyparquet.parquetMetadata)
        .mockReturnValue({ ...metadata, num_rows: 0n, row_groups: [] });
    onTestFinished(() => read.mockRestore());
    vi.stubGlobal("fetch", async () => new Response(parquetFixture));

    /** @param {string} field @param {boolean} project */
    const launch = async (field, project) => {
        /** @type {import("../../spec/transform.js").TransformParams[]} */
        const transform = [{ type: "bin", field: "value" }];
        if (project)
            transform.push({ type: "project", fields: ["sample"], as: ["id"] });
        const { view } = await createHeadlessEngine({
            data,
            transform,
            mark: "point",
            encoding: { retain: { field } },
        });
        onTestFinished(() => view.disposeSubtree());
        const readout = view.getDataReadout();
        assert(readout instanceof ColumnarReadout);
        if (readout.failure) throw readout.failure.error;
        return Array.from(readout.getData());
    };

    expect(await launch("sample", false)).toEqual([]);
    expect(await launch("bin0", false)).toEqual([]);
    expect(await launch("id", true)).toEqual([]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(launch("typo", false)).rejects.toThrow(
        /Invalid field "typo".*sample, value/
    );
    await expect(launch("sample", true)).rejects.toThrow(
        /Invalid field "sample".*properties: id$/
    );
});

const rangeResponseModes = [
    "ranges",
    "full response",
    "failed slice",
    "failed body",
    "missing ETag",
    "weak ETag",
    "changed ETag",
];

test.each(rangeResponseModes)(
    "reads projected Parquet columns with %s",
    async (mode) => {
        // Keep the footer farther from the data than the reader's initial tail fetch.
        const footerLength =
            new DataView(parquetFixture.buffer).getUint32(
                parquetFixture.length - 8,
                true
            ) + 8;
        const footer = parquetFixture.length - footerLength;
        const bytes = new Uint8Array(parquetFixture.length + 1024 * 1024);
        bytes.set(parquetFixture.subarray(0, footer));
        bytes.set(parquetFixture.subarray(footer), bytes.length - footerLength);

        let transferred = 0;
        const fetch = vi.fn(async (_url, init) => {
            const range = new Headers(init.headers)
                .get("range")
                ?.match(/^bytes=(\d+)-(\d+)$/);
            if (range && mode !== "full response") {
                const start = Number(range[1]);
                const end = Number(range[2]);
                const headers = new Headers({
                    "content-range": `bytes ${start}-${end}/${bytes.length}`,
                });
                if (
                    mode !== "missing ETag" &&
                    (mode !== "changed ETag" || end !== 0)
                ) {
                    let etag = '"first"';
                    if (mode === "weak ETag") etag = 'W/"first"';
                    // Change the revision on the column read after the footer.
                    if (mode === "changed ETag" && start > 0 && end < footer)
                        etag = '"second"';
                    headers.set("etag", etag);
                }
                const options = { status: 206, headers };
                if (
                    (mode === "failed body" || mode === "failed slice") &&
                    end !== 0
                ) {
                    const stream = new ReadableStream({
                        start(controller) {
                            controller.error(
                                new Error("Interrupted range body")
                            );
                        },
                    });
                    return new Response(
                        stream,
                        mode === "failed slice" ? { status: 416 } : options
                    );
                }
                transferred += end + 1 - start;
                return new Response(bytes.subarray(start, end + 1), options);
            }
            // A replacement may have a different size and footer location.
            const full = mode === "failed slice" ? parquetFixture : bytes;
            transferred += full.length;
            return new Response(full);
        });
        vi.stubGlobal("fetch", fetch);

        const activity = vi.fn();
        const { view, context } = await createHeadlessEngine(
            {
                data,
                transform: [
                    { type: "project", exclude: ["sample"] },
                    { type: "project", fields: ["value"], as: ["x"] },
                ],
                mark: "point",
            },
            {
                onDataFlowBuilt(flow) {
                    const unsubscribe = flow.loadingStatusRegistry.subscribe(
                        (change) => {
                            if (
                                change.type === "update" &&
                                change.entry.activity
                            )
                                activity(change.entry.activity);
                        }
                    );
                    onTestFinished(unsubscribe);
                },
            }
        );
        onTestFinished(() => view.disposeSubtree());

        expect(Array.from(view.getDataReadout().getData())).toMatchObject([
            { x: 10 },
            { x: 20 },
        ]);
        expect(activity).toHaveBeenCalledExactlyOnceWith({
            phase: "processing",
        });
        let nextId = 0;
        const snapshot = createDataflowDebugSnapshot(context.dataFlow, {
            rootView: view,
            getDebugId: () => String(++nextId),
            includeValues: false,
        });
        expect(
            snapshot.nodes.find((node) => node.id === snapshot.sourceIds[0])
                .fields
        ).toMatchObject({
            available: ["sample", "value"],
            loaded: ["value"],
            requested: [["value"]],
        });
        if (
            mode === "ranges" ||
            mode === "missing ETag" ||
            mode === "weak ETag"
        )
            expect(transferred).toBeLessThan(bytes.length);
        else if (mode === "full response") expect(fetch).toHaveBeenCalledOnce();
        else if (mode === "failed slice")
            expect(transferred).toBe(parquetFixture.length + 1);
        else if (mode === "changed ETag")
            expect(
                new Headers(fetch.mock.lastCall[1].headers).has("range")
            ).toBe(false);
        else expect(transferred).toBe(bytes.length + 1);
    }
);

test("restarts a Parquet read when a decoder error masks a failed range", async () => {
    // Keep the failing read outside the cached footer window.
    const footerLength =
        new DataView(parquetFixture.buffer).getUint32(
            parquetFixture.length - 8,
            true
        ) + 8;
    const footerStart = parquetFixture.length - footerLength;
    const bytes = new Uint8Array(parquetFixture.length + 1024 * 1024);
    bytes.set(parquetFixture.subarray(0, footerStart));
    bytes.set(
        parquetFixture.subarray(footerStart),
        bytes.length - footerLength
    );
    const read = vi
        .mocked(hyparquet.parquetRead)
        .mockImplementationOnce(async ({ file }) => {
            // The decoder can report a sibling column's error after all ranges settle.
            await Promise.allSettled([file.slice(4, 5)]);
            throw new Error("Cannot decode column");
        });
    onTestFinished(() => read.mockRestore());

    /** @type {typeof globalThis.fetch} */
    const fetch = async (_url, init) => {
        const range = new Headers(init.headers).get("range");
        const [start, end] = range.slice(6).split("-").map(Number);
        return new Response(bytes.subarray(start, end + 1), {
            status: 206,
            headers: {
                "content-range": `bytes ${start}-${end}/${bytes.length}`,
                etag: start === 4 ? '"second"' : '"first"',
            },
        });
    };
    vi.stubGlobal("fetch", fetch);

    const download = vi.fn(async () => bytes.buffer);
    const block = await readProjectedParquetUrl({
        file: { type: "file", url: data.url },
        fields: ["value"],
        signal: new AbortController().signal,
        download,
    });

    expect(download).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(Array.from(block.columns.value)).toEqual([10, 20]);
});

test("reuses the footer window for projected column reads", async () => {
    /** @type {string[]} */
    const ranges = [];
    /** @type {typeof globalThis.fetch} */
    const fetch = async (_url, init) => {
        const range = new Headers(init?.headers).get("range") ?? "";
        ranges.push(range);
        const [start, end] = range.slice(6).split("-").map(Number);
        return new Response(parquetFixture.subarray(start, end + 1), {
            status: 206,
            headers: {
                "content-range": `bytes ${start}-${end}/${parquetFixture.length}`,
                etag: '"first"',
            },
        });
    };
    vi.stubGlobal("fetch", fetch);

    const block = await readProjectedParquetUrl({
        file: { type: "file", url: data.url },
        fields: ["value"],
        signal: new AbortController().signal,
        download: vi.fn(),
    });

    expect(Array.from(block.columns.value)).toEqual([10, 20]);
    expect(ranges).toEqual([
        "bytes=0-0",
        `bytes=0-${parquetFixture.length - 1}`,
    ]);
});

test("combines a range crossing into the cached footer", async () => {
    const footerLength =
        new DataView(parquetFixture.buffer).getUint32(
            parquetFixture.length - 8,
            true
        ) + 8;
    const footerStart = parquetFixture.length - footerLength;
    const bytes = new Uint8Array(parquetFixture.length + 1024 * 1024);
    bytes.set(parquetFixture.subarray(0, footerStart));
    bytes.set(
        parquetFixture.subarray(footerStart),
        bytes.length - footerLength
    );
    const tailStart = bytes.length - 512 * 1024;
    bytes.set([1, 2, 3, 4], tailStart - 2);
    const read = vi
        .mocked(hyparquet.parquetRead)
        .mockImplementationOnce(async ({ file, onChunk }) => {
            const result = await file.slice(tailStart - 2, tailStart + 2);
            expect(Array.from(new Uint8Array(result))).toEqual([1, 2, 3, 4]);
            onChunk({
                columnName: "value",
                columnData: [10, 20],
                rowStart: 0,
                rowEnd: 2,
            });
        });
    onTestFinished(() => read.mockRestore());
    /** @type {string[]} */
    const ranges = [];
    /** @type {typeof globalThis.fetch} */
    const fetch = async (_url, init) => {
        const range = new Headers(init?.headers).get("range") ?? "";
        ranges.push(range);
        const [start, end] = range.slice(6).split("-").map(Number);
        return new Response(bytes.subarray(start, end + 1), {
            status: 206,
            headers: {
                "content-range": `bytes ${start}-${end}/${bytes.length}`,
                etag: '"first"',
            },
        });
    };
    vi.stubGlobal("fetch", fetch);

    await readProjectedParquetUrl({
        file: { type: "file", url: data.url },
        fields: ["value"],
        signal: new AbortController().signal,
        download: vi.fn(),
    });
    expect(ranges).toContain(`bytes=${tailStart - 2}-${tailStart - 1}`);
});

test("shares equal Parquet projections and attaches new column requirements independently", async () => {
    const fetch = vi.fn(async () => new Response(parquetFixture));
    vi.stubGlobal("fetch", fetch);
    const { view, context } = await createHeadlessEngine({
        layer: [
            {
                name: "values",
                data,
                mark: "point",
                transform: [{ type: "project", fields: ["value"] }],
            },
            {
                name: "aliases",
                data,
                mark: "point",
                transform: [
                    { type: "project", exclude: ["absent"] },
                    { type: "project", fields: ["value"], as: ["x"] },
                ],
            },
        ],
    });
    onTestFinished(() => view.disposeSubtree());

    const rows = (/** @type {string} */ name) =>
        Array.from(
            view
                .getDescendants()
                .find((child) => child.name === name)
                .getDataReadout()
                .getData()
        );
    expect(context.dataFlow.dataSources).toHaveLength(1);
    expect(fetch).toHaveBeenCalledOnce();

    const views = createViewMutationApi({ viewRoot: view });
    await views.insert("root", {
        name: "samples",
        data,
        mark: "point",
        transform: [{ type: "project", fields: ["sample"] }],
    });
    expect(rows("samples")).toMatchObject([{ sample: "S1" }, { sample: "S2" }]);

    await views.insert("root", {
        name: "whole",
        data,
        mark: "point",
    });

    expect(rows("whole")).toMatchObject(parquetExpectedRows);
    expect(rows("aliases")).toMatchObject([{ x: 10 }, { x: 20 }]);
    expect(fetch).toHaveBeenCalledTimes(3);

    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
        views.insert("root", {
            name: "invalid",
            data,
            mark: "point",
            transform: [{ type: "project", fields: ["typo"] }],
        })
    ).rejects.toThrow(
        'Invalid field "typo". Available fields or properties: sample, value'
    );

    await expect(
        views.insert("root", {
            name: "excluded",
            data,
            mark: "point",
            transform: [
                { type: "project", exclude: ["sample"] },
                { type: "project", fields: ["sample"] },
            ],
        })
    ).rejects.toThrow(
        'Invalid field "sample". Available fields or properties: value'
    );
    expect(rows("aliases")).toMatchObject([{ x: 10 }, { x: 20 }]);
});
