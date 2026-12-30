import { expect, test } from "vitest";
import { createHeadlessEngine } from "../view/testUtils.js";
import UnitView from "../view/unitView.js";
import AxisTickSource from "../data/sources/lazy/axisTickSource.js";

const scale = { domain: [1, "1"], labelRange: ["Number", "Text"] };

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

test("conflicting color and shape labels keep separate keys", async () => {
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
    view.disposeSubtree();
});

test("an ordinal scale cannot label quantitative legend entries", async () => {
    await expect(
        createHeadlessEngine({
            data: { values: [{ x: 1 }] },
            mark: "point",
            encoding: {
                size: {
                    field: "x",
                    type: "quantitative",
                    scale: {
                        type: "ordinal",
                        domain: [1, 2],
                        labelRange: ["Small", "Large"],
                        range: [10, 20],
                    },
                    legend: {},
                },
            },
        })
    ).rejects.toThrow(/labelRange.*nominal or ordinal/);
});
