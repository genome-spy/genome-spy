import { assert, expect, onTestFinished, test, vi } from "vitest";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../genomeSpy/headlessBootstrap.js";
import ColumnarReadout from "./columnarReadout.js";
import { createViewMutationApi } from "../view/viewMutationApi.js";
import { isDictionaryColumn } from "./columnar/dictionaryColumn.js";
import { intervalSelection } from "../selection/index.js";
import { createCategorySelection } from "../selection/categorySelection.js";
import UnitView from "../view/unitView.js";

test("shared layers install one new snapshot before observers run", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{ x: 1 }, { x: 2 }] },
        params: [{ name: "cutoff", value: 1 }],
        transform: [{ type: "filter", expr: "datum.x >= cutoff" }],
        // Disable picking so both layers observe the filter directly.
        layer: [
            { mark: { type: "point", tooltip: null } },
            { mark: { type: "point", tooltip: null } },
        ],
    });
    onTestFinished(() => view.disposeSubtree());
    const [left, right] = view
        .getDescendants()
        .filter((child) => child instanceof UnitView)
        .map((child) => child.getDataReadout());
    assert(left instanceof ColumnarReadout && right instanceof ColumnarReadout);
    expect(left).not.toBe(right);
    const before = left.snapshot;
    const observe = vi.fn(() => right.snapshot);
    left.observe(observe);

    view.paramRuntime.setValue("cutoff", 2);
    await view.paramRuntime.whenPropagated();

    expect(observe).toHaveBeenCalledOnce();
    expect(observe.mock.results[0].value).toBe(left.snapshot);
    expect(left.dataRevision).toBeGreaterThan(before.revision);
    expect(left.snapshot.readRow(0)).toEqual({ x: 2 });
    expect(before.readRow(0)).toEqual({ x: 1 });
});

test("retain inherits, replaces and cancels per unit without narrowing or grouping sparse rows", async () => {
    const rows = [{ x: 1 }, { x: 2, _id: "a", extra: 3 }];
    const { view } = await createHeadlessEngine({
        data: { values: rows },
        encoding: { retain: { field: "_id" } },
        layer: [
            { name: "inherited", mark: "point" },
            {
                name: "replaced",
                mark: "point",
                encoding: { retain: [{ field: "x" }, { field: "extra" }] },
            },
            { name: "all", mark: "point", encoding: { retain: "*" } },
            { name: "cancelled", mark: "point", encoding: { retain: null } },
        ],
    });
    onTestFinished(() => view.disposeSubtree());
    const units = view
        .getDescendants()
        .filter((child) => child instanceof UnitView);
    expect(units.map((unit) => unit.getEncoding().retain)).toEqual([
        { field: "_id" },
        [{ field: "x" }, { field: "extra" }],
        "*",
        undefined,
    ]);
    for (const unit of units) {
        expect(unit.mark.encoders).not.toHaveProperty("retain");
        expect(unit.resolutions.scale).not.toHaveProperty("retain");
        expect(unit.resolutions.legend).not.toHaveProperty("retain");
        expect(unit.getFacetFields()).toEqual([]);
        const data = Array.from(unit.getDataReadout().getData());
        expect(data).toMatchObject(rows);
        expect(data[0]).not.toHaveProperty("_id");
    }
});

test("retain checks the output of the child's transforms at the inherited declaration", async () => {
    const missing = { field: "x" };
    const context = createHeadlessViewContext();
    context.getSpecOrigin = (fragment) =>
        fragment === missing ? "parent" : undefined;
    await expect(
        createHeadlessEngine(
            {
                data: { values: [{ x: 1 }] },
                encoding: { retain: [{ field: "alias" }, missing] },
                layer: [
                    {
                        name: "renamed",
                        transform: [
                            { type: "project", fields: ["x"], as: ["alias"] },
                        ],
                        mark: "point",
                    },
                ],
            },
            { context }
        )
    ).rejects.toMatchObject({
        message: expect.stringMatching(
            /renamed.*encoding channel "retain".*Invalid field "x"/
        ),
        specLocation: { origin: "parent", path: ["field"] },
    });
});

