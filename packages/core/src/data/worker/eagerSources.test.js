import { afterEach, assert, expect, onTestFinished, test, vi } from "vitest";
import { startPerformanceProfiler } from "../../debug/performanceProfiler.js";
import CanvasXIndexManager from "../../rendering/canvas2d/canvasXIndexManager.js";
import { getMarkFacet } from "../../rendering/immediate/markData.js";
import { getPackedMarkData } from "../../rendering/webgpu/webGpuMarkData.js";
import PlacementSource from "../../view/layout/placementSource.js";
import { getSpecErrorLocation } from "../../utils/specError.js";
import { getRequiredScaleResolution } from "../../scales/scaleResolutionTestUtils.js";
import { createDataflowDebugSnapshot } from "../../debug/dataflowDebugSnapshot.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import ColumnarReadout from "../columnarReadout.js";
import { workerFixture } from "../columnar/tests/sourceFixtures.js";
import { makeReplacementDictionaryStream } from "../formats/arrow.test.fixture.js";
import * as parquet from "../formats/parquetColumns.js";
import { getReader } from "../formats/builtInReader.js";
import {
    emptyParquetFixture,
    parquetFixture,
} from "../formats/parquet.test.fixture.js";
import { createTestEmbed } from "../../view/embedTestUtils.js";
import { createPickedTooltip } from "../../tooltip/tooltipContext.js";
import UnitView from "../../view/unitView.js";

afterEach(() => vi.unstubAllGlobals());

/**
 * @param {import("../../spec/root.js").RootSpec} spec
 * @param {(fragment: object) => string | undefined} [getSpecOrigin]
 */
async function launch(spec, getSpecOrigin) {
    const worker = workerFixture();
    const reportError = vi.fn();
    const { view } = await createHeadlessEngine(spec, {
        contextOptions: {
            dataflowWorkerFactory: worker.factory,
            reportError,
            getSpecOrigin,
        },
    });
    onTestFinished(() => view.disposeSubtree());
    return {
        ...worker,
        reportError,
        view,
        rows: () => Array.from(view.getDataReadout().getData()),
    };
}

test.each(
    /** @type {import("../../spec/transform.js").TransformParams[]} */ ([
        { type: "project", fields: ["value", "missing"] },
        {
            type: "filterViewport",
            windowSize: 10,
            start: "value",
            end: "missing",
        },
        {
            type: "aggregate",
            fields: ["value", "missing"],
            ops: ["sum", "sum"],
        },
        { type: "collect", sort: { field: ["value", "missing"] } },
        {
            type: "joinaggregate",
            fields: ["value", "missing"],
            ops: ["sum", "sum"],
        },
    ])
)(
    "locates the same $type field on the main thread and in a worker",
    async (transform) => {
        const sort = transform.type === "collect" && transform.sort;
        const declaration = sort || transform;
        const origin = sort ? "/transform/1/sort" : "/transform/1";

        /** @param {object} fragment */
        const getSpecOrigin = (fragment) =>
            fragment === declaration ? origin : undefined;

        /** @type {import("../../spec/root.js").RootSpec} */
        const spec = {
            data: { values: [{ value: 1 }, { value: 1 }] },
            transform: [{ type: "project", fields: ["value"] }, transform],
            mark: "point",
        };

        if (transform.type === "filterViewport") {
            spec.encoding = {
                x: { field: "value", type: "index", scale: { domain: [0, 9] } },
            };
        }

        /** @param {Error} error */
        function checkError(error) {
            expect(error.message).toBe(
                'Invalid field "missing". Available fields or properties: value'
            );
            expect(getSpecErrorLocation(error)).toEqual({
                origin,
                path:
                    transform.type === "filterViewport"
                        ? ["end"]
                        : [sort ? "field" : "fields", 1],
            });
            return true;
        }

        await expect(
            createHeadlessEngine(spec, { contextOptions: { getSpecOrigin } })
        ).rejects.toSatisfy(checkError);
        const { reportError } = await launch(
            { ...spec, execution: "worker" },
            getSpecOrigin
        );
        checkError(reportError.mock.calls[0][0]);
    }
);

test("a worker sort failure points to the inherited encoding field", async () => {
    const x = {
        field: "missing",
        type: /** @type {const} */ ("index"),
        buildIndex: true,
        scale: { domain: [0, 10] },
    };
    const { reportError } = await launch(
        {
            execution: "worker",
            data: { values: [{ v: 1 }, { v: 2 }] },
            transform: [{ type: "project", fields: ["v"] }],
            encoding: { x },
            layer: [{ name: "reads", mark: "point" }],
        },
        (spec) => (spec === x ? "inherited" : undefined)
    );
    const [[error]] = reportError.mock.calls;
    expect(error.message).toContain('encoding channel "x"');
    expect(error.cause.message).toContain(
        'Invalid field "missing". Available fields or properties: v'
    );
    expect(getSpecErrorLocation(error)).toEqual({
        origin: "inherited",
        path: ["field"],
    });
});

