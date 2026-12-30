import { expect, test } from "vitest";
import { createHeadlessEngine } from "../view/testUtils.js";
import UnitView from "../view/unitView.js";
import createTooltipContext from "../tooltip/tooltipContext.js";
import AxisTickSource from "../data/sources/lazy/axisTickSource.js";

const scale = { domain: [1, "1"], labelRange: ["Number", "Text"] };

test("a shared scale labels different tooltip fields without replacing their data", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{ name: 1, state: "1" }] },
        resolve: { scale: { color: "shared" } },
        scales: { color: scale },
        vconcat: [
            {
                mark: "rect",
                encoding: { color: { field: "name", type: "nominal" } },
            },
            {
                mark: "rect",
                encoding: {
                    color: { field: "state", type: "nominal" },
                    tooltip: [
                        { field: "state", title: "State" },
                        {
                            expr: "scaleLabel('color', datum.state)",
                            title: "Label",
                        },
                        { expr: "datum.state", title: "Raw" },
                    ],
                },
            },
        ],
    });
    const [a, b] = view.getDescendants().filter((v) => v instanceof UnitView);
    const datum = { name: 1, state: "1" };
    expect(createTooltipContext(datum, a.mark).flattenDatumRows()).toEqual([
        { key: "name", value: "Number", formatted: true },
        { key: "state", value: "1" },
    ]);
    expect(
        createTooltipContext(datum, b.mark).tooltipRows.map((row) => row.value)
    ).toEqual(["Text", "Text", "1"]);
    expect(
        createTooltipContext({ state: 2 }, b.mark).tooltipRows.map(
            (row) => row.value
        )
    ).toEqual([2, 2, 2]);
    view.disposeSubtree();
});

test("band tick labels follow values in a subset and refresh after relabeling", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{ x: 1 }] },
        scales: { x: scale },
        mark: "point",
        encoding: { x: { field: "x", type: "nominal", axis: null } },
    });
    const ticks = new AxisTickSource(
        { type: "axisTicks", channel: "x", axis: { values: ["1"] } },
        view
    );
    await ticks.load();
    expect(ticks.tickLabels).toEqual(["Text"]);
    const x = view.getScaleResolution("x");
    await x.zoomToViewport([1, 2]);
    expect(ticks.tickLabels).toEqual(["Text"]);
    x.attachViewLevelScaleProps(view, {
        ...scale,
        labelRange: ["N", "T"],
    });
    expect(ticks.tickLabels).toEqual(["T"]);
    ticks.dispose();
    view.disposeSubtree();
});

test.each([
    { domain: [1] },
    { domain: [1, 1] },
    { domain: { expr: "[1,2]" } },
    {},
])("rejects ambiguous label pairs %j", async (props) => {
    await expect(
        createHeadlessEngine({
            mark: "point",
            encoding: {
                color: {
                    field: "x",
                    type: "nominal",
                    scale: { ...props, labelRange: ["A", "B"] },
                },
            },
        })
    ).rejects.toThrow(/labelRange/);
});

test("shared labels require the same domain order on each scale", async () => {
    await expect(
        createHeadlessEngine({
            layer: [scale, { ...scale, domain: ["1", 1] }].map((color) => ({
                mark: "point",
                encoding: {
                    color: { field: "x", type: "nominal", scale: color },
                },
            })),
        })
    ).rejects.toThrow(/matching domains/);
});

test("conflicting guide labels keep separate keys and the raw tooltip value", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{ x: 1 }] },
        mark: "point",
        encoding: {
            color: { field: "x", type: "nominal", scale, legend: {} },
            shape: {
                field: "x",
                type: "nominal",
                scale: { ...scale, labelRange: ["A", "B"] },
                legend: {},
            },
        },
    });
    if (!(view instanceof UnitView)) throw new Error("Expected unit view");
    expect(view.getLegendResolution("shape").getLegendDefs()).toHaveLength(1);
    expect(
        createTooltipContext({ x: 1 }, view.mark).flattenDatumRows()
    ).toEqual([{ key: "x", value: 1 }]);
    view.disposeSubtree();
});

test("BED expression colors share one fixed key and respect public tooltip fields", async () => {
    const { view } = await createHeadlessEngine({
        config: { scale: { nominal: { reverse: true } } },
        mark: "rect",
        data: { values: [{ reserved: 16711680 }] },
        encoding: {
            color: {
                expr: "bedColor(datum.reserved)",
                type: "nominal",
                title: "State",
                scale: {
                    type: "identity",
                    domain: ["#ff0000", "#ffa700"],
                    labelRange: ["Promoter", "Enhancer"],
                },
                legend: { title: null },
            },
        },
    });
    if (!(view instanceof UnitView)) throw new Error("Expected unit view");
    const resolution = view.getScaleResolution("color");
    expect(resolution.getDomain()).toEqual(["#ff0000", "#ffa700"]);
    expect(view.mark.encoders.fill({ reserved: "0,0,255" })).toBeUndefined();
    for (const reserved of [16711680, "255,0,0"]) {
        const row = { reserved };
        expect(view.mark.encoders.fill(row)).toBe("#ff0000");
        expect(
            createTooltipContext(row, view.mark).flattenDatumRows()
        ).toContainEqual({ key: "State", value: "Promoter", formatted: true });
        expect(
            createTooltipContext(
                row,
                view.mark,
                undefined,
                undefined,
                {}
            ).flattenDatumRows()
        ).toEqual([]);
    }
    expect(
        createTooltipContext({ reserved: null }, view.mark).flattenDatumRows()
    ).toEqual([{ key: "reserved", value: null }]);
    view.disposeSubtree();
});

test("inactive color expressions do not add a default tooltip label", async () => {
    const { view } = await createHeadlessEngine({
        params: [{ name: "picked", select: { type: "point" } }],
        data: { values: [{ reserved: 16711680 }] },
        mark: "point",
        encoding: {
            color: {
                condition: {
                    param: "picked",
                    empty: false,
                    expr: "bedColor(datum.reserved)",
                    type: "nominal",
                    scale: {
                        type: "identity",
                        domain: ["#ff0000"],
                        labelRange: ["Promoter"],
                    },
                },
                value: "gray",
            },
        },
    });
    if (!(view instanceof UnitView)) throw new Error("Expected unit view");
    const datum = Array.from(view.getDataReadout().getData())[0];
    expect(view.mark.encoders.fill(datum)).toBe("gray");
    expect(createTooltipContext(datum, view.mark).flattenDatumRows()).toEqual([
        { key: "reserved", value: 16711680 },
    ]);
    view.disposeSubtree();
});