test("retain checks closed schemas even when filtering removes every row", async () => {
    /** @param {import("../spec/transform.js").TransformParams} transform @param {string} output */
    const check = (transform, output) =>
        expect(
            createHeadlessEngine({
                data: { values: [{ group: "a", start: 0, end: 3, score: 1 }] },
                transform: [{ type: "filter", expr: "false" }, transform],
                mark: "point",
                encoding: { retain: [{ field: output }, { field: "score" }] },
            })
        ).rejects.toThrow(/encoding channel "retain".*Invalid field "score"/);

    const interval = { start: "start", end: "end", asStart: "lo" };
    await check({ type: "aggregate", groupby: ["group"] }, "count");
    await check({ type: "coverage", ...interval, as: "depth" }, "depth");
    await check(
        { type: "categoricalCoverage", ...interval, category: "score" },
        "lo"
    );
    await check(
        { type: "setIntersection", element: "start", set: "score" },
        "profileKey"
    );
});

test("retain traces inherited and derived fields through an empty published dataset", async () => {
    const retain = ["x", "label", "id", "typo"].map((field) => ({ field }));
    await expect(
        createHeadlessEngine({
            data: { values: [{ x: 1 }] },
            transform: [
                { type: "filter", expr: "false" },
                { type: "project", fields: ["x"] },
                { type: "formula", expr: "'chr' + datum.x", as: "label" },
                {
                    type: "regexExtract",
                    field: "label",
                    regex: "chr(.*)",
                    as: "id",
                },
                { type: "publish", dataset: "summary" },
            ],
            layer: [
                {
                    data: { name: "summary" },
                    mark: "point",
                    encoding: { retain },
                },
            ],
        })
    ).rejects.toThrow(/encoding channel "retain".*Invalid field "typo"/);
});

test("retain traces text and layout fields on an empty table", async () => {
    const retain = ["x", "short", "width", "lane", "y0", "y1", "typo"];
    await expect(
        createHeadlessEngine({
            data: { values: "x\tlabel\n", format: { type: "tsv" } },
            transform: [
                {
                    type: "truncateText",
                    field: "label",
                    as: "short",
                    fontSize: 10,
                },
                {
                    type: "measureText",
                    field: "short",
                    as: "width",
                    fontSize: 10,
                },
                { type: "pileup", start: "x", end: "width" },
                { type: "stack", groupby: ["lane"] },
            ],
            mark: "point",
            encoding: { retain: retain.map((field) => ({ field })) },
        })
    ).rejects.toThrow(/encoding channel "retain".*Invalid field "typo"/);
});

test("retained paths honor literal dots and nested access errors", async () => {
    await expect(
        createHeadlessEngine({
            data: { values: [{ "a.b": 1, details: null }] },
            mark: "point",
            encoding: {
                retain: [{ field: "a\\.b" }, { field: "details.name" }],
            },
        })
    ).rejects.toThrow(
        /encoding channel "retain".*Cannot read field "details.name"/
    );
});

test("retain requires an own leaf on at least one row", async () => {
    /** @param {string} field */
    const load = (field) =>
        createHeadlessEngine({
            data: {
                values: [{ details: {} }, { details: { name: undefined } }],
            },
            mark: "point",
            encoding: { retain: { field } },
        });
    await load("details.name");
    await expect(load("details.nam")).rejects.toThrow(
        /encoding channel "retain".*Invalid field "details.nam".*name/
    );
});