test.each(/** @type {const} */ (["main", "worker"]))(
    "only files with visible rows supply retained fields on %s",
    async (execution) => {
        /** @type {Record<string, string>} */
        const files = {
            "empty.tsv": "id\tlabel\n",
            "filtered.tsv": "id\tlabel\n0\told",
            "visible.tsv": "id\tscore\n1\t4",
        };
        vi.stubGlobal(
            "fetch",
            async (/** @type {string} */ url) =>
                new Response(files[url.split("/").at(-1)])
        );
        vi.spyOn(console, "error").mockImplementation(() => {});
        const { view } = await launch({
            execution,
            data: { url: Object.keys(files) },
            transform: [{ type: "filter", expr: "datum.id > 0" }],
            mark: "point",
            encoding: { retain: { field: "label" } },
        });
        const readout = view.getDataReadout();
        assert(readout instanceof ColumnarReadout);
        expect(readout.failure?.error).toMatchObject({
            message: expect.stringMatching(/Invalid field "label".*id, score$/),
        });
    }
);

/**
 * Compare identical terminal views without sharing their scales or worker output.
 * @param {import("../../spec/view.js").ViewSpecBase} parent
 * @param {import("../../spec/view.js").UnitSpec} child
 */
async function pairedViews(parent, child) {
    const { factory, replies } = workerFixture();
    const { root, views } = await createTestEmbed(
        {
            ...parent,
            resolve: { scale: { x: "independent" } },
            vconcat: [
                { ...child, name: "local", execution: "main" },
                { ...child, name: "worker", execution: "worker" },
            ],
        },
        {
            contextOptions: {
                dataflowWorkerFactory: factory,
                publicFieldPolicy: "encoded",
            },
        }
    );
    const units = root.getDescendants().filter((v) => v instanceof UnitView);
    expect(units).toHaveLength(2);
    const reply = replies.find((r) => Array.isArray(r.outcome));
    expect(reply, "Expected a worker table reply").toBeDefined();
    const { columns } = reply.outcome[0].table[0].blocks[0];
    return { root, views, units, columns };
}

test.each([
    { expr: "datum.record[key]", low: 2, high: 5, full: false },
    { expr: "datum[key]", low: 3, high: 7, full: true },
])(
    "keeps the columns needed when the key changes in $expr",
    async ({ expr, low, high, full }) => {
        const { root, units, columns } = await pairedViews(
            {
                params: [{ name: "key", value: "low" }],
                data: {
                    values: [{ record: { low: 2, high: 5 }, low: 3, high: 7 }],
                },
            },
            {
                transform: [{ type: "formula", expr: "42", as: "unused" }],
                mark: "point",
                encoding: { size: { expr, type: "quantitative", scale: null } },
            }
        );

        expect(columns).toHaveProperty("record");
        expect("unused" in columns).toBe(full);

        const sizes = () =>
            units.map((view) => {
                const [row] = view.getDataReadout().getData();
                return view.mark.encoders.size(row);
            });
        expect(sizes()).toEqual([low, low]);
        root.paramRuntime.setValue("key", "high");
        await root.paramRuntime.whenPropagated();
        expect(sizes()).toEqual([high, high]);
    }
);

test("local and worker views agree on coverage of expanded exons", async () => {
    const values = [
        { start: 10, exons: "1,3;3,2", label: "gene:A" },
        { start: 20, exons: "0,2", label: "unknown" },
    ];
    const { units } = await pairedViews(
        { data: { values } },
        {
            transform: [
                { type: "flattenDelimited", field: "exons", separator: ";" },
                { type: "flattenCompressedExons" },
                {
                    type: "regexExtract",
                    field: "label",
                    regex: "^gene:(.*)$",
                    as: "gene",
                    skipInvalidInput: true,
                },
                {
                    type: "categoricalCoverage",
                    start: "exonStart",
                    end: "exonEnd",
                    category: "gene",
                },
            ],
            mark: "point",
            encoding: { retain: "*" },
        }
    );
    for (const unit of units)
        expect(Array.from(unit.getDataReadout().getData())).toMatchObject([
            { exonStart: 11, exonEnd: 13, category: "A", count: 1 },
            { exonStart: 13, exonEnd: 14, category: "A", count: 2 },
            { exonStart: 14, exonEnd: 15, category: "A", count: 1 },
        ]);
});

