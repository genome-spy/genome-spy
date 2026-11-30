import { assert, expect, onTestFinished, test, vi } from "vitest";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import ColumnarReadout from "./columnarReadout.js";
import { createViewMutationApi } from "../view/viewMutationApi.js";
import { isDictionaryColumn } from "./columnar/dictionaryColumn.js";

test("encodes source fields reached through a scale alias and a grouped count", async () => {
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
    expect(points.getScaleResolution("color").getDomain()).toEqual(["b", "a"]);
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

test("keeps a sibling filter's indexed input ordinary when a scale nominates it", async () => {
    const rows = Array.from({ length: 256 }, (_, i) => ({
        label: i % 2 ? "b" : "a",
    }));
    const { view } = await createHeadlessEngine({
        data: { values: rows },
        vconcat: [
            {
                name: "colors",
                mark: "point",
                encoding: { color: { field: "label", type: "nominal" } },
            },
            {
                name: "filtered",
                mark: "point",
                transform: [{ type: "filter", expr: "datum.label === 'a'" }],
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
        isDictionaryColumn(colors.snapshot.facets[0].blocks[0].columns.label)
    ).toBe(false);
    expect(filtered.getItemCount()).toBe(128);
});
