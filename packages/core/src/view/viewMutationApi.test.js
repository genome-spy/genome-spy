import { runInNewContext } from "node:vm";
import { int32, tableFromArrays, tableToIPC } from "@uwdata/flechette";
import { formats } from "vega-loader";
import { assert, describe, expect, onTestFinished, test, vi } from "vitest";

import { isDictionaryColumn } from "../data/columnar/dictionaryColumn.js";
import ColumnarReadout from "../data/columnarReadout.js";
import { makeReplacementDictionaryStream } from "../data/formats/arrow.test.fixture.js";
import {
    emptyParquetFixture,
    parquetExpectedRows,
    parquetFixture,
} from "../data/formats/parquet.test.fixture.js";
import {
    createHeadlessEngine,
    createHeadlessViewHierarchy,
} from "../genomeSpy/headlessBootstrap.js";
import HeadlessTextMetricsProvider from "../fonts/headlessTextMetrics.js";
import InlineSource from "../data/sources/inlineSource.js";
import OutlineTextMetricsProvider from "../rendering/webgpu/outlineTextMetrics.js";
import AxisView from "./axisView.js";
import LegendView from "./legendView.js";
import { renderToLayout } from "./testUtils.js";
import {
    createTopLevelDatasetApi,
    createViewMutationApi,
} from "./viewMutationApi.js";

/**
 * @param {string} name
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeUnitSpec(name) {
    return {
        name,
        data: {
            values: [{ x: 1, y: 2 }],
        },
        mark: "point",
        encoding: {
            x: { field: "x", type: "quantitative" },
            y: { field: "y", type: "quantitative" },
        },
    };
}

/**
 * @param {string} name
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeTextSpec(name) {
    return {
        name,
        data: { values: [{}] },
        mark: {
            type: "text",
            text: "Late outline",
            font: "Study Sans",
        },
    };
}

/**
 * @param {string} name
 * @param {number} height
 * @param {string} color
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeSignalTrackSpec(name, height, color) {
    return {
        name,
        height,
        data: {
            values: [
                { pos: 0, value: 0.2 },
                { pos: 1, value: 0.8 },
                { pos: 2, value: 0.4 },
                { pos: 3, value: 0.9 },
            ],
        },
        mark: "rect",
        encoding: {
            x: { field: "pos", type: "index" },
            y: { field: "value", type: "quantitative" },
            color: { value: color },
        },
    };
}

/**
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeVariantsTrackSpec() {
    return {
        name: "variants",
        height: 30,
        data: {
            values: [
                { pos: 0.5, type: "SNV" },
                { pos: 1.5, type: "DEL" },
                { pos: 2.5, type: "SNV" },
            ],
        },
        mark: { type: "point", size: 140 },
        encoding: {
            x: { field: "pos", type: "index" },
            color: { field: "type", type: "nominal" },
        },
    };
}

/**
 * @param {import("./view.js").default} view
 * @returns {number}
 */
function countBottomAxes(view) {
    return view
        .getDescendants()
        .filter(
            (descendant) =>
                descendant instanceof AxisView &&
                descendant.axisProps.orient === "bottom"
        ).length;
}

/**
 * @param {import("./view.js").default} view
 * @returns {import("./view.js").default[]}
 */
function getBottomAxisSubtreeViews(view) {
    const bottomAxis = view
        .getDescendants()
        .find(
            (descendant) =>
                descendant instanceof AxisView &&
                descendant.axisProps.orient === "bottom"
        );
    if (!bottomAxis) {
        return [];
    }

    return bottomAxis.getDescendants();
}

/**
 * @param {{ viewName: string, children: any[] }} layout
 * @param {string} viewName
 * @returns {number}
 */
function countRenderedViews(layout, viewName) {
    return (
        (layout.viewName === viewName ? 1 : 0) +
        layout.children.reduce(
            (count, child) => count + countRenderedViews(child, viewName),
            0
        )
    );
}

/**
 * @param {{ viewName: string, coords: string, children: any[] }} layout
 * @returns {{ viewName: string, coords: string, children: any[] }[]}
 */
function getRenderedLegendRegions(layout) {
    return [
        ...(layout.viewName.startsWith("legend_region_") ? [layout] : []),
        ...layout.children.flatMap((child) => getRenderedLegendRegions(child)),
    ];
}

/**
 * @param {string} coords
 * @returns {number}
 */
function getLayoutHeight(coords) {
    const match = coords.match(/height: (?<height>\d+)/);
    if (!match?.groups) {
        throw new Error("Cannot parse layout height: " + coords);
    }

    return Number(match.groups.height);
}

/**
 * @param {import("./view.js").default} view
 * @returns {LegendView[]}
 */
function getLegends(view) {
    return /** @type {LegendView[]} */ (
        view
            .getDescendants()
            .filter((descendant) => descendant instanceof LegendView)
    );
}

/**
 * @param {import("./view.js").default} view
 */
function getCollectorValues(view) {
    return Array.from(view.getDataReadout().getData(), (datum) => datum.value);
}

/**
 * @template T
 */
function deferred() {
    /** @type {(value: T) => void} */
    let resolve;
    const promise = new Promise((resolvePromise) => {
        resolve = resolvePromise;
    });
    return { promise, resolve };
}

/**
 * @param {Record<string, any>[]} rows
 */
function createNamedDatasetEngine(rows) {
    return createHeadlessEngine({
        datasets: { results: rows },
        data: { name: "results" },
        mark: "point",
        encoding: {
            x: { field: "value", type: "quantitative" },
        },
    });
}

/**
 * @param {((...args: any[]) => any) | null} reader
 * @param {() => Promise<void>} callback
 */
async function withArrowReader(reader, callback) {
    const originalReader = formats("arrow");
    if (!originalReader) {
        throw new Error("Expected registered Arrow reader.");
    }

    formats("arrow", reader);
    try {
        await callback();
    } finally {
        formats("arrow", originalReader);
    }
}