test("local and worker views agree on totals for intersecting sets", async () => {
    const values = [
        { sample: "a", gene: "X" },
        { sample: "a", gene: "Y" },
        { sample: "b", gene: "Y" },
    ];
    const retain = ["profileKey", "set", "total"].map((field) => ({ field }));
    const { units, columns } = await pairedViews(
        { data: { values } },
        {
            transform: [
                { type: "setIntersection", element: "sample", set: "gene" },
                { type: "filter", expr: "datum.member" },
                {
                    type: "joinaggregate",
                    groupby: ["set"],
                    ops: ["sum"],
                    fields: ["profileSize"],
                    as: ["total"],
                },
            ],
            mark: "point",
            encoding: { retain },
        }
    );

    expect(columns).not.toHaveProperty("profileSize");
    for (const unit of units)
        expect(Array.from(unit.getDataReadout().getData())).toMatchObject([
            { profileKey: "11", set: "X", total: 1 },
            { profileKey: "11", set: "Y", total: 2 },
            { profileKey: "01", set: "Y", total: 2 },
        ]);
});

test("local and worker views agree after folding file-specific sample columns", async () => {
    vi.stubGlobal(
        "fetch",
        async (/** @type {string} */ url) =>
            new Response(
                url.endsWith("a.tsv")
                    ? "FILTER\tA.AF\tB.AF\nPASS\t0.1\t0.4"
                    : "FILTER\tC.AF\nFAIL\t0.7"
            )
    );
    const { root, views, units, columns } = await pairedViews(
        {
            params: [{ name: "minimum", value: 0 }],
            data: { url: ["a.tsv", "b.tsv"] },
            // Discover the sample names per file before entering the worker.
            transform: [
                {
                    type: "formula",
                    expr: "datum.FILTER === 'PASS'",
                    as: "passesFilter",
                },
                {
                    type: "regexFold",
                    columnRegex: "^(.*)\\.AF$",
                    asValue: "VAF",
                },
            ],
        },
        {
            transform: [
                { type: "formula", expr: "+datum.VAF", as: "VAF" },
                { type: "filter", expr: "datum.VAF >= minimum" },
            ],
            mark: "point",
            encoding: {
                key: { field: "sample" },
                x: { field: "VAF", type: "quantitative", axis: null },
                tooltip: { expr: "datum.passesFilter ? 'pass' : 'fail'" },
            },
        }
    );
    expect(columns).toHaveProperty("passesFilter");
    expect(columns).not.toHaveProperty("FILTER");

    const rows = [
        { sample: "A", VAF: 0.1 },
        { sample: "B", VAF: 0.4 },
        { sample: "C", VAF: 0.7 },
    ];

    /** @param {number} start First sample above the threshold. */
    async function checkRows(start) {
        for (const view of units) {
            const handle = views.get({ scope: [], view: view.name });
            await vi.waitFor(() =>
                expect(
                    handle.data.read({ scope: "all", limit: 5 }).rows
                ).toEqual(rows.slice(start))
            );
            const x = getRequiredScaleResolution(view, "x");
            expect(Array.from(x.getDataDomain())).toEqual([
                rows[start].VAF,
                0.7,
            ]);
            const labels = Array.from(
                view.getDataReadout().getData(),
                (datum) =>
                    createPickedTooltip({ datum, mark: view.mark }).context
                        .tooltipRows[0].value
            );
            expect(labels).toEqual(["pass", "pass", "fail"].slice(start));
        }
    }

    await checkRows(0);
    root.paramRuntime.setValue("minimum", 0.3);
    await checkRows(1);
});

