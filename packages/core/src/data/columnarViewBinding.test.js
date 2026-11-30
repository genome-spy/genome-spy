import { assert, expect, onTestFinished, test, vi } from "vitest";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import ColumnarReadout from "./columnarReadout.js";
import { createViewMutationApi } from "../view/viewMutationApi.js";
import { isDictionaryColumn } from "./columnar/dictionaryColumn.js";

test("shares a category domain across encoded aliases and plain fields while encoding a count key", async () => {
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
                name: "counts",
                transform: [{ type: "aggregate", groupby: ["group"] }],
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
            .find((child) => child.name === "counts")
            .getDataReadout()
            .getData(),
    ]).toMatchObject([
        { group: "control", count: 128 },
        { group: "case", count: 128 },
    ]);
});

test("applies live view hints on the next named publication and drops detached demand", async () => {
    const rows = Array.from({ length: 256 }, (_, position) => ({
        position,
        label: position % 2 ? "b" : "a",
    }));
    const { view, context } = await createHeadlessEngine({
        datasets: { points: rows },
        data: { name: "points" },
        vconcat: [
            {
                name: "observer",
                mark: "point",
                encoding: { x: { field: "position", type: "quantitative" } },
            },
        ],
    });
    onTestFinished(() => view.disposeSubtree());
    const observer = view
        .getDescendants()
        .find((child) => child.name === "observer")
        .getDataReadout();
    assert(observer instanceof ColumnarReadout);
    const source = context.dataFlow.findNamedDataSource("points").dataSource;
    const column = () => observer.snapshot.facets[0].blocks[0].columns.label;
    const first = column();
    expect(isDictionaryColumn(first)).toBe(false);

    const views = createViewMutationApi({ viewRoot: view });
    const labels = await views.insert("root", {
        name: "labels",
        mark: "point",
        encoding: { color: { field: "label", type: "nominal" } },
    });
    expect(column()).toBe(first);
    source.updateDynamicData(rows);
    expect(isDictionaryColumn(column())).toBe(true);

    await views.remove(labels);
    source.updateDynamicData(rows);
    expect(isDictionaryColumn(column())).toBe(false);
});

test.each([
    ["source", "datum.label === 'a'", true],
    ["RegexFold", "'a' === datum.label", true],
    ["source", "isValid(datum.label) && datum.label === 'a'", false],
    ["RegexFold", "isValid(datum.label) && datum.label === 'a'", false],
])(
    "publishes the %s category used by filter %s with dictionary encoding %s",
    async (producer, expr, encoded) => {
        const fold = producer === "RegexFold";
        const values = fold
            ? Array.from({ length: 128 }, (_, i) => ({ a_v: i, b_v: i }))
            : Array.from({ length: 256 }, (_, i) => ({
                  label: i % 2 ? "b" : "a",
              }));
        const { view } = await createHeadlessEngine({
            data: { values },
            transform: fold
                ? [
                      {
                          type: "regexFold",
                          columnRegex: "^(.+)_v$",
                          asKey: "label",
                          asValue: "value",
                      },
                  ]
                : [],
            vconcat: [
                {
                    name: "colors",
                    mark: "point",
                    encoding: { color: { field: "label", type: "nominal" } },
                },
                {
                    name: "filtered",
                    mark: "point",
                    transform: [{ type: "filter", expr }],
                },
                {
                    mark: "point",
                    transform: [{ type: "aggregate", groupby: ["label"] }],
                },
            ],
        });
        onTestFinished(() => view.disposeSubtree());
        const colors = view
            .getDescendants()
            .find((child) => child.name === "colors")
            .getDataReadout();
        const filtered = view
            .getDescendants()
            .find((child) => child.name === "filtered")
            .getDataReadout();
        assert(colors instanceof ColumnarReadout);
        expect(
            isDictionaryColumn(
                colors.snapshot.facets[0].blocks[0].columns.label
            )
        ).toBe(encoded);
        expect(filtered.getItemCount()).toBe(128);
    }
);

test("encodes a shared Formula result and restores ordinary storage on a numeric replay", async () => {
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
    const column = () => readout.snapshot.facets[0].blocks[0].columns.category;
    expect(isDictionaryColumn(column())).toBe(true);
    expect([...counts.getData()]).toMatchObject([
        { category: "a", count: 128 },
        { category: "b", count: 128 },
    ]);
    expect(points.getScaleResolution("color").getDomain()).toEqual(["a", "b"]);

    view.paramRuntime.setValue("labels", false);
    view.paramRuntime.flushNow();
    await view.paramRuntime.whenPropagated();
    expect(isDictionaryColumn(column())).toBe(false);
    expect([...counts.getData()]).toMatchObject([
        { category: 0, count: 128 },
        { category: 1, count: 128 },
    ]);
    expect(points.getScaleResolution("color").getDomain()).toEqual([0, 1]);
});

test("a late count hint takes effect on the next Formula execution", async () => {
    const { view } = await createHeadlessEngine({
        params: [{ name: "suffix", value: "1" }],
        data: {
            values: Array.from({ length: 256 }, (_, i) => ({ code: i % 2 })),
        },
        transform: [
            {
                type: "formula",
                as: "category",
                expr: "(datum.code ? 'b' : 'a') + suffix",
            },
        ],
        vconcat: [
            {
                name: "points",
                mark: "point",
                encoding: {
                    color: {
                        field: "category",
                        type: "nominal",
                        scale: { domain: ["a1", "b1", "a2", "b2"] },
                    },
                },
            },
        ],
    });
    onTestFinished(() => view.disposeSubtree());
    const points = view
        .getDescendants()
        .find((child) => child.name === "points");
    const readout = points.getDataReadout();
    assert(readout instanceof ColumnarReadout);
    const column = () => readout.snapshot.facets[0].blocks[0].columns.category;
    const first = column();
    expect(isDictionaryColumn(first)).toBe(false);
    await createViewMutationApi({ viewRoot: view }).insert("root", {
        mark: "point",
        transform: [{ type: "aggregate", groupby: ["category"] }],
        encoding: { x: { field: "count", type: "quantitative" } },
    });
    expect(column()).toBe(first);

    view.paramRuntime.setValue("suffix", "2");
    view.paramRuntime.flushNow();
    await view.paramRuntime.whenPropagated();
    expect(isDictionaryColumn(column())).toBe(true);
    expect(readout.snapshot.readRow(0)).toMatchObject({ category: "a2" });
});