describe("ViewMutationApi", () => {
    test("returns handles for the root and layout children", async () => {
        const { view } = await createHeadlessViewHierarchy({
            vconcat: [
                {
                    name: "tracks",
                    vconcat: [makeUnitSpec("trackA")],
                },
            ],
        });

        const api = createViewMutationApi({ viewRoot: view });
        const root = api.root();

        expect(root.isAlive()).toBe(true);
        expect(root.type).toBe("concat");
        expect(root.children()).toHaveLength(1);
        expect(root.children()[0].name).toBe("tracks");
        expect(root.parent()).toBeUndefined();
    });

    test("resolves scoped selectors to stable handles", async () => {
        const { view } = await createHeadlessViewHierarchy({
            vconcat: [
                {
                    name: "tracks",
                    vconcat: [makeUnitSpec("trackA")],
                },
            ],
        });

        const api = createViewMutationApi({ viewRoot: view });
        const first = api.get({ scope: [], view: "tracks" });
        const second = api.resolve({ scope: [], view: "tracks" });

        expect(second).toBe(first);
        expect(first.selector).toEqual({ scope: [], view: "tracks" });
        expect(first.children()[0].selector).toEqual({
            scope: [],
            view: "trackA",
        });
    });

    test("treats detached handles as stale", async () => {
        const { view } = await createHeadlessViewHierarchy({
            layer: [makeUnitSpec("trackA")],
        });

        const api = createViewMutationApi({ viewRoot: view });
        const child = api.get({ scope: [], view: "trackA" });

        await /** @type {import("./layerView.js").default} */ (
            view
        ).removeChildAt(0);

        expect(child.isAlive()).toBe(false);
        expect(api.resolve(child)).toBeUndefined();
        expect(() => api.get(child)).toThrow(/stale/i);
        expect(() => child.datasets.set("results", [{ value: 1 }])).toThrow(
            /stale/i
        );
    });

    test("updates and resets a dataset declared by the handle's view", async () => {
        const { view } = await createHeadlessEngine({
            vconcat: [
                {
                    name: "owner",
                    datasets: {
                        results: [{ value: 1 }],
                    },
                    vconcat: [
                        {
                            name: "consumer",
                            data: { name: "results" },
                            mark: "point",
                            encoding: {
                                x: {
                                    field: "value",
                                    type: "quantitative",
                                },
                            },
                        },
                    ],
                },
            ],
        });
        const api = createViewMutationApi({ viewRoot: view });
        const owner = api.get({ scope: [], view: "owner" });
        const consumerView = view
            .getDescendants()
            .find((candidate) => candidate.explicitName === "consumer");
        if (!consumerView) {
            throw new Error("Expected consumer view.");
        }

        expect(getCollectorValues(consumerView)).toEqual([1]);

        owner.datasets.set("results", [{ value: 2 }, { value: 3 }]);
        expect(getCollectorValues(consumerView)).toEqual([2, 3]);

        const data = { length: 2, columns: { value: new Int32Array([4, 5]) } };
        owner.datasets.setColumns("results", data);
        data.columns.value = new Int32Array([6, 7]);
        expect(getCollectorValues(consumerView)).toEqual([4, 5]);

        owner.datasets.setColumns("results", data);
        expect(getCollectorValues(consumerView)).toEqual([6, 7]);

        owner.datasets.reset("results");
        expect(getCollectorValues(consumerView)).toEqual([1]);
    });

    test("publishes columns through a transform and can replace them with rows", async () => {
        const { view } = await createHeadlessEngine({
            datasets: { results: [{ value: 1, label: "initial" }] },
            data: { name: "results" },
            transform: [
                {
                    type: "formula",
                    expr: "datum.value * 2",
                    as: "value",
                },
            ],
            mark: "point",
            encoding: { x: { field: "value", type: "quantitative" } },
        });
        const datasets = createTopLevelDatasetApi({ viewRoot: view });
        datasets.setColumns("results", {
            length: 2,
            columns: { value: Uint32Array.of(3, 4), label: ["A", "B"] },
        });
        expect(getCollectorValues(view)).toEqual([6, 8]);

        datasets.setColumns("results", { length: 0, columns: {} });
        expect(getCollectorValues(view)).toEqual([]);

        // A separate realm gives the row a different Object.prototype.
        const foreignRow = runInNewContext('({ value: 5, label: "row" })');
        class Result {
            value = 6;

            get inherited() {
                throw new Error("Inherited getter ran");
            }
        }
        datasets.set("results", [foreignRow, new Result()]);
        expect(getCollectorValues(view)).toEqual([10, 12]);
    });

    test("accepts an empty named placeholder, then validates each replacement", async () => {
        const { view } = await createHeadlessEngine({
            datasets: { results: [] },
            data: { name: "results" },
            transform: [
                { type: "formula", expr: "datum.pos * 2", as: "value" },
            ],
            mark: "point",
            encoding: {
                x: { field: "value", type: "quantitative" },
                retain: { field: "id" },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const datasets = createTopLevelDatasetApi({ viewRoot: view });
        expect(getCollectorValues(view)).toEqual([]);
        datasets.set("results", [{ pos: 3, id: "A" }]);
        expect(getCollectorValues(view)).toEqual([6]);
        datasets.set("results", []);
        expect(getCollectorValues(view)).toEqual([]);
        datasets.set("results", [{ pos: 5, id: "B" }]);
        expect(getCollectorValues(view)).toEqual([10]);
        datasets.reset("results");
        expect(getCollectorValues(view)).toEqual([]);
        datasets.set("results", [{ pos: 1, id: "C" }]);
        expect(getCollectorValues(view)).toEqual([2]);
        expect(() => datasets.set("results", [{ pos: 2 }])).toThrow(
            /Invalid field "id"/
        );
    });

    test.each(/** @type {const} */ (["arrow", "parquet"]))(
        "validates the schema of an empty named %s replacement",
        async (type) => {
            const { view } = await createHeadlessEngine({
                datasets: { results: [] },
                data: { name: "results" },
                mark: "point",
                encoding: { retain: [{ field: "pos" }, { field: "id" }] },
            });
            onTestFinished(() => view.disposeSubtree());
            const datasets = createTopLevelDatasetApi({ viewRoot: view });
            const bytes =
                type === "parquet"
                    ? emptyParquetFixture
                    : tableToIPC(
                          tableFromArrays(
                              { pos: [] },
                              { types: { pos: int32() } }
                          ),
                          { format: "stream" }
                      );
            await expect(
                datasets.load("results", bytes, { type })
            ).rejects.toThrow(/Invalid field "id".*pos/);
        }
    );

    test("loads top-level Parquet data from memory", async () => {
        const { view } = await createNamedDatasetEngine([
            { sample: "initial", value: 1 },
        ]);
        const datasets = createTopLevelDatasetApi({ viewRoot: view });
        await datasets.load("results", parquetFixture, { type: "parquet" });

        expect(
            Array.from(view.getDataReadout().getData(), (datum) => ({
                sample: datum.sample,
                value: datum.value,
            }))
        ).toEqual(parquetExpectedRows);
    });

    test("preserves separate Arrow stream dictionaries after the caller reuses the bytes", async () => {
        const { view } = await createHeadlessEngine({
            name: "resultsChart",
            datasets: { results: [] },
            data: { name: "results" },
            mark: "point",
            encoding: {
                x: { field: "position", type: "quantitative" },
                color: { field: "label", type: "nominal" },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const datasets = createTopLevelDatasetApi({ viewRoot: view });
        const input = makeReplacementDictionaryStream();
        const padded = new Uint8Array(input.length + 16);
        padded.set(input, 8);

        await datasets.load("results", padded.subarray(8, -8), {
            type: "arrow",
        });
        padded.fill(0);

        const readout = view.getDataReadout();
        assert(readout instanceof ColumnarReadout);
        const labels = readout.snapshot.facets[0].blocks.map(
            ({ columns }) => columns.label
        );
        assert(labels.every(isDictionaryColumn));
        expect(labels.map(({ dictionary }) => dictionary)).toEqual([
            ["b", "a"],
            ["a", "c"],
        ]);
        expect(view.getScaleResolution("color").getDomain()).toEqual([
            "b",
            "a",
            "c",
        ]);
        const handle = createViewMutationApi({ viewRoot: view }).get({
            scope: [],
            view: "resultsChart",
        });
        expect(handle.data.read({ scope: "all", limit: 10 }).rows).toEqual([
            { label: "b", position: 1 },
            { label: null, position: 3 },
            { label: "a", position: 5 },
            { label: "a", position: 2 },
            { label: "c", position: 4 },
        ]);
    });

    test("loads a nested dataset through its exact owner", async () => {
        const { view } = await createHeadlessEngine({
            vconcat: [
                {
                    name: "owner",
                    datasets: {
                        results: [{ value: 1 }],
                    },
                    data: { name: "results" },
                    mark: "point",
                    encoding: {
                        x: { field: "value", type: "quantitative" },
                    },
                },
            ],
        });
        const api = createViewMutationApi({ viewRoot: view });
        const owner = api.get({ scope: [], view: "owner" });
        const ipc = tableToIPC(
            tableFromArrays({ value: Int32Array.of(2, 3) }),
            { format: "file" }
        );

        const padded = new Uint8Array(ipc.length + 2);
        padded.set(ipc, 1);
        await owner.datasets.load(
            "results",
            new DataView(padded.buffer, 1, ipc.length),
            { type: "arrow" }
        );
        padded.fill(0);

        const ownerView = view
            .getDescendants()
            .find((candidate) => candidate.explicitName === "owner");
        if (!ownerView) {
            throw new Error("Expected dataset owner.");
        }
        expect(getCollectorValues(ownerView)).toEqual([2, 3]);
    });

    test("keeps the previous rows when decoding fails", async () => {
        const { view } = await createNamedDatasetEngine([{ value: 1 }]);
        const datasets = createTopLevelDatasetApi({ viewRoot: view });

        await expect(
            datasets.load("results", new Uint8Array([1, 2, 3]), {
                type: "arrow",
            })
        ).rejects.toMatchObject({ code: "datasetLoadFailed" });
        await expect(
            datasets.load(
                "results",
                new ArrayBuffer(0),
                /** @type {any} */ (undefined)
            )
        ).rejects.toMatchObject({ code: "datasetLoadFailed" });
        expect(getCollectorValues(view)).toEqual([1]);
    });

    test("rejects when the requested binary reader is not registered", async () => {
        const { view } = await createNamedDatasetEngine([{ value: 1 }]);
        const datasets = createTopLevelDatasetApi({ viewRoot: view });

        await withArrowReader(null, async () => {
            await expect(
                datasets.load("results", new ArrayBuffer(0), {
                    type: "arrow",
                })
            ).rejects.toMatchObject({
                code: "datasetLoadFailed",
                message: expect.stringContaining(
                    "Data format is not registered: arrow"
                ),
            });
        });
        expect(getCollectorValues(view)).toEqual([1]);
    });

    test("applies only the latest overlapping columnar load across API aliases", async () => {
        const { view } = await createNamedDatasetEngine([{ value: 0 }]);
        const datasets = createTopLevelDatasetApi({ viewRoot: view });
        const views = createViewMutationApi({ viewRoot: view });
        const first = deferred();
        const second = deferred();
        const reader = Object.assign(vi.fn(), {
            readColumns: vi
                .fn()
                .mockReturnValueOnce(first.promise)
                .mockReturnValueOnce(second.promise),
        });

        await withArrowReader(reader, async () => {
            const firstLoad = datasets.load("results", new ArrayBuffer(0), {
                type: "arrow",
            });
            const secondLoad = views
                .root()
                .datasets.load("results", new ArrayBuffer(0), {
                    type: "arrow",
                });

            second.resolve({ length: 1, columns: { value: Int32Array.of(2) } });
            await secondLoad;
            first.resolve({ length: 1, columns: { value: Int32Array.of(1) } });
            await firstLoad;

            expect(getCollectorValues(view)).toEqual([2]);
        });
    });

    test.each(["set", "setColumns"])(
        "%s and reset supersede pending loads",
        async (method) => {
            const { view } = await createNamedDatasetEngine([{ value: 1 }]);
            const datasets = createTopLevelDatasetApi({ viewRoot: view });
            const first = deferred();
            const second = deferred();
            const reader = vi
                .fn()
                .mockReturnValueOnce(first.promise)
                .mockReturnValueOnce(second.promise);

            await withArrowReader(reader, async () => {
                const beforeSet = datasets.load("results", new ArrayBuffer(0), {
                    type: "arrow",
                });
                if (method === "setColumns") {
                    datasets.setColumns("results", {
                        length: 1,
                        columns: { value: Int32Array.of(7) },
                    });
                } else {
                    datasets.set("results", [{ value: 7 }]);
                }
                first.resolve([{ value: 2 }]);
                await beforeSet;
                expect(getCollectorValues(view)).toEqual([7]);

                const beforeReset = datasets.load(
                    "results",
                    new ArrayBuffer(0),
                    {
                        type: "arrow",
                    }
                );
                datasets.reset("results");
                second.resolve([{ value: 3 }]);
                await beforeReset;
                expect(getCollectorValues(view)).toEqual([1]);
            });
        }
    );

    test("rejects invalid column input without superseding a pending load", async () => {
        const { view } = await createNamedDatasetEngine([{ value: 1 }]);
        const datasets = createTopLevelDatasetApi({ viewRoot: view });
        const pending = deferred();

        await withArrowReader(
            () => pending.promise,
            async () => {
                const load = datasets.load("results", new ArrayBuffer(0), {
                    type: "arrow",
                });

                expect(() =>
                    datasets.setColumns("results", {
                        length: 2,
                        columns: { value: [7] },
                    })
                ).toThrow('Column "value" must have length 2.');
                expect(() =>
                    datasets.setColumns("results", {
                        length: 0,
                        columns: {
                            value: /** @type {any} */ (new BigInt64Array(0)),
                        },
                    })
                ).toThrow(
                    'Column "value" must be an array or numeric typed array.'
                );
                expect(getCollectorValues(view)).toEqual([1]);

                pending.resolve([{ value: 2 }]);
                await load;
                expect(getCollectorValues(view)).toEqual([2]);
            }
        );
    });

    test("rejects a load whose owner is removed while decoding", async () => {
        const { view } = await createHeadlessEngine({
            name: "root",
            vconcat: [
                {
                    name: "owner",
                    datasets: {
                        results: [{ value: 1 }],
                    },
                    data: { name: "results" },
                    mark: "point",
                    encoding: {
                        x: { field: "value", type: "quantitative" },
                    },
                },
            ],
        });
        const api = createViewMutationApi({ viewRoot: view });
        const owner = api.get({ scope: [], view: "owner" });
        const pending = deferred();
        const reader = () => pending.promise;

        await withArrowReader(reader, async () => {
            const load = owner.datasets.load("results", new ArrayBuffer(0), {
                type: "arrow",
            });
            await api.remove(owner);
            pending.resolve([{ value: 2 }]);

            await expect(load).rejects.toMatchObject({
                code: "staleHandle",
            });
        });
    });

    test("rejects a pending load when the embed lifecycle ends", async () => {
        const { view } = await createNamedDatasetEngine([{ value: 1 }]);
        let active = true;
        const datasets = createTopLevelDatasetApi(
            { viewRoot: view },
            () => active
        );
        const pending = deferred();
        const reader = () => pending.promise;

        await withArrowReader(reader, async () => {
            const load = datasets.load("results", new ArrayBuffer(0), {
                type: "arrow",
            });
            active = false;
            pending.resolve([{ value: 2 }]);

            await expect(load).rejects.toMatchObject({
                code: "staleEmbed",
            });
            expect(getCollectorValues(view)).toEqual([1]);
        });
    });

    test("requires named data updates to target the exact owner", async () => {
        const { view } = await createHeadlessEngine({
            datasets: {
                results: [{ value: 1 }],
            },
            vconcat: [
                {
                    name: "consumer",
                    data: { name: "results" },
                    mark: "point",
                    encoding: {
                        x: { field: "value", type: "quantitative" },
                    },
                },
                {
                    name: "undeclared",
                    data: { values: [{ value: 1 }] },
                    mark: "point",
                    encoding: {
                        x: { field: "value", type: "quantitative" },
                    },
                },
            ],
        });
        const api = createViewMutationApi({ viewRoot: view });
        const consumer = api.get({ scope: [], view: "consumer" });
        const undeclared = api.get({ scope: [], view: "undeclared" });

        expect(() => consumer.datasets.set("results", [{ value: 2 }])).toThrow(
            /ancestor view/i
        );
        expect(() =>
            undeclared.datasets.set("missing", [{ value: 2 }])
        ).toThrow(/does not declare/i);
        expect(() =>
            /** @type {any} */ (api.root()).datasets.set("results", {})
        ).toThrow(/not an array/i);
    });

    test("retains an update until a consumer is inserted", async () => {
        const { view } = await createHeadlessEngine({
            name: "owner",
            datasets: {
                results: [],
            },
            vconcat: [],
        });
        const api = createViewMutationApi({ viewRoot: view });
        const owner = api.root();

        owner.datasets.set("results", [{ value: 7 }]);
        await api.insert(owner, {
            name: "consumer",
            data: { name: "results" },
            mark: "point",
            encoding: {
                x: { field: "value", type: "quantitative" },
            },
        });

        const consumerView = view
            .getDescendants()
            .find((candidate) => candidate.explicitName === "consumer");
        if (!consumerView) {
            throw new Error("Expected inserted consumer view.");
        }
        expect(getCollectorValues(consumerView)).toEqual([7]);
    });

    test("updates a dataset owned by an authored layer inside an implicit root", async () => {
        // Browser embeds wrap root layers for chrome, but the authored layer
        // remains the exact dataset owner.
        const { view } = await createHeadlessEngine(
            {
                name: "owner",
                datasets: {
                    results: [{ value: 1 }],
                },
                layer: [
                    {
                        name: "consumer",
                        data: { name: "results" },
                        mark: "point",
                        encoding: {
                            x: { field: "value", type: "quantitative" },
                        },
                    },
                ],
            },
            {
                contextOptions: {
                    viewFactoryOptions: { wrapRoot: true },
                },
            }
        );
        const api = createViewMutationApi({ viewRoot: view });
        const owner = api.get({ scope: [], view: "owner" });
        const consumerView = view
            .getDescendants()
            .find((candidate) => candidate.explicitName === "consumer");
        if (!consumerView) {
            throw new Error("Expected consumer view.");
        }

        expect(api.root().name).toBe("implicitRoot");
        expect(owner.parent()).toBe(api.root());

        owner.datasets.set("results", [{ value: 2 }]);
        expect(getCollectorValues(consumerView)).toEqual([2]);
    });

    test("updates only top-level declarations through the embed dataset API", async () => {
        // The convenience API bypasses an implicit layout root without turning
        // dataset names into a global lookup.
        const { view } = await createHeadlessEngine(
            {
                datasets: {
                    results: [{ value: 1 }],
                },
                layer: [
                    {
                        name: "topLevelConsumer",
                        data: { name: "results" },
                        mark: "point",
                        encoding: {
                            x: { field: "value", type: "quantitative" },
                        },
                    },
                    {
                        name: "nestedOwner",
                        datasets: {
                            results: [{ value: 10 }],
                            nestedOnly: [],
                        },
                        data: { name: "results" },
                        mark: "point",
                        encoding: {
                            x: { field: "value", type: "quantitative" },
                        },
                    },
                ],
            },
            {
                contextOptions: {
                    viewFactoryOptions: { wrapRoot: true },
                },
            }
        );
        const datasets = createTopLevelDatasetApi({ viewRoot: view });
        const topLevelConsumer = view
            .getDescendants()
            .find((candidate) => candidate.explicitName === "topLevelConsumer");
        const nestedOwner = view
            .getDescendants()
            .find((candidate) => candidate.explicitName === "nestedOwner");
        if (!topLevelConsumer || !nestedOwner) {
            throw new Error("Expected named dataset consumers.");
        }

        datasets.set("results", [{ value: 2 }]);

        expect(getCollectorValues(topLevelConsumer)).toEqual([2]);
        expect(getCollectorValues(nestedOwner)).toEqual([10]);
        expect(() => datasets.set("nestedOnly", [])).toThrow(
            /does not declare/i
        );

        datasets.reset("results");
        expect(getCollectorValues(topLevelConsumer)).toEqual([1]);
    });

    test("keeps a shared dataset live after removing one consumer", async () => {
        const { view } = await createHeadlessEngine({
            name: "owner",
            datasets: {
                results: [{ value: 1 }],
            },
            vconcat: [
                {
                    name: "consumerA",
                    data: { name: "results" },
                    mark: "point",
                    encoding: {
                        x: { field: "value", type: "quantitative" },
                    },
                },
                {
                    name: "consumerB",
                    data: { name: "results" },
                    mark: "point",
                    encoding: {
                        x: { field: "value", type: "quantitative" },
                    },
                },
            ],
        });
        const api = createViewMutationApi({ viewRoot: view });
        const owner = api.root();
        const consumerA = api.get({ scope: [], view: "consumerA" });
        const consumerBView = view
            .getDescendants()
            .find((candidate) => candidate.explicitName === "consumerB");
        if (!consumerBView) {
            throw new Error("Expected remaining consumer view.");
        }

        await api.remove(consumerA);
        owner.datasets.set("results", [{ value: 2 }]);

        expect(consumerA.isAlive()).toBe(false);
        expect(getCollectorValues(consumerBView)).toEqual([2]);
    });

    test("keeps a merged named source available for a deferred sibling", async () => {
        const { view } = await createHeadlessEngine({
            datasets: { shared: [{ x: 1 }] },
            vconcat: [
                {
                    name: "first",
                    data: { name: "shared" },
                    vconcat: [{ mark: "point" }],
                },
                {
                    data: { name: "shared" },
                    vconcat: [
                        { name: "deferred", visible: false, mark: "point" },
                    ],
                },
            ],
        });
        const api = createViewMutationApi({ viewRoot: view });
        const deferred = api.get({ scope: [], view: "deferred" });
        await api.remove({ scope: [], view: "first" });
        await deferred.visibility.setOverride(true);
        expect(deferred.data.read({ scope: "all", limit: 1 }).rows).toEqual([
            { x: 1 },
        ]);
        view.disposeSubtree();
    });

    test("inserts a direct spec into a concat container", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            vconcat: [],
        });

        const api = createViewMutationApi({ viewRoot: view });
        const childSpec = makeUnitSpec("trackA");
        const inserted = await api.insert("root", childSpec, { index: 0 });

        expect(inserted.name).toBe("trackA");
        expect(inserted.parent()).toBe(api.root());
        expect(api.root().children()).toEqual([inserted]);
        expect(api.get({ scope: [], view: "trackA" })).toBe(inserted);
        expect(/** @type {any} */ (view).spec.vconcat[0]).not.toBe(childSpec);
    });

    test("initializes chrome views for dynamically inserted concat children", async () => {
        const { view } = await createHeadlessEngine({
            vconcat: [
                {
                    name: "tracks",
                    vconcat: [],
                },
            ],
            config: {
                view: {
                    stroke: "lightgray",
                },
            },
        });

        const api = createViewMutationApi({ viewRoot: view });
        await api.insert(
            { scope: [], view: "tracks" },
            {
                vconcat: [
                    {
                        ...makeUnitSpec("summary"),
                        title: "Summary track",
                    },
                ],
            }
        );

        const summary = view
            .getDescendants()
            .find((descendant) => descendant.name === "summary");
        expect(summary.getDataReadout().getItemCount()).toBeGreaterThan(0);
        const chrome = view
            .getDescendants()
            .filter(
                (descendant) =>
                    descendant !== summary && descendant.dataParent === summary
            );
        expect(chrome.map((descendant) => descendant.name)).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/^axis_/),
                expect.stringMatching(/^backgroundStroke/),
                expect.stringMatching(/^title/),
            ])
        );
        expect(
            chrome.map((descendant) => descendant.getDataInitializationState())
        ).not.toContain("none");
    });

    test("waits for inserted view fonts before loading data", async () => {
        let ready = false;
        /** @type {(() => void) | undefined} */
        let resolveFont;
        let fontRequested = false;
        const fontReady = new Promise((resolve) => {
            resolveFont = () => {
                ready = true;
                resolve();
            };
        });
        const textMetrics = /** @type {any} */ ({
            requestFont: vi.fn(() => {
                fontRequested = true;
                return {
                    measureWidth: (
                        /** @type {string} */ text,
                        /** @type {number} */ size
                    ) => (ready ? text.length * size : 0),
                    getHeight: (/** @type {number} */ size) => size,
                };
            }),
            waitUntilReady: vi.fn(() =>
                fontRequested ? fontReady : Promise.resolve()
            ),
        });
        const { view } = await createHeadlessEngine(
            {
                name: "tracks",
                vconcat: [],
            },
            {
                contextOptions: {
                    textMetrics,
                },
            }
        );

        const api = createViewMutationApi({ viewRoot: view });
        let resolved = false;
        const insertPromise = api
            .insert("root", {
                name: "summary",
                data: { values: [{ label: "abcd" }] },
                transform: [
                    {
                        type: "measureText",
                        field: "label",
                        font: "Roboto Condensed",
                        fontSize: 6,
                        as: "width",
                    },
                ],
                mark: "point",
                encoding: {
                    x: { field: "width", type: "quantitative" },
                },
            })
            .then(() => {
                resolved = true;
            });

        await Promise.resolve();
        expect(resolved).toBe(false);

        if (!resolveFont) {
            throw new Error("Expected font resolver.");
        }
        resolveFont();
        await insertPromise;

        const summary = view
            .getDescendants()
            .find((descendant) => descendant.name === "summary");
        const datum = summary?.getDataReadout()
            ? Array.from(summary.getDataReadout().getData())[0]
            : undefined;
        expect(textMetrics.waitUntilReady).toHaveBeenCalled();
        expect(datum?.width).toBe(24);
    });

    test("prepares a deduplicated outline before inserted text becomes ready", async () => {
        const outlineFont = { name: "Study Sans outline" };
        /** @type {((font: object) => void) | undefined} */
        let resolveOutline;
        const loading = new Promise((resolve) => {
            resolveOutline = resolve;
        });
        const prepareOutlineFont = vi.fn(() => loading);
        const fallbackMeasurement =
            new HeadlessTextMetricsProvider().requestFont();
        const outlineManager = new OutlineTextMetricsProvider(
            prepareOutlineFont,
            {
                requestFont: () => fallbackMeasurement,
                waitUntilReady: () => Promise.resolve(),
            }
        );
        const textMetrics = /** @type {HeadlessTextMetricsProvider} */ (
            /** @type {unknown} */ ({
                requestFont: outlineManager.requestFont.bind(outlineManager),
                waitUntilReady:
                    outlineManager.waitUntilReady.bind(outlineManager),
            })
        );
        const { view } = await createHeadlessEngine(
            { name: "tracks", vconcat: [] },
            { contextOptions: { textMetrics } }
        );
        const api = createViewMutationApi({ viewRoot: view });

        let inserted = false;
        const firstInsertion = api
            .insert("root", makeTextSpec("lateText"))
            .then(() => {
                inserted = true;
            });
        await Promise.resolve();

        expect(inserted).toBe(false);
        expect(prepareOutlineFont).toHaveBeenCalledOnce();
        expect(prepareOutlineFont).toHaveBeenCalledWith({
            family: "Study Sans",
            style: "normal",
            weight: 400,
            implicitFamily: false,
        });

        resolveOutline?.(outlineFont);
        await firstInsertion;
        const lateText = view
            .getDescendants()
            .find((descendant) => descendant.name === "lateText");
        const mark = /** @type {any} */ (lateText).mark;
        expect(mark).not.toHaveProperty("outlineFont");
        expect(outlineManager.getPreparedFont(mark.properties)).toBe(
            outlineFont
        );

        await api.insert("root", makeTextSpec("lateTextAgain"));
        expect(prepareOutlineFont).toHaveBeenCalledOnce();
    });

    test("inserts a direct spec into a layer container", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            layer: [],
        });

        const api = createViewMutationApi({ viewRoot: view });
        const inserted = await api.insert("root", makeUnitSpec("trackA"));

        expect(inserted.type).toBe("unit");
        expect(api.root().children()).toEqual([inserted]);
    });

    test("registers explicit scopes for inserted direct specs", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            vconcat: [],
        });

        const api = createViewMutationApi({ viewRoot: view });
        await api.insert(
            "root",
            {
                name: "summary",
                vconcat: [makeUnitSpec("coverage")],
            },
            { scope: "sampleA" }
        );

        expect(api.get({ scope: ["sampleA"], view: "coverage" }).name).toBe(
            "coverage"
        );
    });

    test("rejects invalid insert indexes without mutating the container", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            vconcat: [],
        });

        const api = createViewMutationApi({ viewRoot: view });

        await expect(
            api.insert("root", makeUnitSpec("trackA"), { index: 1 })
        ).rejects.toMatchObject({ code: "invalidIndex" });
        expect(api.root().children()).toHaveLength(0);
    });

    test("rolls back partially inserted views when initialization fails", async () => {
        const { view } = await createHeadlessEngine({
            name: "tracks",
            vconcat: [],
        });

        const api = createViewMutationApi({ viewRoot: view });

        await expect(
            api.insert("root", {
                name: "badTrack",
                mark: "point",
                encoding: {
                    x: { field: "x", type: "quantitative" },
                },
            })
        ).rejects.toThrow(/data source/i);
        expect(api.root().children()).toHaveLength(0);
        expect(
            /** @type {import("../spec/view.js").VConcatSpec} */ (view.spec)
                .vconcat
        ).toHaveLength(0);
        expect(api.resolve({ scope: [], view: "badTrack" })).toBeUndefined();
    });

    test("rejects duplicate scopes in the same scope", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            vconcat: [],
        });

        const api = createViewMutationApi({ viewRoot: view });

        await api.insert("root", makeUnitSpec("trackA"), {
            scope: "sampleA",
        });

        await expect(
            api.insert("root", makeUnitSpec("trackB"), {
                scope: "sampleA",
            })
        ).rejects.toMatchObject({ code: "duplicateScope" });
        expect(api.root().children()).toHaveLength(1);
    });

    test("rejects insertion under unsupported parent views", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            vconcat: [makeUnitSpec("trackA")],
        });

        const api = createViewMutationApi({ viewRoot: view });
        const unit = api.get({ scope: [], view: "trackA" });

        await expect(
            api.insert(unit, makeUnitSpec("trackB"))
        ).rejects.toMatchObject({ code: "unsupportedContainer" });
    });

    test("rejects unsupported child specs for layer containers", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            layer: [],
        });

        const api = createViewMutationApi({ viewRoot: view });

        await expect(
            api.insert("root", {
                name: "nestedConcat",
                vconcat: [makeUnitSpec("trackA")],
            })
        ).rejects.toMatchObject({ code: "unsupportedChildSpec" });
        expect(api.root().children()).toHaveLength(0);
    });

    test("removes a child from a concat container", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            vconcat: [makeUnitSpec("trackA"), makeUnitSpec("trackB")],
        });

        const api = createViewMutationApi({ viewRoot: view });
        const trackA = api.get({ scope: [], view: "trackA" });

        await api.remove(trackA);

        expect(trackA.isAlive()).toBe(false);
        expect(api.resolve(trackA)).toBeUndefined();
        expect(api.resolve({ scope: [], view: "trackA" })).toBeUndefined();
        expect(
            api
                .root()
                .children()
                .map((child) => child.name)
        ).toEqual(["trackB"]);
    });

    test("keeps shared concat axes after removing an inserted child", async () => {
        const { view } = await createHeadlessEngine({
            vconcat: [
                {
                    name: "tracks",
                    spacing: 4,
                    resolve: {
                        axis: { x: "shared" },
                    },
                    vconcat: [
                        makeSignalTrackSpec("signal", 80, "steelblue"),
                        makeVariantsTrackSpec(),
                    ],
                },
            ],
            config: {
                view: {
                    stroke: "lightgray",
                },
            },
        });

        const api = createViewMutationApi({ viewRoot: view });
        const tracksView = view
            .getDescendants()
            .find((descendant) => descendant.name === "tracks");
        if (!tracksView) {
            throw new Error("Expected tracks view.");
        }

        expect(countBottomAxes(tracksView)).toBe(1);
        expect(countRenderedViews(renderToLayout(view), "axis_bottom")).toBe(1);
        expect(
            getBottomAxisSubtreeViews(tracksView).map((descendant) =>
                descendant.getDataInitializationState()
            )
        ).not.toContain("none");

        const inserted = await api.insert(
            { scope: [], view: "tracks" },
            makeSignalTrackSpec("summary", 50, "seagreen"),
            { scope: "summary-1" }
        );
        expect(countBottomAxes(tracksView)).toBe(1);
        expect(countRenderedViews(renderToLayout(view), "axis_bottom")).toBe(1);
        expect(
            getBottomAxisSubtreeViews(tracksView).map((descendant) =>
                descendant.getDataInitializationState()
            )
        ).not.toContain("none");

        await api.remove(inserted);

        expect(countBottomAxes(tracksView)).toBe(1);
        expect(countRenderedViews(renderToLayout(view), "axis_bottom")).toBe(1);
        expect(
            getBottomAxisSubtreeViews(tracksView).map((descendant) =>
                descendant.getDataInitializationState()
            )
        ).not.toContain("none");
    });

    test("initializes and renders guides inside inserted nested containers", async () => {
        const { view } = await createHeadlessEngine({
            config: { legend: { disable: false } },
            vconcat: [],
        });
        const api = createViewMutationApi({ viewRoot: view });

        // The inserted concat needs its own guide preparation before data setup.
        await api.insert("root", {
            name: "nested",
            hconcat: [makeVariantsTrackSpec()],
        });

        expect(countBottomAxes(view)).toBe(1);
        const layout = renderToLayout(view);
        expect(countRenderedViews(layout, "axis_bottom")).toBe(1);
        expect(getRenderedLegendRegions(layout)).toHaveLength(1);
        const guides = view
            .getDescendants()
            .filter(
                (descendant) =>
                    descendant instanceof AxisView ||
                    descendant instanceof LegendView
            );
        expect(
            guides.flatMap((guide) =>
                guide
                    .getDescendants()
                    .map((descendant) =>
                        descendant.getDataInitializationState()
                    )
            )
        ).not.toContain("none");
        view.disposeSubtree();
    });

    test("measures legends for inserted concat children", async () => {
        const { view } = await createHeadlessEngine({
            vconcat: [
                {
                    name: "tracks",
                    spacing: 4,
                    resolve: {
                        axis: { x: "shared" },
                    },
                    vconcat: [
                        makeSignalTrackSpec("signal", 80, "steelblue"),
                        makeVariantsTrackSpec(),
                    ],
                },
            ],
        });

        const api = createViewMutationApi({ viewRoot: view });
        expect(getRenderedLegendRegions(renderToLayout(view))).toHaveLength(1);
        expect(getLegends(view)).toHaveLength(1);

        await api.insert(
            { scope: [], view: "tracks" },
            makeVariantsTrackSpec(),
            { scope: "variants-2" }
        );

        const renderedLegendRegions = getRenderedLegendRegions(
            renderToLayout(view)
        );
        expect(renderedLegendRegions).toHaveLength(2);
        expect(getLegends(view).map((legend) => legend.isActive())).toEqual([
            true,
            true,
        ]);
        expect(
            renderedLegendRegions.map(({ coords }) => getLayoutHeight(coords))
        ).not.toContain(0);
        expect(getLegends(view)).toHaveLength(2);
        expect(
            getLegends(view).flatMap((legend) =>
                legend
                    .getDescendants()
                    .map((descendant) =>
                        descendant.getDataInitializationState()
                    )
            )
        ).not.toContain("none");
    });

    test("creates shared concat legends introduced by an inserted child", async () => {
        const { view } = await createHeadlessEngine({
            vconcat: [
                {
                    name: "tracks",
                    spacing: 4,
                    resolve: {
                        axis: { x: "shared" },
                        scale: { color: "shared" },
                        legend: { color: "shared" },
                    },
                    vconcat: [makeSignalTrackSpec("signal", 80, "steelblue")],
                },
            ],
        });

        const api = createViewMutationApi({ viewRoot: view });
        expect(getLegends(view)).toHaveLength(0);

        await api.insert(
            { scope: [], view: "tracks" },
            makeVariantsTrackSpec(),
            { scope: "variants-1" }
        );

        // The shared legend lives outside the inserted subtree.
        const legends = getLegends(view);
        expect(legends).toHaveLength(1);
        expect(
            legends[0]
                .getDescendants()
                .every((descendant) => descendant.isDataInitialized())
        ).toBe(true);
        expect(getRenderedLegendRegions(renderToLayout(view))).toHaveLength(1);
    });

    test("removes a child from a layer container", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            layer: [makeUnitSpec("trackA"), makeUnitSpec("trackB")],
        });

        const api = createViewMutationApi({ viewRoot: view });

        await api.remove({ scope: [], view: "trackB" });

        expect(
            api
                .root()
                .children()
                .map((child) => child.name)
        ).toEqual(["trackA"]);
    });

    test("rejects removing the root view", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            vconcat: [makeUnitSpec("trackA")],
        });

        const api = createViewMutationApi({ viewRoot: view });

        await expect(api.remove("root")).rejects.toMatchObject({
            code: "cannotRemoveRoot",
        });
        expect(api.root().children()).toHaveLength(1);
    });

    test("moves a concat child within its current parent", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            vconcat: [
                makeUnitSpec("trackA"),
                makeUnitSpec("trackB"),
                makeUnitSpec("trackC"),
            ],
        });

        const api = createViewMutationApi({ viewRoot: view });
        const trackB = api.get({ scope: [], view: "trackB" });
        const moved = await api.move(trackB, { index: 2 });

        expect(moved).toBe(trackB);
        expect(trackB.isAlive()).toBe(true);
        expect(
            api
                .root()
                .children()
                .map((child) => child.name)
        ).toEqual(["trackA", "trackC", "trackB"]);
        const spec = /** @type {import("../spec/view.js").VConcatSpec} */ (
            view.spec
        );
        expect(spec.vconcat.map((childSpec) => childSpec.name)).toEqual([
            "trackA",
            "trackC",
            "trackB",
        ]);
    });

    test("moves a layer child within its current parent", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            layer: [
                makeUnitSpec("trackA"),
                makeUnitSpec("trackB"),
                makeUnitSpec("trackC"),
            ],
        });

        const api = createViewMutationApi({ viewRoot: view });
        await api.move({ scope: [], view: "trackC" }, { index: 0 });

        expect(
            api
                .root()
                .children()
                .map((child) => child.name)
        ).toEqual(["trackC", "trackA", "trackB"]);
        const spec = /** @type {import("../spec/view.js").LayerSpec} */ (
            view.spec
        );
        expect(spec.layer.map((childSpec) => childSpec.name)).toEqual([
            "trackC",
            "trackA",
            "trackB",
        ]);
    });

    test("rejects invalid move indexes without mutating the container", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            vconcat: [makeUnitSpec("trackA"), makeUnitSpec("trackB")],
        });

        const api = createViewMutationApi({ viewRoot: view });

        await expect(
            api.move({ scope: [], view: "trackA" }, { index: 2 })
        ).rejects.toMatchObject({ code: "invalidIndex" });
        expect(
            api
                .root()
                .children()
                .map((child) => child.name)
        ).toEqual(["trackA", "trackB"]);
    });

    test("rejects moving the root view", async () => {
        const { view } = await createHeadlessViewHierarchy({
            name: "tracks",
            vconcat: [makeUnitSpec("trackA")],
        });

        const api = createViewMutationApi({ viewRoot: view });

        await expect(api.move("root", { index: 0 })).rejects.toMatchObject({
            code: "cannotMoveRoot",
        });
    });

    test("returns layout bounds for addressed views after rendering", async () => {
        const { view } = await createHeadlessEngine({
            name: "tracks",
            vconcat: [
                makeSignalTrackSpec("signal", 80, "steelblue"),
                makeVariantsTrackSpec(),
            ],
        });
        const api = createViewMutationApi({ viewRoot: view });

        expect(
            api.getLayoutBounds({ scope: [], view: "signal" })
        ).toBeUndefined();

        renderToLayout(view);

        expect(api.getLayoutBounds({ scope: [], view: "signal" })).toEqual({
            x: expect.any(Number),
            y: expect.any(Number),
            width: expect.any(Number),
            height: 80,
        });
    });

    test("subscribes to layout updates", async () => {
        /** @type {Map<import("../genomeSpy.js").BroadcastEventType, Set<(message: import("./view.js").BroadcastMessage) => void>>} */
        const listeners = new Map();
        /** @type {(type: import("../genomeSpy.js").BroadcastEventType, listener: (message: import("./view.js").BroadcastMessage) => void) => void} */
        const addBroadcastListener = (type, listener) => {
            const typeListeners = listeners.get(type) ?? new Set();
            typeListeners.add(listener);
            listeners.set(type, typeListeners);
        };
        /** @type {(type: import("../genomeSpy.js").BroadcastEventType, listener: (message: import("./view.js").BroadcastMessage) => void) => void} */
        const removeBroadcastListener = (type, listener) => {
            listeners.get(type)?.delete(listener);
        };
        const emit = (
            /** @type {import("../genomeSpy.js").BroadcastEventType} */ type
        ) => {
            for (const listener of listeners.get(type) ?? []) {
                listener({ type });
            }
        };
        const { view } = await createHeadlessEngine(
            {
                name: "tracks",
                vconcat: [makeUnitSpec("trackA")],
            },
            {
                contextOptions: {
                    addBroadcastListener,
                    removeBroadcastListener,
                },
            }
        );
        const api = createViewMutationApi({ viewRoot: view });
        const listener = vi.fn();

        const unsubscribe = api.subscribeToLayout(listener);
        emit("layoutComputed");
        unsubscribe();
        emit("layoutComputed");

        expect(listener).toHaveBeenCalledTimes(1);
    });

    test("disposes mark subscriptions when their view is disposed", async () => {
        const { view } = await createHeadlessEngine(makeUnitSpec("track"));
        const unsubscribeMark = vi.fn();
        const unsubscribeHover = vi.fn();
        const api = createViewMutationApi({
            viewRoot: view,
            subscribeNativeEvent: vi.fn(),
            subscribeMarkEvent: vi.fn(() => unsubscribeMark),
            subscribeHover: vi.fn(() => unsubscribeHover),
            pick: vi.fn(async () => ({
                status: /** @type {const} */ ("empty"),
            })),
        });
        const handle = api.root();

        handle.marks.subscribe("click", () => {});
        handle.marks.observeHover(() => {});

        view.dispose();

        expect(unsubscribeMark).toHaveBeenCalledOnce();
        expect(unsubscribeHover).toHaveBeenCalledOnce();
    });

    test("defers layout reflow until the outer transaction completes", async () => {
        const requestLayoutReflow = vi.fn();
        const { view } = await createHeadlessEngine(
            {
                name: "tracks",
                vconcat: [{ mark: "point", data: { values: [{}] } }],
            },
            {
                contextOptions: {
                    requestLayoutReflow,
                },
            }
        );

        requestLayoutReflow.mockClear();

        const api = createViewMutationApi({ viewRoot: view });
        const [unnamed] = api.root().children();
        await api.transaction(async (views) => {
            await api.root().visibility.setOverride(false);
            expect(unnamed.visibility.locallyVisible).toBe(true);
            await api.root().visibility.setOverride(undefined);
            expect(unnamed.visibility.staticDefault).toBe(true);
            await unnamed.visibility.setOverride(true);
            expect(unnamed.visibility.override).toBe(true);
            await unnamed.visibility.setOverride(false);
            expect(unnamed.visibility.locallyVisible).toBe(false);
            await views.insert("root", makeUnitSpec("trackA"));
            await views.transaction(async (nestedViews) => {
                await nestedViews.insert("root", makeUnitSpec("trackB"));
            });

            expect(requestLayoutReflow).not.toHaveBeenCalled();
        });

        expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
        expect(
            api
                .root()
                .children()
                .map((child) => child.name)
        ).toEqual([undefined, "trackA", "trackB"]);
    });

    test.each([false, true])(
        "joins relevant first-show work when an unrelated track becomes visible in the same turn (show %s)",
        async (visible) => {
            const { view } = await createHeadlessEngine({
                params: [{ name: "showDetail", value: false }],
                vconcat: [
                    { ...makeUnitSpec("coverage"), visible: !visible },
                    {
                        name: "branch",
                        vconcat: [
                            {
                                ...makeUnitSpec("detail"),
                                data: { values: [{ x: 3, y: 4 }] },
                                visible: { expr: "showDetail" },
                            },
                        ],
                    },
                ],
            });
            const api = createViewMutationApi({ viewRoot: view });
            const [coverage, branch] = api.root().children();
            const started = Promise.withResolvers();
            const finish = Promise.withResolvers();
            const load = InlineSource.prototype.load;
            const loading = vi
                .spyOn(InlineSource.prototype, "load")
                .mockImplementation(async function () {
                    if (this.view.explicitName === "detail") {
                        started.resolve();
                        await finish.promise;
                    }
                    await load.call(this);
                });
            try {
                const changed = vi.fn();
                const change = coverage.visibility
                    .setOverride(visible)
                    .then(changed);
                // This same-turn change can be picked up by the manual refresh.
                view.paramRuntime.setValue("showDetail", true);
                await started.promise;
                await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce());
                await change;
                expect(coverage.visibility.locallyVisible).toBe(visible);
                if (visible)
                    expect(
                        coverage.data.read({ scope: "all", limit: 1 }).rows
                    ).toHaveLength(1);

                const shown = vi.fn();
                const show = branch.visibility.setOverride(true).then(shown);
                await vi.waitFor(() =>
                    expect(branch.visibility.override).toBe(true)
                );
                expect(shown).not.toHaveBeenCalled();
                finish.resolve();
                await show;
                expect(
                    branch.children()[0].data.read({ scope: "all", limit: 1 })
                        .rows
                ).toHaveLength(1);
                expect(loading).toHaveBeenCalledTimes(visible ? 2 : 1);
            } finally {
                finish.resolve();
                loading.mockRestore();
                view.disposeSubtree();
            }
        }
    );

    test("serializes concurrently started mutations inside a transaction", async () => {
        const { view } = await createHeadlessEngine({
            name: "tracks",
            vconcat: [],
        });
        const api = createViewMutationApi({ viewRoot: view });

        // Concurrent callers should still observe the same serialized mutation
        // semantics as mutations that are started outside a transaction.
        await api.transaction(async (views) => {
            await Promise.all([
                views.insert("root", makeUnitSpec("trackA")),
                views.insert("root", makeUnitSpec("trackB")),
            ]);
        });

        expect(
            api
                .root()
                .children()
                .map((child) => child.name)
        ).toEqual(["trackA", "trackB"]);
    });

    test("waits for unawaited transaction mutations before resolving", async () => {
        const requestLayoutReflow = vi.fn();
        const { view } = await createHeadlessEngine(
            {
                name: "tracks",
                vconcat: [],
            },
            {
                contextOptions: {
                    requestLayoutReflow,
                },
            }
        );

        requestLayoutReflow.mockClear();

        const api = createViewMutationApi({ viewRoot: view });
        // The transaction boundary is the commit point, so even fire-and-forget
        // mutations started inside it must finish before the promise resolves.
        await api.transaction((views) => {
            views.insert("root", makeUnitSpec("trackA"));
            views.insert("root", makeUnitSpec("trackB"));
        });

        expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
        expect(
            api
                .root()
                .children()
                .map((child) => child.name)
        ).toEqual(["trackA", "trackB"]);
    });

    test("waits for chained unawaited transaction mutations before resolving", async () => {
        const { view } = await createHeadlessEngine({
            name: "tracks",
            vconcat: [],
        });
        const api = createViewMutationApi({ viewRoot: view });

        // Promise continuations can enqueue more mutation work before the
        // transaction closes. The commit boundary must include that work too.
        await api.transaction((views) => {
            views
                .insert("root", makeUnitSpec("trackA"))
                .then(() => views.insert("root", makeUnitSpec("trackB")));
        });

        expect(
            api
                .root()
                .children()
                .map((child) => child.name)
        ).toEqual(["trackA", "trackB"]);
    });
});