test("worker collects sorted locus marks within facets across input files", async () => {
    vi.stubGlobal("fetch", async (/** @type {string} */ url) =>
        Response.json([
            {
                group: "A",
                chrom: "chr1",
                pos: url.endsWith("a.json") ? 50 : 10,
            },
            { group: "B", chrom: "chr2", pos: 30 },
        ])
    );
    const { view, replies, reportError } = await launch({
        assembly: "hg38",
        execution: "worker",
        data: { url: ["a.json", "b.json"] },
        transform: [{ type: "formula", expr: "datum.pos", as: "p" }],
        facet: { field: "group" },
        spec: {
            layer: [
                {
                    name: "reads",
                    mark: "point",
                    encoding: {
                        x: {
                            type: "locus",
                            chrom: "chrom",
                            pos: "p",
                            buildIndex: true,
                            scale: { zoom: true },
                        },
                    },
                },
                {
                    name: "filtered",
                    mark: "point",
                    transform: [
                        { type: "filter", expr: "datum.group === 'B'" },
                    ],
                },
            ],
        },
    });
    expect(reportError).not.toHaveBeenCalled();
    const [reads, filtered] = ["reads", "filtered"].map(
        (name) =>
            /** @type {import("../columnarReadout.js").default} */ (
                view
                    .getDescendants()
                    .find((v) => v.name === name)
                    .getDataReadout()
            )
    );
    // Both terminal operators request space together. The returned tables
    // must already have the IDs used for reverse lookups by the host.
    expect(replies.filter((r) => r.blockRequests)).toMatchObject([
        { blockRequests: [1, 1] },
    ]);
    const results = replies.find((r) => Array.isArray(r.outcome)).outcome;
    expect(results).toContainEqual(
        expect.objectContaining({ table: reads.snapshot.facets })
    );
    const rows = Array.from(reads.getFacetRows(["A"]));
    expect(rows.map((r) => r.pos)).toEqual([10, 50]);
    for (const row of rows)
        expect(reads.findDatumByUniqueId(row.__uniqueId)).toEqual(row);
    expect(reads.snapshot.facets[0].blocks.map((b) => b.file)).toMatchObject([
        { url: "b.json" },
        { url: "a.json" },
    ]);
    expect(Array.from(filtered.getFacetRows(["A"]))).toEqual([]);
    expect(Array.from(filtered.getFacetRows(["B"]))).toHaveLength(2);
});

test("worker ranges follow facet order in Canvas and reordered WebGPU placements", async () => {
    // Split each facet across files in reverse order. A long first interval
    // must still be a candidate when the viewport is near the middle.
    vi.stubGlobal("fetch", async (/** @type {string} */ url) =>
        Response.json(
            ["A", "B"].flatMap((group) =>
                Array.from({ length: 512 }, (_, i) => {
                    const start = i + (url.endsWith("a.json") ? 512 : 0);
                    const end = start === 0 && group === "A" ? 600 : start + 1;
                    return { group, start, end };
                })
            )
        )
    );
    const { view } = await launch({
        execution: "worker",
        data: { url: ["a.json", "b.json"] },
        params: [{ name: "shortOnly", value: false }],
        transform: [
            {
                type: "filter",
                expr: "!shortOnly || datum.end - datum.start === 1",
            },
        ],
        facet: { field: "group" },
        spec: {
            name: "spans",
            mark: "rect",
            encoding: {
                x: {
                    field: "start",
                    type: "quantitative",
                    buildIndex: true,
                    scale: {
                        domain: [400, 410],
                        zoom: { extent: [0, 1000000000] },
                        zero: false,
                        nice: false,
                    },
                },
                x2: { field: "end" },
            },
        },
    });
    const { mark } = /** @type {import("../../view/unitView.js").default} */ (
        view.getDescendants().find((v) => v.name === "spans")
    );

    // Restore the previous profiler along with the fetch stub.
    vi.stubGlobal(Symbol.for("genome-spy.performance-profiler"), undefined);
    const profiler = startPerformanceProfiler();
    const canvas = new CanvasXIndexManager();
    const target = /** @type {[number, number]} */ ([0, 0]);
    expect(canvas.prepare(mark)).toBe(true);
    for (const id of ["A", "B"]) {
        expect(
            canvas.query(getMarkFacet(mark, { facetId: [id] }), target)
        ).toBe(true);
        // The viewport includes one span of guard space on either side.
        expect(target).toEqual([id === "A" ? 0 : 384, 448]);
    }

    const source = new PlacementSource();
    source.replaceTopology([["B"], ["A"]], new Float32Array(8));
    const { placementRanges } = getPackedMarkData(mark, source);
    expect(placementRanges[0].xIndex(390, 420)).toEqual([384, 448]);
    expect(placementRanges[1].xIndex(390, 420)).toEqual([1024, 1472]);

    // Candidate parity alone would also pass if the host rebuilt the bins.
    const { countTotals } = profiler.snapshot();
    expect(countTotals.canvasXIndexBuilds).toBeUndefined();
    expect(countTotals.webgpuXIndexBuilds).toBeUndefined();

    view.paramRuntime.setValue("shortOnly", true);
    await vi.waitFor(() =>
        expect(getMarkFacet(mark, { facetId: ["A"] })).toHaveLength(1023)
    );
    expect(canvas.prepare(mark)).toBe(true);
    canvas.query(getMarkFacet(mark, { facetId: ["A"] }), target);
    // Removing the long row shifts the first bin to start at 1.
    expect(target).toEqual([383, 448]);

    // The host rebuild for a different zoom extent still fits the same facet.
    const resolution = mark.unitView.getEncodingScaleResolution("x");
    vi.spyOn(resolution, "zoomExtent", "get").mockReturnValue([0, 4096]);
    const changed = getPackedMarkData(mark, source);
    expect(changed.placementRanges[0].xIndex(390, 420)).toEqual([384, 448]);
});