test("shares a category domain across encoded aliases and plain fields while encoding an aggregate key", async () => {
    const rows = Array.from({ length: 256 }, (_, i) =>
        [i, i % 2 ? "b" : "a", i % 2 ? "case" : "control", "unused"].join("\t")
    );
    vi.stubGlobal(
        "fetch",
        vi.fn(
            async () =>
                new Response(
                    ["position\tlabel\tgroup\tnote", ...rows].join("\n")
                )
        )
    );
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });

    const { view } = await createHeadlessEngine({
        resolve: { scale: { color: "shared" } },
        data: {
            url: "https://example.org/data.tsv",
            format: { type: "tsv", parse: { position: "number" } },
        },
        vconcat: [
            {
                name: "points",
                transform: [
                    {
                        type: "project",
                        fields: ["position", "label", "group", "note"],
                        as: ["position", "category", "group", "note"],
                    },
                    { type: "filter", expr: "datum.position > 0" },
                ],
                mark: "point",
                encoding: { color: { field: "category", type: "nominal" } },
            },
            {
                name: "summary",
                transform: [
                    {
                        type: "aggregate",
                        groupby: ["group"],
                        fields: ["position", "position"],
                        ops: ["count", "mean"],
                        as: ["count", "mean"],
                    },
                ],
                mark: "point",
                encoding: { x: { field: "count", type: "quantitative" } },
            },
            {
                name: "reference",
                data: {
                    values: [{ category: "a" }, { category: "reference" }],
                },
                mark: "point",
                encoding: { color: { field: "category", type: "nominal" } },
            },
        ],
    });
    onTestFinished(() => view.disposeSubtree());

    const points = view
        .getDescendants()
        .find((child) => child.name === "points");
    const readout = points.getDataReadout();
    assert(readout instanceof ColumnarReadout);
    const { columns } = readout.snapshot.facets[0].blocks[0];
    expect(isDictionaryColumn(columns.category)).toBe(true);
    expect(isDictionaryColumn(columns.group)).toBe(true);
    expect(isDictionaryColumn(columns.note)).toBe(false);
    const reference = view
        .getDescendants()
        .find((child) => child.name === "reference");
    const referenceReadout = reference.getDataReadout();
    assert(referenceReadout instanceof ColumnarReadout);
    expect(
        referenceReadout.snapshot.facets[0].blocks[0].columns.category
    ).toEqual(["a", "reference"]);
    const colors = points.getScaleResolution("color");
    expect(reference.getScaleResolution("color")).toBe(colors);
    expect(colors.getDomain()).toEqual(["b", "a", "reference"]);
    expect(readout.snapshot.readRow(0)).toMatchObject({
        category: "b",
        group: "case",
        note: "unused",
    });
    expect([
        ...view
            .getDescendants()
            .find((child) => child.name === "summary")
            .getDataReadout()
            .getData(),
    ]).toMatchObject([
        { group: "control", count: 128, mean: 127 },
        { group: "case", count: 128, mean: 128 },
    ]);
});

test("groups, filters and sorts hundreds of samples using shared 16-bit codes", async () => {
    // Sample grouping is the only hint. Interleave samples in reverse position order.
    const samples = 768;
    const values = Array.from({ length: samples * 16 }, (_, i) => ({
        sample: "s" + (i % samples),
        pos: 15 - Math.floor(i / samples),
    }));
    const { view } = await createHeadlessEngine({
        data: { values },
        transform: [
            { type: "formula", expr: "upper(datum.sample)", as: "label" },
            { type: "filter", expr: "datum.sample !== 's256'" },
        ],
        mark: "point",
        encoding: {
            sample: { field: "sample" },
            x: { field: "pos", type: "quantitative", scale: { zoom: true } },
        },
    });
    onTestFinished(() => view.disposeSubtree());
    const readout = view.getDataReadout();
    assert(readout instanceof ColumnarReadout);
    const { facets } = readout.snapshot;
    const { sample, label } = facets[0].blocks[0].columns;
    assert(isDictionaryColumn(sample) && isDictionaryColumn(label));
    expect(sample.codes).toBeInstanceOf(Uint16Array);
    expect(label.codes).toBe(sample.codes);
    expect(facets).toHaveLength(samples - 1);
    expect(facets[256].key).toEqual(["s257"]);
    expect(readout.snapshot.readRow(256 * 16)).toMatchObject({
        sample: "s257",
        label: "S257",
        pos: 0,
    });
});