test("worker domains follow facet and file order and leave large unions local", async () => {
    // Each file can use byte codes for both columns. Only the sample
    // vocabulary still fits when the dictionaries are combined.
    vi.stubGlobal("fetch", async (/** @type {string} */ url) => {
        const first = url.endsWith("a.json");
        const samples = first ? ["b", "z"] : ["a", "b"];
        return Response.json(
            Array.from({ length: 4096 }, (_, i) => ({
                group: i % 2 ? "B" : "A",
                sample: samples[i % 2],
                id: "s" + ((i % 150) + (first ? 0 : 150)),
            }))
        );
    });
    const { view, replies } = await launch({
        execution: "worker",
        data: { url: ["a.json", "b.json"] },
        params: [{ name: "exclude", value: "" }],
        transform: [
            {
                type: "filter",
                expr: "exclude !== 'all' && datum.sample !== exclude",
            },
        ],
        facet: { field: "group" },
        spec: {
            name: "samples",
            mark: "point",
            encoding: {
                x: { field: "id", type: "nominal", axis: null },
                color: { field: "sample", type: "nominal" },
            },
        },
    });
    const samples = view.getDescendants().find((v) => v.name === "samples");
    const color = getRequiredScaleResolution(samples, "color");
    const labels = () => Array.from(color.getDataDomain());
    expect(labels()).toEqual(["b", "a", "z"]);
    expect(
        getRequiredScaleResolution(samples, "x").getDataDomain()
    ).toHaveLength(300);
    const reply = replies.find((r) => r.domains);
    expect(Array.from(reply.domains.values()).flat()).toMatchObject([
        { field: "sample", values: ["b", "a", "z"] },
    ]);

    view.paramRuntime.setValue("exclude", "b");
    // After filtering, B is now the first facet encountered in the first file.
    await vi.waitFor(() => expect(labels()).toEqual(["z", "a"]));
    expect(Array.from(samples.getDataReadout().getFacetIds())).toEqual([
        ["B"],
        ["A"],
    ]);

    view.paramRuntime.setValue("exclude", "all");
    await vi.waitFor(() => expect(labels()).toEqual([]));
});

test("a replacement can supersede a resident input while an ID grant is pending", async () => {
    /** @type {(() => void)[]} */
    const held = [];
    const worker = workerFixture((reply, deliver) => {
        if (reply.blockRequests?.[0] > 1) held.push(deliver);
        else queueMicrotask(deliver);
    });
    const { view } = await createHeadlessEngine(
        {
            execution: "worker",
            data: { sequence: { start: 0, stop: { expr: "n" } } },
            params: [{ name: "n", value: 1 }],
            mark: "point",
            encoding: { y: { field: "data", type: "index" } },
        },
        { contextOptions: { dataflowWorkerFactory: worker.factory } }
    );
    const readout = view.getDataReadout();
    const scale = getRequiredScaleResolution(view, "y");
    const observed = vi.fn(() => Array.from(scale.getDataDomain()));
    readout.observe(observed);

    view.paramRuntime.setValue("n", 20001);
    await vi.waitFor(() => expect(held).toHaveLength(1));
    view.paramRuntime.setValue("n", 2);
    await vi.waitFor(() =>
        expect(worker.sent.filter((m) => m.type === "accept")).toHaveLength(3)
    );
    // A replacement source invalidates the collector until a current reply arrives.
    expect(scale.getDataDomain()).toHaveLength(0);
    held.shift()();
    await vi.waitFor(() => expect(readout.getItemCount()).toBe(2));
    expect(observed.mock.results.map((r) => r.value)).toEqual([[0, 1]]);

    view.paramRuntime.setValue("n", 50001);
    await vi.waitFor(() => expect(held).toHaveLength(1));
    view.disposeSubtree();
    held.shift()();
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(worker.sent.filter((m) => m.grants)).toHaveLength(2);
});

test("generates and reduces a large reactive sequence in one worker", async () => {
    const { view, rows, sent } = await launch({
        execution: "worker",
        params: [{ name: "end", value: 500000 }],
        data: {
            sequence: { start: 0, stop: { expr: "end" }, step: 0.5, as: "x" },
        },
        transform: [{ type: "aggregate" }],
        mark: "point",
    });
    expect(rows()).toMatchObject([{ count: 1000000 }]);
    view.paramRuntime.setValue("end", 2);
    await vi.waitFor(() => expect(rows()).toMatchObject([{ count: 4 }]));
    expect(sent.some((m) => m.table)).toBe(false);
});

test.each(["sequence", "url"])(
    "waits for the replacement when the first %s load is superseded",
    async (kind) => {
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValueOnce(new Response("x\n1"))
                .mockResolvedValueOnce(new Response("x\n1\n2"))
        );
        /** @type {import("../../view/view.js").default} */
        let root;
        let replaced = false;
        const worker = workerFixture((reply, deliver) => {
            // Change the input while the first reply is still in transit.
            if ("resident" in reply && !replaced) {
                replaced = true;
                queueMicrotask(() => root.paramRuntime.setValue("n", 2));
            }
            setTimeout(deliver, 0);
        });
        const { view } = await createHeadlessEngine(
            {
                execution: "worker",
                params: [{ name: "n", value: 1 }],
                data:
                    kind === "sequence"
                        ? { sequence: { start: 0, stop: { expr: "n" } } }
                        : { url: { expr: "n + '.csv'" } },
                transform: [{ type: "aggregate" }],
                mark: "point",
            },
            {
                onViewHierarchyCreated: (view) => (root = view),
                contextOptions: { dataflowWorkerFactory: worker.factory },
            }
        );
        onTestFinished(() => view.disposeSubtree());
        expect(Array.from(view.getDataReadout().getData())).toMatchObject([
            { count: 2 },
        ]);
    }
);

test("keeps explicitly placed URL sources separate from each other and local siblings", async () => {
    const fetch = vi.fn(async () => new Response("x\n42"));
    vi.stubGlobal("fetch", fetch);
    const data = { url: "same.csv" };
    const { factory, sent, view } = await launch({
        layer: [
            { data, mark: "point" },
            { data, mark: "point" },
            { data, execution: "worker", mark: "point" },
            { data, execution: "worker", mark: "point" },
        ],
    });
    expect(factory).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sent.filter((m) => m.type === "load")).toHaveLength(2);
    for (const child of view.getDescendants().filter((v) => v.spec.data)) {
        expect(Array.from(child.getDataReadout().getData())).toMatchObject([
            { x: 42 },
        ]);
    }
});

test("switches worker readers when the reactive URL changes format", async () => {
    vi.stubGlobal(
        "fetch",
        async (/** @type {string} */ url) =>
            new Response(url.endsWith(".tsv") ? "x\ty\n7\t1" : "x,y\n42,1")
    );
    const { view, rows, sent } = await launch({
        execution: "worker",
        params: [{ name: "path", value: "test.tsv" }],
        data: { url: { expr: "path" } },
        transform: [{ type: "filter", expr: "datum.x > 0" }],
        mark: "point",
    });
    expect(rows()).toMatchObject([{ x: 7 }]);
    expect(sent.some((m) => m.type === "load")).toBe(true);
    view.paramRuntime.setValue("path", "test.csv");
    await vi.waitFor(() => expect(rows()).toMatchObject([{ x: 42 }]));
    expect(sent.some((m) => m.residentId !== undefined)).toBe(true);
});

/** @type {import("../../spec/transform.js").TransformParams[]} */
const projectedFold = [
    { type: "filter", expr: "datum.pos > 0" },
    { type: "filter", expr: "datum.Q > 0" },
    {
        type: "regexFold",
        columnRegex: ["^(.+)\\.AF$", "^(.+)\\.DP$"],
        asValue: ["af", "dp"],
    },
    { type: "filter", expr: "datum.sample !== 'skip'" },
    {
        type: "project",
        fields: ["sample", "af"],
        as: ["id", "value"],
    },
];

test.each(/** @type {const} */ (["main", "worker"]))(
    "converts DSV columns before attaching file fields and folding on %s",
    async (execution) => {
        vi.stubGlobal(
            "fetch",
            async (/** @type {string} */ url) =>
                new Response(
                    "pos|Q|A.AF|A.DP|patient\n" +
                        (url.endsWith("1.dsv")
                            ? "1|1|0.5|4|1\n2|0|0.7|2|1"
                            : "")
                )
        );
        const { rows } = await launch({
            execution,
            data: {
                url: {
                    template: "{patient}.dsv",
                    values: [1, 2],
                    field: "patient",
                },
                format: {
                    type: "dsv",
                    delimiter: "|",
                    parse: { patient: "number", Q: "number", "A.AF": "number" },
                },
            },
            transform: [
                { type: "filter", expr: "datum.Q > 0" },
                {
                    type: "regexFold",
                    columnRegex: ["^(.+)\\.AF$", "^(.+)\\.DP$"],
                    asValue: ["af", "dp"],
                },
                { type: "project", fields: ["patient", "sample", "af"] },
            ],
            mark: "point",
        });
        expect(rows()).toMatchObject([{ patient: 1, sample: "A", af: 0.5 }]);
    }
);