test("routes nominations through aliases and inherited window fields on the next publication", async () => {
    const rows = Array.from({ length: 256 }, (_, position) => ({
        position,
        label: position % 2 ? "b" : "a",
        rank: "old",
        total: "old",
        note: "unused",
    }));
    const { view, context } = await createHeadlessEngine({
        datasets: { points: rows },
        data: { name: "points" },
        vconcat: [
            {
                name: "observer",
                // A numeric condition must not prevent reuse of label codes.
                params: [{ name: "target", value: "a" }],
                transform: [
                    {
                        type: "filter",
                        expr: "isValid(datum.label) && datum.label == target && datum.position < 200",
                    },
                ],
                mark: "point",
                encoding: { retain: "*" },
            },
        ],
    });
    onTestFinished(() => view.disposeSubtree());
    const reader = view
        .getDescendants()
        .find((child) => child.name === "observer");
    const observer = reader.getDataReadout();
    assert(observer instanceof ColumnarReadout);
    const source = context.dataFlow.findNamedDataSource("points").dataSource;
    const column = () => observer.snapshot.facets[0].blocks[0].columns.label;
    expect(observer.getItemCount()).toBe(100);
    const first = column();
    expect(isDictionaryColumn(first)).toBe(false);

    const views = createViewMutationApi({ viewRoot: view });
    const labels = await views.insert("root", {
        name: "windowedLabels",
        transform: [
            {
                type: "project",
                fields: ["label", "rank", "total", "note"],
                as: ["category", "rank", "total", "note"],
            },
            { type: "window", ops: ["row_number"], as: ["rank"] },
            {
                type: "joinaggregate",
                ops: ["count"],
                groupby: ["category"],
                as: ["total"],
            },
        ],
        mark: "point",
        encoding: {
            color: { field: "category", type: "nominal" },
            x: { field: "rank", type: "ordinal" },
            y: { field: "total", type: "ordinal" },
        },
    });
    expect(column()).toBe(first);
    source.updateDynamicData(rows);
    expect(observer.getItemCount()).toBe(100);
    const encoded = column();
    expect(isDictionaryColumn(encoded)).toBe(true);
    reader.paramRuntime.setValue("target", "b");
    expect(observer.snapshot.readRow(0)).toMatchObject({
        label: "b",
        position: 1,
    });
    expect(column()).toBe(encoded);
    // Inspect the input through a sibling. The window outputs hide these columns.
    const { rank, total, note } = observer.snapshot.facets[0].blocks[0].columns;
    expect([rank, total, note].some(isDictionaryColumn)).toBe(false);
    const unit = view
        .getDescendants()
        .find((child) => child.name === "windowedLabels");
    expect(unit.getScaleResolution("color").getDomain()).toEqual(["a", "b"]);
    expect(
        Iterator.from(unit.getDataReadout().getData()).take(2).toArray()
    ).toMatchObject([
        { category: "a", rank: 1, total: 128 },
        { category: "b", rank: 2, total: 128 },
    ]);

    const filter = await views.insert("root", {
        mark: "point",
        params: [{ name: "target", value: "b" }],
        transform: [
            {
                type: "filter",
                expr: "isValid(datum.label) && lower(datum.label) === target",
            },
        ],
    });
    expect(column()).toBe(encoded);
    source.updateDynamicData(rows);
    expect(isDictionaryColumn(column())).toBe(false);
    await views.remove(filter);
    source.updateDynamicData(rows);
    expect(isDictionaryColumn(column())).toBe(true);
    await views.remove(labels);
    source.updateDynamicData(rows);
    expect(isDictionaryColumn(column())).toBe(false);
});

test("updates the category domain and counts for a shared Formula result", async () => {
    const { view } = await createHeadlessEngine({
        params: [{ name: "labels", value: true }],
        data: {
            values: Array.from({ length: 256 }, (_, i) => ({ code: i % 2 })),
        },
        transform: [
            {
                type: "formula",
                as: "category",
                expr: "labels ? (datum.code ? 'b' : 'a') : datum.code",
            },
        ],
        vconcat: [
            {
                name: "points",
                mark: "point",
                encoding: { color: { field: "category", type: "nominal" } },
            },
            {
                name: "counts",
                mark: "point",
                transform: [{ type: "aggregate", groupby: ["category"] }],
                encoding: { x: { field: "count", type: "quantitative" } },
            },
        ],
    });
    onTestFinished(() => view.disposeSubtree());
    const points = view
        .getDescendants()
        .find((child) => child.name === "points");
    const counts = view
        .getDescendants()
        .find((child) => child.name === "counts")
        .getDataReadout();
    const readout = points.getDataReadout();
    assert(readout instanceof ColumnarReadout);
    expect(
        isDictionaryColumn(
            readout.snapshot.facets[0].blocks[0].columns.category
        )
    ).toBe(false);
    expect([...counts.getData()]).toMatchObject([
        { category: "a", count: 128 },
        { category: "b", count: 128 },
    ]);
    expect(points.getScaleResolution("color").getDomain()).toEqual(["a", "b"]);

    view.paramRuntime.setValue("labels", false);
    view.paramRuntime.flushNow();
    await view.paramRuntime.whenPropagated();
    expect([...counts.getData()]).toMatchObject([
        { category: 0, count: 128 },
        { category: 1, count: 128 },
    ]);
    expect(points.getScaleResolution("color").getDomain()).toEqual([0, 1]);
});