test.each(/** @type {const} */ (["main", "worker"]))(
    "projects each TSV header before folding on %s",
    async (execution) => {
        vi.stubGlobal(
            "fetch",
            async (/** @type {string} */ url) =>
                new Response(
                    url.endsWith("a.tsv")
                        ? "pos\tQ\tnote\tA.AF\tA.DP\tB.DP\n1\t1\tx\t0.5\t4\t8\n2\t0\ty\t1\t0\t0"
                        : "Q\tC.DP\tC.AF\tpos\textra\n1\t2\t0.3\t3\tz"
                )
        );
        // Worker source blocks stay resident, so inspect the actual decoded
        // columns in the in-process worker before they enter the graph.
        const read = vi.spyOn(getReader("tsv"), "readTable");
        onTestFinished(() => read.mockRestore());
        const { rows } = await launch({
            execution,
            data: { url: ["a.tsv", "b.tsv"] },
            transform: projectedFold,
            mark: "point",
        });
        // B has no requested measure but still introduces a sample.
        expect(rows()).toMatchObject([
            { id: "A", value: 0.5 },
            { id: "B", value: undefined },
            { id: "C", value: 0.3 },
        ]);
        expect(
            read.mock.results.map(({ value }) => Object.keys(value.columns))
        ).toEqual([
            ["pos", "Q", "A.AF", "A.DP", "B.DP"],
            ["Q", "C.DP", "C.AF", "pos"],
        ]);
    }
);

test.each(["parquet", "arrow"])(
    "rejects format.parse on inferred %s URLs before download",
    async (type) => {
        const fetch = vi.fn();
        vi.stubGlobal("fetch", fetch);
        vi.spyOn(console, "error").mockImplementation(() => {});
        const { view } = await launch({
            execution: "worker",
            data: {
                url: "data." + type,
                format: { parse: { value: "number" } },
            },
            mark: "point",
        });
        expect(
            view.context.dataFlow.loadingStatusRegistry.getSource(
                view.getDataSource()
            )
        ).toMatchObject({
            status: "error",
            message: expect.stringContaining("format.parse"),
        });
        expect(fetch).not.toHaveBeenCalled();
    }
);

test.each(/** @type {const} */ (["main", "worker"]))(
    "attaches patients to Parquet columns before projection on %s",
    async (execution) => {
        vi.stubGlobal(
            "fetch",
            async () => new Response(parquetFixture.slice())
        );
        const read = vi.spyOn(parquet, "readParquetColumns");
        onTestFinished(() => read.mockRestore());
        const { rows } = await launch({
            execution,
            data: {
                url: {
                    template: "{patient}.parquet",
                    values: ["A", "B"],
                    field: "patient",
                },
            },
            transform: [{ type: "project", fields: ["patient", "value"] }],
            mark: "point",
        });
        expect(rows()).toMatchObject([
            { patient: "A", value: 10 },
            { patient: "A", value: 20 },
            { patient: "B", value: 10 },
            { patient: "B", value: 20 },
        ]);
        expect(read).toHaveBeenCalledTimes(2);
    }
);

test("a project cannot hide a conflicting Parquet label", async () => {
    vi.stubGlobal("fetch", async () => new Response(parquetFixture.slice()));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { view } = await launch({
        execution: "worker",
        data: {
            url: {
                template: "{sample}.parquet",
                values: ["S1"],
                field: "sample",
            },
        },
        transform: [{ type: "project", fields: ["value"] }],
        mark: "point",
    });
    expect(
        view.context.dataFlow.loadingStatusRegistry.getSource(
            view.getDataSource()
        )
    ).toMatchObject({
        status: "error",
        message: expect.stringContaining('Descriptor field "sample" conflicts'),
    });
});

test("attaches the file label to every Arrow dictionary batch", async () => {
    vi.stubGlobal(
        "fetch",
        async () => new Response(makeReplacementDictionaryStream())
    );
    const { rows, view } = await launch({
        execution: "worker",
        data: {
            url: {
                template: "{patient}.arrow",
                values: ["A"],
                field: "patient",
            },
        },
        mark: "point",
    });
    const readout = view.getDataReadout();
    assert(readout instanceof ColumnarReadout);
    expect(readout.snapshot.facets[0].blocks).toHaveLength(2);
    expect(rows().map(({ label, patient }) => [label, patient])).toEqual([
        ["b", "A"],
        [null, "A"],
        ["a", "A"],
        ["a", "A"],
        ["c", "A"],
    ]);
});

test("projects Parquet and resolves relative range requests on the host", async () => {
    const fetch = vi.fn(async () => new Response(parquetFixture.slice()));
    vi.stubGlobal("fetch", fetch);
    const { rows, sent, replies } = await launch({
        execution: "worker",
        data: { url: "values.parquet" },
        transform: [{ type: "project", fields: ["value"] }],
        mark: "point",
    });
    expect(rows()).toMatchObject([{ value: 10 }, { value: 20 }]);
    expect(
        replies.filter((m) => m.activity?.phase === "processing")
    ).toHaveLength(1);
    expect(fetch).toHaveBeenCalledWith(
        "https://site.test/charts/values.parquet",
        expect.objectContaining({ headers: { Range: "bytes=0-0" } })
    );
    expect(sent.some((m) => m.table)).toBe(false);
});

test.each(/** @type {const} */ (["main", "worker"]))(
    "keeps the Parquet schema when folding a projected input on %s",
    async (execution) => {
        const fetch = vi.fn(
            /** @type {typeof globalThis.fetch} */ (
                async () => new Response(parquetFixture.slice())
            )
        );
        vi.stubGlobal("fetch", fetch);
        const read = vi.spyOn(parquet, "readParquetColumns");
        onTestFinished(() => read.mockRestore());
        const { rows } = await launch({
            execution,
            data: { url: "values.parquet" },
            transform: [
                {
                    type: "regexFold",
                    columnRegex: "^(value)$",
                    asKey: "key",
                    asValue: "v",
                },
                { type: "project", fields: ["key", "v"] },
            ],
            mark: "point",
        });
        expect(rows()).toMatchObject([
            { key: "value", v: 10 },
            { key: "value", v: 20 },
        ]);
        expect(fetch).toHaveBeenCalledOnce();
        expect(new Headers(fetch.mock.calls[0][1]?.headers).has("range")).toBe(
            false
        );
        const block = await read.mock.results[0].value;
        expect(Object.keys(block.columns)).toEqual(["value"]);
        expect(read.mock.calls[0][1].fieldNames).toEqual(["sample", "value"]);
    }
);

/** @param {import("../../view/view.js").default} view */
function sourceFields(view) {
    let id = 0;
    const { nodes, sourceIds } = createDataflowDebugSnapshot(
        view.context.dataFlow,
        {
            rootView: view,
            getDebugId: () => String(++id),
        }
    );
    return nodes.find((node) => node.id === sourceIds[0]).fields;
}

test.each(/** @type {const} */ (["main", "worker"]))(
    "empty Parquet metadata stays visible to the Inspector without validating retain on %s",
    async (execution) => {
        vi.stubGlobal(
            "fetch",
            async () => new Response(emptyParquetFixture.slice())
        );
        const { view, reportError } = await launch({
            execution,
            data: {
                url: {
                    template: "{patient}.parquet",
                    values: ["A"],
                    field: "patient",
                },
                format: { parse: null },
            },
            mark: "point",
            encoding: { retain: { field: "typo" } },
        });
        expect(reportError).not.toHaveBeenCalled();
        expect(view.getDataReadout().isPublicationReady()).toBe(true);
        expect(sourceFields(view)).toMatchObject({
            complete: true,
            available: ["pos", "patient"],
        });
    }
);

test("keeps the Parquet schema and original URL in worker source snapshots", async () => {
    vi.stubGlobal("fetch", async () => new Response(parquetFixture.slice()));
    const { view } = await launch({
        execution: "worker",
        data: { url: "values.parquet" },
        mark: "point",
    });
    expect(sourceFields(view)).toMatchObject({
        complete: true,
        files: [{ url: "values.parquet", declared: ["sample", "value"] }],
    });
});

test("reports invalid worker sequences without waiting for a table", async () => {
    const { reportError } = await launch({
        execution: "worker",
        data: { sequence: { start: 0, stop: 3, step: 0 } },
        mark: "point",
    });
    expect(reportError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            message: expect.stringMatching(/positive step/),
        })
    );
});

test("reports a worker download error only through its URL source", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());
    const { view, reportError } = await launch({
        execution: "worker",
        data: { url: "missing.csv" },
        mark: "point",
    });
    expect(
        view.context.dataFlow.loadingStatusRegistry.getSource(
            view.getDataSource()
        )
    ).toMatchObject({ status: "error", errorPhase: "request" });
    expect(logged).toHaveBeenCalledOnce();
    expect(reportError).not.toHaveBeenCalled();
});