test("passes through empty chained selections and preserves partial brush filtering", async () => {
    /** @type {import("../spec/transform.js").SelectionFilterParams} */
    const brushFilter = {
        type: "filter",
        param: "brush",
        fields: { x: "x", y: "y" },
    };
    const { view } = await createHeadlessEngine({
        data: {
            values: Array.from({ length: 128 }, (_, i) => ({
                x: i + 1,
                y: i + 1,
                organ: i % 2 ? "B" : "A",
            })),
        },
        params: [
            { name: "brush" },
            {
                name: "organ",
                select: { type: "point", encodings: ["color"] },
                bind: "legend",
            },
        ],
        resolve: { scale: { color: "shared" } },
        vconcat: [
            {
                name: "source",
                params: [
                    {
                        name: "brush",
                        push: "outer",
                        select: { type: "interval", encodings: ["x", "y"] },
                    },
                ],
                mark: { type: "point", tooltip: null },
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                    color: { field: "organ", type: "nominal" },
                },
            },
            {
                name: "filtered",
                mark: { type: "point", tooltip: null },
                transform: [
                    brushFilter,
                    {
                        type: "filter",
                        param: "organ",
                        fields: { color: "organ" },
                    },
                ],
            },
            {
                name: "requiresBrush",
                mark: { type: "point", tooltip: null },
                transform: [{ ...brushFilter, empty: false }],
            },
        ],
    });
    onTestFinished(() => view.disposeSubtree());

    /** @param {string} name */
    const readout = (name) => {
        const readout = view
            .getDescendants()
            .find((child) => child.name === name)
            .getDataReadout();
        assert(readout instanceof ColumnarReadout);
        return readout;
    };
    const filtered = readout("filtered");
    const input = readout("source").snapshot.facets;
    expect(isDictionaryColumn(input[0].blocks[0].columns.organ)).toBe(true);
    expect(filtered.snapshot.facets).toBe(input);
    expect(readout("requiresBrush").getItemCount()).toBe(0);

    /** @param {[number, number] | null} x */
    const changeBrush = (x) => {
        view.paramRuntime.setValue("brush", intervalSelection({ x, y: null }));
        view.paramRuntime.flushNow();
        return view.paramRuntime.whenPropagated();
    };

    // Legacy selection filters keep testing the active axis of a partial brush.
    await changeBrush([1, 1.5]);
    expect([...filtered.getData()]).toMatchObject([{ organ: "A" }]);
    expect(readout("requiresBrush").getItemCount()).toBe(0);

    await changeBrush([1, 1]);
    expect(filtered.getItemCount()).toBe(0);

    view.paramRuntime.setValue(
        "organ",
        createCategorySelection("color", ["B"])
    );
    await changeBrush(null);
    expect([...filtered.getData()].map((row) => row.x)).toEqual(
        Array.from({ length: 64 }, (_, i) => 2 * (i + 1))
    );
});

test("a failed first worker dispatch leaves a synchronous sibling live", async () => {
    const onError = vi.fn();
    const context = createHeadlessViewContext({
        dataflowWorkerFactory() {
            throw new Error("transport unavailable");
        },
        reportError: onError,
    });
    const { view } = await createHeadlessEngine(
        {
            data: { values: [{ x: 1 }, { x: 2 }] },
            params: [{ name: "limit", value: 1 }],
            vconcat: [
                {
                    name: "counts",
                    execution: "worker",
                    transform: [
                        { type: "filter", expr: "datum.x <= limit" },
                        { type: "aggregate" },
                    ],
                    mark: "text",
                    encoding: { text: { field: "count" } },
                },
                {
                    name: "local",
                    transform: [{ type: "filter", expr: "datum.x <= limit" }],
                    mark: "point",
                    encoding: { x: { field: "x", type: "quantitative" } },
                },
            ],
        },
        { context }
    );
    onTestFinished(() => view.disposeSubtree());
    expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ message: "transport unavailable" })
    );
    const local = view.getDescendants().find((v) => v.name === "local");
    expect(local.getDataReadout().getItemCount()).toBe(1);
    view.paramRuntime.setValue("limit", 2);
    view.paramRuntime.flushNow();
    expect(local.getDataReadout().getItemCount()).toBe(2);
    expect(onError).toHaveBeenCalledTimes(1);
});
