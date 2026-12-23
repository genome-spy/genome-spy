import * as seriesApi from "@genome-spy/webgpu-renderer/series";
import { prepareWebGpuSeries, MissingCategoryError } from "./webGpuSeries.js";
import * as blocksApi from "../../data/columnar/block.js";
import { dictionaryColumn } from "../../data/columnar/dictionaryColumn.js";
import { packRows } from "../../data/columnar/fromRows.js";
import ColumnarReadout from "../../data/columnarReadout.js";
import { snapshot } from "../../data/columnar/collector.js";
import { ColumnarMarkData, getPackedMarkData } from "./webGpuMarkData.js";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { rgba8Unorm } from "@genome-spy/webgpu-renderer";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import scaleNull from "../../utils/scaleNull.js";
import Rectangle from "../../view/layout/rectangle.js";
import UnitView from "../../view/unitView.js";
import { createViewMutationApi } from "../../view/viewMutationApi.js";
import { bandScaleDefinition } from "@genome-spy/webgpu-renderer/scales/band";
import { indexScaleDefinition } from "@genome-spy/webgpu-renderer/scales/index";
import { linearScaleDefinition } from "@genome-spy/webgpu-renderer/scales/linear";
import { thresholdScaleDefinition } from "@genome-spy/webgpu-renderer/scales/threshold";
import {
    createWebGpuMarkConfig as translateMark,
    getWebGpuMarkConfigRevision,
    getWebGpuMarkResourceRevision,
} from "./webGpuMarkAdapter.js";

/** @param {import("../../marks/mark.js").default} mark @param {Rectangle} coords @param {ColumnarMarkData} [data] @param {Parameters<typeof translateMark>[3]} [placement] */
function createWebGpuMarkConfig(
    mark,
    coords,
    data = getPackedMarkData(mark).data,
    placement
) {
    return translateMark(mark, coords, data, placement);
}

/** @param {string} param @param {boolean} empty @param {"single" | "multi" | "interval"} [type] @param {Omit<import("../../selection/selectionPredicateTree.js").SelectionProjection, "field">[]} [projections] */
function mockSelection(param, empty, type = "single", projections) {
    return type === "interval"
        ? {
              param,
              type,
              empty,
              projections: (
                  projections ?? [{ component: "x", input: "x" }]
              ).map((projection) => ({
                  field: projection.input,
                  ...projection,
              })),
          }
        : { param, type, empty };
}

/** @param {string[]} names @param {boolean} empty */
function mockFlatUnion(names, empty) {
    const activities = names.map((param) => ({
        selectionActive: {
            param,
            type: /** @type {const} */ ("single"),
            components: /** @type {string[]} */ ([]),
        },
    }));
    const members = names.map((param, index) => ({
        all: [mockSelection(param, true), activities[index]],
    }));
    return {
        any: empty ? [...members, { not: { any: activities } }] : members,
    };
}

/** @param {string} selection @param {"single" | "multi"} type */
function expectedSamplingMatch(selection, type) {
    return { selection, type, empty: false };
}

describe("WebGPU mark adapter", () => {
    test("reuses subscribed property expressions for live scalar and vector resources", async () => {
        const { view, context } = await createHeadlessEngine({
            config: { mark: { color: "black" } },
            data: { values: [{ offset: 5 }] },
            params: [
                { name: "style", value: 2 },
                { name: "fade", value: 3 },
            ],
            encoding: {
                x: { value: 0 },
                x2: { value: 1 },
                y: { value: 0 },
                y2: { value: 1 },
            },
            layer: [
                { mark: { type: "rect", cornerRadius: { expr: "style" } } },
                { mark: { type: "arrow", headWidth: { expr: "style" } } },
                {
                    mark: {
                        type: "text",
                        paddingX: { expr: "style" },
                        viewportEdgeFadeWidthTop: { expr: "fade" },
                        dx: 4,
                        dy: 5,
                    },
                    encoding: {
                        text: { field: "offset", format: ".1f" },
                        size: {
                            field: "offset",
                            type: "quantitative",
                            scale: null,
                        },
                    },
                },
                {
                    mark: {
                        type: "point",
                        inwardStroke: { expr: "style > 3" },
                    },
                    encoding: {
                        dx: {
                            field: "offset",
                            type: "quantitative",
                            scale: null,
                        },
                        dy: { value: { expr: "style" } },
                    },
                },
                {
                    mark: {
                        type: "rule",
                        strokeAlign: {
                            expr: "style > 3 ? 'inside' : 'outside'",
                        },
                        strokeCap: { expr: "style > 3 ? 'round' : 'butt'" },
                    },
                },
            ],
        });
        onTestFinished(() => view.disposeSubtree());
        // Property translation needs a prepared font handle, not GPU resources.
        Object.assign(context.textMetrics, {
            getPreparedFont: () => ({ getGlyph() {} }),
        });
        const units = Array.from(
            view.getDescendants().filter((child) => child instanceof UnitView)
        );
        const materialize = vi.spyOn(blocksApi, "materializeRow");
        onTestFinished(() => materialize.mockRestore());
        const [rect, arrow, text, point, rule] = units.map(
            (unit) =>
                /** @type {any} */ (
                    createWebGpuMarkConfig(
                        unit.mark,
                        Rectangle.ZERO,
                        getPackedMarkData(unit.mark).data
                    )
                )
        );
        expect(materialize).not.toHaveBeenCalled();
        expect(text.config.channels.text.data).toEqual(["5.0"]);
        expect(text.config.channels.size.data).toEqual(new Float32Array([5]));
        const compilers = units.map((unit) =>
            vi.spyOn(unit.paramRuntime, "createExpression")
        );

        for (const [style, fade] of [
            [2, 3],
            [7, 11],
        ]) {
            view.paramRuntime.runInTransaction(() => {
                view.paramRuntime.setValue("style", style);
                view.paramRuntime.setValue("fade", fade);
            });
            await view.paramRuntime.whenPropagated();
            for (const compiler of compilers) compiler.mockClear();

            expect(rect.config.channels.cornerRadiusTopRight.value).toBe(style);
            expect(arrow.properties.headWidth.value).toBe(style);
            expect(text.properties.paddingX.value).toBe(style);
            expect(text.properties.viewportEdgeFadeWidth.value).toEqual([
                fade,
                0,
                0,
                0,
            ]);
            expect(text.config.channels.dx).toEqual({ value: 4 });
            expect(text.config.channels.dy).toEqual({ value: 5 });
            expect(point.config.channels.dx.data).toEqual(
                new Float32Array([5])
            );
            expect(point.config.channels.dy.value).toBe(style);
            expect(point.config.channels.strokeAlign).toEqual(
                dynamicValue(style > 3 ? 0 : 1, "u32")
            );
            expect(rule.config.channels.strokeAlign).toEqual(
                dynamicValue(style > 3 ? 0 : 2, "u32")
            );
            expect(rule.config.channels.strokeCap).toEqual(
                dynamicValue(style > 3 ? 2 : 0, "u32")
            );
            for (const compiler of compilers)
                expect(compiler).not.toHaveBeenCalled();
        }
    });

    test("retains reversed categorical ranges and live gaps for ordinary and text occurrences", async () => {
        const { view, context } = await createHeadlessEngine({
            config: { mark: { color: "black" } },
            params: [{ name: "gap", value: 10 }],
            data: { values: [{ category: "A" }, { category: "B" }] },
            scales: {
                y: {
                    type: "band",
                    domain: ["A", "B"],
                    gapPositions: ["B"],
                    gapWidth: { expr: "gap" },
                    reverse: true,
                    align: 0.2,
                },
            },
            encoding: {
                y: { field: "category", type: "nominal", axis: null },
            },
            layer: [
                { mark: "rect" },
                {
                    mark: { type: "text", fitToBand: true },
                    encoding: { text: { field: "category" } },
                },
            ],
        });
        onTestFinished(() => view.disposeSubtree());
        // Translation only needs a prepared font handle, not GPU font resources.
        Object.assign(context.textMetrics, {
            getPreparedFont: () => ({ getGlyph() {} }),
        });
        const coords = Rectangle.create(10, 20, 100, 200);
        const units = view
            .getDescendants()
            .filter((descendant) => descendant instanceof UnitView);
        const channels = units.map(
            (unit) =>
                /** @type {any} */ (createWebGpuMarkConfig(unit.mark, coords))
                    .config.channels
        );
        const [rect, text] = channels;
        const categoryData = rect.y.data;
        const categoryDomain = rect.y.scale.domain;
        const resolution = view.getScaleResolution("y");
        const scale =
            /** @type {import("../../scales/scaleBand.js").CategoricalGapScale} */ (
                resolution.getScale()
            );
        expect(Object.isFrozen(categoryDomain)).toBe(true);

        view.paramRuntime.setValue("gap", 20);
        await view.paramRuntime.whenPropagated();

        expect(rect.y.scale.range).toEqual([0, 200]);
        expect(text.y.scale.range).toEqual([0, 200]);
        expect(rect.y.scale.gapWidth).toBe(20);
        expect(text.y.scale.gapWidth).toBe(20);
        expect(rect.y.scale.band).toBe(1);
        expect(rect.y2.scale.band).toBe(0);
        expect(rect.y.scale.align).toBe(0.8);
        expect(rect.y.data).toBe(categoryData);
        expect(rect.y.scale.domain).toBe(categoryDomain);
        expect(scale.range()).toEqual([1, 0]);

        scale.domain(["B", "A"]);
        expect(rect.y.scale.domain).toEqual([1, 0]);
        expect(rect.y.scale.domain).not.toBe(categoryDomain);
        expect(Object.isFrozen(rect.y.scale.domain)).toBe(true);
        expect(categoryDomain).toEqual([0, 1]);

        const resources = getWebGpuMarkResourceRevision(units[0].mark);
        scale.viewport({ interval: [0.25, 1.75] });
        await view.paramRuntime.whenPropagated();
        const viewport = resolution.getMappingRef().get().viewport;
        expect(viewport).toEqual({ interval: [0.25, 1.75] });
        expect(rect.y.scale.viewport).toBe(viewport);
        expect(text.y.scale.viewport).toBe(viewport);
        expect(getWebGpuMarkResourceRevision(units[0].mark)).toBeGreaterThan(
            resources
        );

        // Physical replacement must retain the resolution-owned viewport source.
        resolution.attachViewLevelScaleProps(view, {
            ...resolution.getViewLevelScaleProps().props,
            type: "point",
        });
        await view.paramRuntime.whenPropagated();
        expect(resolution.scale).not.toBe(scale);
        /** @type {import("../../scales/scaleBand.js").CategoricalGapScale} */ (
            resolution.scale
        ).viewport({ interval: [0.5, 1.5] });
        await view.paramRuntime.whenPropagated();
        expect(rect.y.scale.viewport).toEqual({ interval: [0.5, 1.5] });
        expect(rect.y.scale.viewport).toBe(
            resolution.getMappingRef().get().viewport
        );
    });

    test("translates conditional order into declarative renderer config", () => {
        const mark = createMark("point", [{ id: 17 }], {
            uniqueId: createConstantEncoder(17),
        });
        mark.getOrder = /** @type {any} */ (
            () => ({
                predicate: {
                    selection: mockSelection("picked", false),
                },
                params: ["picked"],
                passes: ["matching", "nonmatching"],
                isActive: () => false,
            })
        );
        mark.unitView.paramRuntime.findValue = () => ({ type: "single" });

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);

        expect(/** @type {any} */ (translated.config).order).toEqual({
            when: { selection: "picked", type: "single", empty: false },
            matching: "first",
        });
    });

    test("keeps raw point data and maps unit scale ranges to view pixels", () => {
        const data = [
            { x: 0, y: -1 },
            { x: 2, y: 1 },
        ];
        const mark = createMark("point", data, {
            x: createEncoder((datum) => datum.x, {
                scale: createLinearScale([0, 2]),
            }),
            y: createEncoder((datum) => datum.y, {
                scale: createLinearScale([-1, 1]),
            }),
            size: createConstantEncoder(64),
            shape: createConstantEncoder("circle"),
            strokeWidth: createConstantEncoder(0),
            xOffset: createConstantEncoder(0),
            yOffset: createConstantEncoder(0),
            fill: createConstantEncoder("#336699"),
            stroke: createConstantEncoder(null),
            fillOpacity: createConstantEncoder(0.75),
            strokeOpacity: createConstantEncoder(1),
            angle: createConstantEncoder(0),
        });
        const pointProperties =
            /** @type {import("../../spec/mark.js").PointProps} */ (
                mark.properties
            );
        pointProperties.minPickingSize = 12;

        const translated = createWebGpuMarkConfig(
            mark,
            /** @type {any} */ Rectangle.create(10, 20, 100, 200)
        );
        if (!translated) {
            throw new Error("Expected a translated point mark.");
        }

        expect(translated.definition.type).toBe("point");
        const channels = /** @type {any} */ (translated.config).channels;
        expect(channels.x).toEqual({
            data: new Float32Array([0, 2]),
            type: "f32",
            scale: {
                type: "linear",
                definition: linearScaleDefinition,
                domain: [0, 2],
                range: [0, 100],
                clamp: false,
            },
        });
        expect(channels.y).toEqual({
            data: new Float32Array([-1, 1]),
            type: "f32",
            scale: {
                type: "linear",
                definition: linearScaleDefinition,
                domain: [-1, 1],
                range: [200, 0],
                clamp: false,
            },
        });
        expect(channels.fill.value).toEqual([0.2, 0.4, 0.6, 1]);
        expect(channels.fillOpacity).toEqual({ value: 0.75 });
        expect(channels.minPickingSize).toEqual({ value: 12 });
        expect(channels.strokeAlign).toEqual({ value: 1, type: "u32" });
    });

    test("keeps categorical point offset scales in the renderer", () => {
        const data = [{ group: "First" }, { group: "Second" }];
        const offsetScale = Object.assign(
            () => {
                throw new Error("The adapter must not evaluate the scale.");
            },
            createBandScale(["First", "Second"]),
            {
                range: () => [0, 40],
            }
        );
        const mark = createMark("point", data, {
            xOffset: createEncoder((datum) => datum.group, {
                scale: offsetScale,
                channelDef: {
                    field: "group",
                    type: "nominal",
                },
            }),
        });

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        const xOffset = /** @type {any} */ (translated).config.channels.xOffset;

        expect(xOffset.data).toEqual(new Uint8Array([0, 1]));
        expect(xOffset.type).toBe("u32");
        expect(xOffset.scale).toMatchObject({
            type: "band",
            domain: [0, 1],
            range: [0, 40],
            band: 0.5,
        });
    });

    test("retains native opacity encodings and raw color palettes", async () => {
        const { view } = await createHeadlessEngine({
            config: { mark: { color: "black" } },
            data: { values: [{ opacity: 0.25 }] },
            resolve: { scale: { fillOpacity: "independent" } },
            params: [
                { name: "alpha", value: 0.75 },
                { name: "opacityRange", value: [0, 0.5] },
                {
                    name: "fillRange",
                    value: ["transparent", "rgba(255, 0, 0, 0.5)"],
                },
                { name: "chosen", select: "point" },
            ],
            layer: [
                {
                    mark: "point",
                    encoding: {
                        fillOpacity: {
                            condition: {
                                param: "chosen",
                                value: { expr: "alpha" },
                            },
                            field: "opacity",
                            type: "quantitative",
                            scale: {
                                domain: [0, 1],
                                range: [
                                    { expr: "opacityRange[0]" },
                                    { expr: "opacityRange[1]" },
                                ],
                            },
                        },
                        fill: {
                            field: "opacity",
                            type: "quantitative",
                            scale: {
                                type: "threshold",
                                domain: [0.5],
                                range: [
                                    { expr: "fillRange[0]" },
                                    { expr: "fillRange[1]" },
                                ],
                            },
                        },
                    },
                },
                {
                    mark: "point",
                    encoding: {
                        fillOpacity: {
                            field: "opacity",
                            type: "quantitative",
                            scale: null,
                        },
                    },
                },
            ],
        });
        onTestFinished(() => view.disposeSubtree());
        const units = Array.from(
            view.getDescendants().filter((child) => child instanceof UnitView)
        );
        const [scaled, unscaled] = units.map(
            (unit) =>
                /** @type {any} */ (
                    createWebGpuMarkConfig(unit.mark, Rectangle.ZERO)
                ).config.channels
        );
        const branch = scaled.fillOpacity.conditions[0].channel;
        expect(scaled.fillOpacity.data).toEqual(new Float32Array([0.25]));
        expect(scaled.fillOpacity.scale.range).toEqual([0, 0.5]);
        expect(branch.value).toBe(0.75);
        expect(branch.dynamic).toBe(true);
        expect(unscaled.fillOpacity).toEqual({
            data: new Float32Array([0.25]),
            type: "f32",
        });
        expect(scaled.fill.scale.range).toEqual([
            "transparent",
            "rgba(255, 0, 0, 0.5)",
        ]);

        view.paramRuntime.runInTransaction(() => {
            view.paramRuntime.setValue("alpha", 0.5);
            view.paramRuntime.setValue("opacityRange", [0.25, 0.75]);
            view.paramRuntime.setValue("fillRange", [
                "rgba(0, 255, 0, 0.25)",
                "transparent",
            ]);
        });
        await view.paramRuntime.whenPropagated();

        expect(branch.value).toBe(0.5);
        expect(scaled.fillOpacity.scale.range).toEqual([0.25, 0.75]);
        expect(scaled.fill.scale.range).toEqual([
            "rgba(0, 255, 0, 0.25)",
            "transparent",
        ]);
    });

    test("keeps literal numeric and color channels static while expressions stay live", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            params: [
                { name: "angle", value: 30 },
                { name: "strokeColor", value: "black" },
            ],
            mark: { type: "point", inwardStroke: true },
            encoding: {
                size: { value: 64 },
                fill: { value: "#336699" },
                angle: { value: { expr: "angle" } },
                stroke: { value: { expr: "strokeColor" } },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const channels = /** @type {any} */ (
            createWebGpuMarkConfig(
                /** @type {UnitView} */ (view).mark,
                Rectangle.ZERO
            )
        ).config.channels;

        expect(channels.size).toEqual({ value: 64 });
        expect(channels.fill).toEqual({ value: [0.2, 0.4, 0.6, 1] });
        expect(channels.angle).toEqual(dynamicValue(30));
        expect(channels.stroke).toEqual(dynamicValue([0, 0, 0, 1]));
        expect(channels.strokeAlign).toEqual({ value: 0, type: "u32" });

        view.paramRuntime.runInTransaction(() => {
            view.paramRuntime.setValue("angle", 60);
            view.paramRuntime.setValue("strokeColor", "red");
        });
        await view.paramRuntime.whenPropagated();

        expect(channels.angle.value).toBe(60);
        expect(channels.stroke.value).toEqual([1, 0, 0, 1]);
    });

    test("revisions retained resources from existing scale notifications", () => {
        const mark = createMark("point", [{ x: 1 }], {
            x: createEncoder((datum) => datum.x, {
                scale: createLinearScale([0, 2]),
            }),
        });

        createWebGpuMarkConfig(mark, Rectangle.ZERO);
        expect(getWebGpuMarkResourceRevision(mark)).toBe(0);

        /** @type {any} */ (mark).advanceRenderingRevision("resources");
        /** @type {any} */ (mark).advanceRenderingRevision("resources");
        expect(getWebGpuMarkResourceRevision(mark)).toBe(2);
    });

    test.each(["text", "rect"])(
        "scales raw %s datums and fields identically on reversed axes",
        (type) => {
            let position = 25;
            const domain = /** @type {[number, number]} */ ([0, 100]);
            const scale = createLinearScale(domain, true);
            const datumEncoder = createEncoder(() => position, {
                scale,
                channelDef: { datum: { expr: "position" } },
            });
            datumEncoder.constant = true;
            const fieldEncoder = createEncoder((datum) => datum.position, {
                scale,
                channelDef: { field: "position" },
            });
            const base = createMark("point", [{ position }], {});
            // Text uses viewport-local ranges; other marks use absolute pixels.
            const mark = createMark(
                type,
                [{ position }],
                {
                    ...base.encoders,
                    x: fieldEncoder,
                    x2: datumEncoder,
                    y: fieldEncoder,
                    y2: datumEncoder,
                    x2Offset: createConstantEncoder(0),
                    y2Offset: createConstantEncoder(0),
                    text: createConstantEncoder("label"),
                    color: createConstantEncoder("black"),
                    opacity: createConstantEncoder(1),
                },
                {
                    font: "sans-serif",
                    align: "center",
                    baseline: "middle",
                    paddingX: 0,
                    paddingY: 0,
                }
            );
            const coords = Rectangle.create(10, 20, 100, 200);
            const channels = /** @type {any} */ (
                createWebGpuMarkConfig(mark, coords)
            ).config.channels;

            for (const axis of ["x", "y"]) {
                const field = channels[axis];
                const datum = channels[axis + "2"];
                expect(field.data).toEqual(new Float32Array([25]));
                expect(datum.value).toBe(25);
                expect(datum.dynamic).toBe(true);
                expect(datum.data).toBeUndefined();
                expect(datum.scale).toEqual(field.scale);
            }
            expect(channels.x.scale.range).toEqual([100, 0]);
            expect(channels.y.scale.range).toEqual([0, 200]);
            position = 87;
            domain[1] = 200;
            expect(channels.x2.value).toBe(87);
            expect(channels.x2.scale.domain).toEqual([0, 200]);
        }
    );

    test("keeps a conditional value independent of the reversed data scale", () => {
        const encoder = createConditionalEncoder([
            {
                accessor: createAccessor(
                    /** @param {{x: number}} datum */ (datum) => datum.x,
                    { field: "x" }
                ),
                predicate: {
                    selection: mockSelection("selected", false),
                },
            },
            {
                accessor: createAccessor(() => 0.25, { value: 0.25 }, true),
                predicate: {},
            },
        ]);
        encoder.scale = /** @type {any} */ (createLinearScale([0, 100], true));
        const mark = createMark("point", [{ x: 25 }], { x: encoder });
        /** @type {any} */ (mark.unitView).paramRuntime.findValue = () => ({
            type: "single",
        });
        const x = /** @type {any} */ (
            createWebGpuMarkConfig(mark, Rectangle.create(10, 20, 100, 200))
        ).config.channels.x;

        expect(x.value).toBe(0.25);
        expect(x.scale.domain).toEqual([0, 1]);
        expect(x.scale.range).toEqual([0, 100]);
        expect(x.conditions[0].channel.scale.range).toEqual([100, 0]);
    });

    test.each(["band", "ordinal"])(
        "keeps categorical %s datums live and preserves scale placement",
        (type) => {
            let category = "B";
            const domain = ["A", "B"];
            const scale = {
                ...createBandScale(domain, true),
                type,
                range: () => [1, 0],
            };
            const encoder = createEncoder(() => category, {
                scale,
                channelDef: { datum: { expr: "category" }, band: 1 },
            });
            encoder.constant = true;
            const mark = createMark("point", [{}], { x: encoder });
            const x = /** @type {any} */ (
                createWebGpuMarkConfig(mark, Rectangle.create(10, 20, 100, 200))
            ).config.channels.x;

            expect(x).toMatchObject({ value: 1, type: "u32", dynamic: true });
            expect(x.data).toBeUndefined();
            expect(x.scale.range).toEqual([100, 0]);
            if (type != "ordinal") {
                expect(x.scale.band).toBe(1);
            }
            domain.reverse();
            category = "A";
            expect(x.value).toBe(0);
            expect(x.scale.domain).toEqual([1, 0]);
        }
    );

    test.each([0, 2 ** 32])("keeps raw index datums precise at %s", (start) => {
        let position = start + 4.9;
        const encoder = createEncoder(() => position, {
            scale: createIndexScale([start, start + 10]),
            channelDef: { datum: { expr: "position" }, band: 0.25 },
        });
        encoder.constant = true;
        const mark = createMark("point", [{}], { x: encoder });
        const x = /** @type {any} */ (
            createWebGpuMarkConfig(mark, Rectangle.create(10, 20, 100, 200))
        ).config.channels.x;

        expect(x.value).toEqual(start ? new Uint32Array([1048576, 4]) : 4);
        expect(x.inputComponents ?? 1).toBe(start ? 2 : 1);
        expect(x.type).toBe("u32");
        expect(x.dynamic).toBe(true);
        expect(x.data).toBeUndefined();
        expect(x.scale.band).toBe(0.25);
        position = start + 9;
        expect(x.value).toEqual(start ? new Uint32Array([1048576, 9]) : 9);
    });

    test("keeps text anchor and glyph offsets separate", () => {
        const data = [
            { label: "A", offset: 2 },
            { label: "B", offset: -3 },
        ];
        const mark = createMark(
            "text",
            data,
            {
                x: createConstantEncoder(0.5),
                y: createConstantEncoder(1),
                text: createEncoder((datum) => datum.label),
                size: createConstantEncoder(11),
                angle: createConstantEncoder(0),
                xOffset: createEncoder((datum) => datum.offset),
                yOffset: createConstantEncoder(9),
                fill: createConstantEncoder("black"),
                opacity: createConstantEncoder(1),
            },
            {
                align: "center",
                baseline: "top",
                font: "sans-serif",
                fontStyle: "normal",
                fontWeight: 400,
                paddingX: 0,
                paddingY: 0,
                flushX: false,
                flushY: false,
                squeeze: false,
                dx: 4,
                dy: 5,
            }
        );

        const translated = createWebGpuMarkConfig(
            mark,
            /** @type {any} */ Rectangle.create(10, 20, 100, 200)
        );
        if (!translated) {
            throw new Error("Expected a translated text mark.");
        }

        const config = /** @type {any} */ (translated.config);
        expect(config.channels.x.value).toBe(0.5);
        expect(config.channels.x.scale.range).toEqual([0, 100]);
        expect(config.channels.y.value).toBe(1);
        expect(config.channels.y.scale.range).toEqual([200, 0]);
        expect(config.channels.text).toEqual({ data: ["A", "B"] });
        expect(config.channels.xOffset).toEqual({
            data: new Float32Array([2, -3]),
            type: "f32",
        });
        expect(config.channels.yOffset.value).toBe(9);
        expect(config.channels.dx).toEqual({ value: 4 });
        expect(config.channels.dy).toEqual({ value: 5 });
        expect(config.font.getGlyph).toBeTypeOf("function");
        expect(config.viewport).toEqual([0, 0, 100, 200]);
        expect(translated.properties.viewport).toEqual({
            value: [0, 0, 100, 200],
        });
    });

    test("passes text viewport edge fade properties to the renderer", () => {
        const mark = createMark(
            "text",
            [{ label: "A" }],
            {
                x: createConstantEncoder(0),
                y: createConstantEncoder(0),
                text: createEncoder((datum) => datum.label),
                size: createConstantEncoder(11),
                angle: createConstantEncoder(0),
                xOffset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                fill: createConstantEncoder("black"),
                opacity: createConstantEncoder(1),
            },
            {
                align: "center",
                baseline: "middle",
                font: "sans-serif",
                fontStyle: "normal",
                fontWeight: 400,
                paddingX: 0,
                paddingY: 0,
                flushX: false,
                flushY: false,
                squeeze: false,
                viewportEdgeFadeWidthTop: 1,
                viewportEdgeFadeWidthRight: 2,
                viewportEdgeFadeWidthBottom: 3,
                viewportEdgeFadeWidthLeft: 4,
                viewportEdgeFadeDistanceTop: -5,
                viewportEdgeFadeDistanceRight: -6,
                viewportEdgeFadeDistanceBottom: -7,
                viewportEdgeFadeDistanceLeft: -8,
            }
        );

        const translated = createWebGpuMarkConfig(
            mark,
            Rectangle.create(10, 20, 100, 200)
        );

        expect(/** @type {any} */ (translated).config).toMatchObject({
            viewportEdgeFadeWidth: [1, 2, 3, 4],
            viewportEdgeFadeDistance: [-5, -6, -7, -8],
        });
    });

    test("retains expression-driven text edge fade vectors", () => {
        const mark = createMark(
            "text",
            [{ label: "A" }],
            {
                x: createConstantEncoder(0),
                y: createConstantEncoder(0),
                text: createEncoder((datum) => datum.label),
                size: createConstantEncoder(11),
                angle: createConstantEncoder(0),
                xOffset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                fill: createConstantEncoder("black"),
                opacity: createConstantEncoder(1),
            },
            {
                align: "center",
                baseline: "middle",
                font: "sans-serif",
                fontStyle: "normal",
                fontWeight: 400,
                paddingX: 0,
                paddingY: 0,
                flushX: false,
                flushY: false,
                squeeze: false,
                viewportEdgeFadeWidthTop: { expr: "fadeWidth" },
                viewportEdgeFadeDistanceLeft: { expr: "fadeDistance" },
            }
        );
        /** @type {any} */ (mark.unitView).paramRuntime = {
            evaluateAndGet: (
                /** @type {import("../../spec/parameter.js").ExprRef} */ ref
            ) => (ref.expr == "fadeWidth" ? 12 : -9),
            watchExpression: vi.fn(),
        };

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);

        expect(
            /** @type {any} */ (translated).config.viewportEdgeFadeWidth
        ).toEqual([12, 0, 0, 0]);
        expect(
            /** @type {any} */ (translated).properties.viewportEdgeFadeWidth
                .value
        ).toEqual([12, 0, 0, 0]);
        expect(
            /** @type {any} */ (translated).properties.viewportEdgeFadeDistance
                .value
        ).toEqual([-Infinity, -Infinity, -Infinity, -9]);
        expect(mark.initializeRenderingRevisions).toHaveBeenCalledWith([
            "viewportEdgeFadeWidthTop",
        ]);
        expect(mark.initializeRenderingRevisions).toHaveBeenCalledWith([
            "viewportEdgeFadeDistanceLeft",
        ]);
    });

    test("forwards independent text paint factors and the prepared outline", () => {
        const mark = createMark(
            "text",
            [{ label: "A", alpha: 0.4 }],
            {
                x: createConstantEncoder(0),
                y: createConstantEncoder(0),
                text: createEncoder((datum) => datum.label),
                size: createConstantEncoder(11),
                angle: createConstantEncoder(0),
                xOffset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                fill: createConstantEncoder("black"),
                opacity: createConstantEncoder(0.5),
                fillOpacity: createEncoder((datum) => datum.alpha),
            },
            {
                font: "Test Sans",
                fontStyle: "italic",
                fontWeight: 700,
                align: "center",
                baseline: "middle",
                paddingX: 0,
                paddingY: 0,
                flushX: false,
                flushY: false,
                squeeze: false,
            }
        );
        const outlineFont = /** @type {any} */ ({ getGlyph() {} });
        /** @type {any} */ (mark.unitView.context.textMetrics).getPreparedFont =
            () => outlineFont;

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        if (!translated) {
            throw new Error("Expected a translated text mark.");
        }

        expect(translated.config).toMatchObject({
            font: outlineFont,
            channels: {
                opacity: { value: 0.5 },
                fillOpacity: { data: new Float32Array([0.4]) },
            },
        });
    });

    test("uses a prepared outline without a mark-owned font resource", () => {
        const mark = createMark(
            "text",
            [{ label: "A" }],
            {
                x: createConstantEncoder(0),
                y: createConstantEncoder(0),
                text: createEncoder((datum) => datum.label),
                size: createConstantEncoder(11),
                angle: createConstantEncoder(0),
                xOffset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                fill: createConstantEncoder("black"),
                opacity: createConstantEncoder(1),
            },
            {
                align: "center",
                baseline: "middle",
                paddingX: 0,
                paddingY: 0,
                flushX: false,
                flushY: false,
                squeeze: false,
            }
        );
        const outlineFont = /** @type {any} */ ({ getGlyph() {} });
        /** @type {any} */ (mark.unitView.context.textMetrics).getPreparedFont =
            () => outlineFont;

        const translated = createWebGpuMarkConfig(
            mark,
            /** @type {any} */ Rectangle.ZERO
        );

        const config = /** @type {any} */ (translated?.config);
        expect(config.font).toBe(outlineFont);
        expect(config).not.toHaveProperty("fontResource");
    });

    test("formats selected text values after scaling", () => {
        const data = [{ value: 1.2345 }, { value: -0.5 }];
        const mark = createMark(
            "text",
            data,
            {
                x: createConstantEncoder(0),
                y: createConstantEncoder(0),
                text: createEncoder((datum) => datum.value, {
                    scale: (/** @type {number} */ value) => value * 2,
                    channelDef: { field: "value", format: ".2f" },
                }),
                size: createConstantEncoder(11),
                angle: createConstantEncoder(0),
                xOffset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                fill: createConstantEncoder("black"),
                opacity: createConstantEncoder(1),
            },
            {
                align: "center",
                baseline: "middle",
                font: "sans-serif",
                fontStyle: "normal",
                fontWeight: 400,
                paddingX: 0,
                paddingY: 0,
                flushX: false,
                flushY: false,
                squeeze: false,
            }
        );

        mark.encoders.text.branches[0].accessor.fieldBinding = {
            field: "value",
        };
        const selection = new Uint32Array(10_001);
        selection[0] = 1;
        const selected = new ColumnarMarkData(
            [{ ...packRows(data), selection }],
            selection.length,
            mark.unitView
        );
        const translated = createWebGpuMarkConfig(
            mark,
            Rectangle.ZERO,
            selected
        );
        const text = /** @type {any} */ (translated).config.channels.text.data;
        expect(text).toHaveLength(selection.length);
        expect(text.slice(0, 2)).toEqual(["−1.00", "2.47"]);
    });

    test.each(["band", "point"])(
        "retains categorical %s identifiers and live gaps",
        (type) => {
            const data = [{ category: "A" }, { category: "B" }];
            const domain = ["A", "B"];
            let cuts = [1];
            let width = 8;
            const scale = {
                ...createBandScale(domain),
                type,
                gapPositions: () => cuts,
                gapWidth: () => width,
            };
            Object.assign(scale.props, { gapPositions: { expr: "cuts" } });
            const xOptions = {
                scale,
                channelDef: {
                    field: "category",
                    type: "nominal",
                    band: 0.5,
                },
            };
            const mark = createMark(
                "rule",
                data,
                {
                    x: createEncoder((datum) => datum.category, xOptions),
                    x2: createEncoder((datum) => datum.category, xOptions),
                    y: createConstantEncoder(0),
                    y2: createConstantEncoder(1),
                    xOffset: createConstantEncoder(0),
                    x2Offset: createConstantEncoder(0),
                    yOffset: createConstantEncoder(0),
                    y2Offset: createConstantEncoder(0),
                    size: createConstantEncoder(1),
                    fill: createConstantEncoder("black"),
                    opacity: createConstantEncoder(1),
                },
                {
                    strokeDash: null,
                    minLength: 0,
                    strokeCap: "butt",
                    strokeDashOffset: 0,
                }
            );

            const translated = createWebGpuMarkConfig(
                mark,
                Rectangle.create(10, 20, 100, 200)
            );
            const x = /** @type {any} */ (translated).config.channels.x;

            expect(x.data).toEqual(new Uint8Array([0, 1]));
            expect(x.type).toBe("u32");
            expect(x.scale).toEqual({
                type: "band",
                viewport: null,
                definition: bandScaleDefinition,
                domain: [0, 1],
                range: [0, 100],
                paddingInner: type === "point" ? 1 : 0.2,
                paddingOuter: 0.1,
                align: 0.5,
                band: 0.5,
                gapEnabled: true,
                gapPositions: [1],
                gapWidth: 8,
                gapAxis: "x",
            });

            domain.reverse();
            cuts = [];
            width = 0;
            expect(x.scale.gapPositions).toEqual([]);
            expect(x.scale.gapWidth).toBe(0);
            expect(x.scale).not.toHaveProperty("gapDomain");
            expect(x.scale.domain).toEqual([1, 0]);
            const updated = createWebGpuMarkConfig(
                mark,
                Rectangle.create(10, 20, 100, 200)
            );
            const updatedX = /** @type {any} */ (updated).config.channels.x;
            expect(updatedX.data).toBe(x.data);
            expect(updatedX.scale.domain).toEqual([1, 0]);
        }
    );

    test("reflects a reversed categorical y band in pixel space", () => {
        const data = [{ category: "A" }, { category: "B" }];
        const yOptions = {
            scale: createBandScale(["A", "B"], true),
            channelDef: {
                field: "category",
                type: "nominal",
                band: 0.25,
            },
        };
        const mark = createMark("point", data, {
            x: createConstantEncoder(0.5),
            y: createEncoder((datum) => datum.category, yOptions),
            size: createConstantEncoder(4),
            shape: createConstantEncoder("circle"),
            strokeWidth: createConstantEncoder(0),
            xOffset: createConstantEncoder(0),
            yOffset: createConstantEncoder(0),
            fill: createConstantEncoder("black"),
            stroke: createConstantEncoder(null),
            fillOpacity: createConstantEncoder(1),
            strokeOpacity: createConstantEncoder(1),
            angle: createConstantEncoder(0),
        });

        const translated = createWebGpuMarkConfig(
            mark,
            Rectangle.create(10, 20, 100, 200)
        );
        const y = /** @type {any} */ (translated).config.channels.y;

        // Pixel y measures the within-band position from the opposite edge.
        expect(y.scale).toMatchObject({ range: [0, 200], band: 0.75 });
    });

    test("translates a rule dash pattern to the renderer atlas config", () => {
        const mark = createMark(
            "rule",
            [{ x: 0, x2: 1 }],
            {
                x: createConstantEncoder(0),
                x2: createConstantEncoder(1),
                y: createConstantEncoder(0),
                y2: createConstantEncoder(1),
                xOffset: createConstantEncoder(0),
                x2Offset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                y2Offset: createConstantEncoder(0),
                size: createConstantEncoder(2),
                fill: createConstantEncoder("black"),
                opacity: createConstantEncoder(1),
            },
            {
                strokeDash: [3, 2],
                strokeDashOffset: 1,
                minLength: 0,
                strokeCap: "round",
            }
        );

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        const config = /** @type {any} */ (translated).config;

        expect(config.channels.strokeDash).toEqual({
            value: 0,
            type: "u32",
        });
        expect(config.channels.fill.value).toEqual([0, 0, 0, 1]);
        expect(config.channels).not.toHaveProperty("color");
        expect(config.channels.strokeWidth).toEqual({ value: 0 });
        expect(config.dashPatterns).toEqual([[3, 2]]);
        expect(config.channels.strokeDashOffset).toEqual({ value: 1 });
        expect(config.channels.strokeAlign).toEqual({ value: 2, type: "u32" });
        expect(config.channels.strokeCap).toEqual({ value: 2, type: "u32" });
    });

    test("translates link geometry and rendering properties", () => {
        const mark = createMark(
            "link",
            [{}],
            {
                x: createConstantEncoder(0),
                x2: createConstantEncoder(1),
                y: createConstantEncoder(0),
                y2: createConstantEncoder(1),
                xOffset: createConstantEncoder(2),
                x2Offset: createConstantEncoder(3),
                yOffset: createConstantEncoder(4),
                y2Offset: createConstantEncoder(5),
                size: createConstantEncoder(2),
                color: createConstantEncoder("#336699"),
                opacity: createConstantEncoder(1),
            },
            {
                linkShape: "dome",
                orient: "horizontal",
                arcFadingDistance: [10, 20],
                noFadingOnSecondPass: true,
                arcHeightFactor: 0.75,
                minArcHeight: 3,
                clampApex: true,
                maxChordLength: 100,
                segments: 25,
            }
        );

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        const config = /** @type {any} */ (translated).config;

        expect(translated.definition.type).toBe("link");
        expect(config.channels.xOffset.value).toBe(2);
        expect(config.channels.y2Offset.value).toBe(5);
        expect(config.linkShape).toBe("dome");
        expect(config.orient).toBe("horizontal");
        expect(config.arcFadingDistance).toEqual([10, 20]);
        expect(config.noFadingOnSecondPass).toBe(true);
        expect(config.segments).toBe(25);
    });

    test("translates arrow geometry and rendering properties", () => {
        const data = [
            { direction: "forward" },
            { direction: "reverse" },
            { direction: "both" },
        ];
        const mark = createMark(
            "arrow",
            data,
            {
                x: createConstantEncoder(0),
                x2: createConstantEncoder(1),
                y: createConstantEncoder(0),
                y2: createConstantEncoder(1),
                xOffset: createConstantEncoder(2),
                x2Offset: createConstantEncoder(3),
                yOffset: createConstantEncoder(4),
                y2Offset: createConstantEncoder(5),
                fill: createConstantEncoder("#336699"),
                stroke: createConstantEncoder("black"),
                fillOpacity: createConstantEncoder(0.8),
                strokeOpacity: createConstantEncoder(0.7),
                strokeWidth: createConstantEncoder(2),
                size: createConstantEncoder(8),
                direction: createEncoder((datum) => datum.direction),
            },
            {
                headAngle: 45,
                headNotchAngle: 90,
                headShape: "open",
                headPlacement: "outside",
                headWidth: 3,
                headSpacing: 10,
                stem: true,
            }
        );

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        const config = /** @type {any} */ (translated).config;

        expect(translated.definition.type).toBe("arrow");
        expect(config.channels.xOffset.value).toBe(2);
        expect(config.channels.y2Offset.value).toBe(5);
        expect(config.channels.direction).toEqual({
            data: new Uint8Array([0, 1, 2]),
            type: "u32",
        });
        expect(config.headAngle).toBe(45);
        expect(config.headNotchAngle).toBe(90);
        expect(config.headShape).toBe("open");
        expect(config.headPlacement).toBe("outside");
        expect(config.headSpacing).toBe(10);
    });

    test("retains expression-driven arrow properties semantically", () => {
        const mark = createMark(
            "arrow",
            [{}],
            {
                x: createConstantEncoder(0),
                x2: createConstantEncoder(1),
                y: createConstantEncoder(0),
                y2: createConstantEncoder(1),
                xOffset: createConstantEncoder(0),
                x2Offset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                y2Offset: createConstantEncoder(0),
                fill: createConstantEncoder("black"),
                stroke: createConstantEncoder(null),
                fillOpacity: createConstantEncoder(1),
                strokeOpacity: createConstantEncoder(1),
                strokeWidth: createConstantEncoder(1),
                size: createConstantEncoder(8),
                direction: createConstantEncoder("forward"),
            },
            { headWidth: { expr: "width" } }
        );
        const requestRender = vi.fn();
        const watchExpression = vi.fn();
        /** @type {any} */ (mark.unitView).paramRuntime = {
            evaluateAndGet: () => 7,
            watchExpression,
        };
        /** @type {any} */ (mark.unitView).context = {
            animator: { requestRender },
        };

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        expect(translated.properties.headWidth.value).toBe(7);
        expect(mark.initializeRenderingRevisions).toHaveBeenCalledWith(
            expect.arrayContaining(["headWidth"])
        );
        const revision = getWebGpuMarkResourceRevision(mark);
        /** @type {any} */ (mark).advanceRenderingRevision("resources");
        expect(getWebGpuMarkResourceRevision(mark)).toBe(revision + 1);
        expect(watchExpression).not.toHaveBeenCalled();
        expect(requestRender).not.toHaveBeenCalled();
    });

    test.each(["x", "+"])(
        "passes the fixed point shape %s to renderer program selection",
        (shape) => {
            const mark = createMark("point", [{}], {
                shape: createConstantEncoder(shape),
            });
            const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);

            expect(/** @type {any} */ (translated).config.shape).toBe(shape);
            expect(
                /** @type {any} */ (translated).config.channels
            ).not.toHaveProperty("shape");
        }
    );

    test("passes a fixed SVG path to renderer program selection", () => {
        const path = "M-1-1H1V1H-1Z";
        const mark = createMark("point", [{}], {
            shape: createConstantEncoder(path),
        });

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);

        expect(/** @type {any} */ (translated).config.shape).toBe(path);
    });

    test("interns data-driven SVG point paths into a finite shape table", () => {
        const path = "M-1-1H1V1H-1Z";
        const data = [{ shape: "square" }, { shape: path }];
        const mark = createMark("point", data, {
            shape: createEncoder((datum) => datum.shape),
        });

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        const config = /** @type {any} */ (translated).config;

        expect(config.shapes.at(-1)).toBe(path);
        expect(config.channels.shape.data).toEqual(new Uint8Array([1, 14]));
    });

    test("maps regular index positions to a single u32 component", () => {
        const data = [{ x: 4 }, { x: 9 }];
        const mark = createMark("point", data, {
            x: createEncoder((datum) => datum.x, {
                scale: createIndexScale([3, 10]),
                channelDef: {
                    field: "x",
                    type: "index",
                    band: 0.25,
                },
            }),
        });

        const translated = createWebGpuMarkConfig(
            mark,
            Rectangle.create(10, 20, 100, 200)
        );
        const x = /** @type {any} */ (translated).config.channels.x;

        expect(x).toEqual({
            data: new Uint32Array([4, 9]),
            type: "u32",
            scale: {
                type: "index",
                definition: indexScaleDefinition,
                domain: [3, 10],
                range: [0, 100],
                paddingInner: 0.2,
                paddingOuter: 0.1,
                align: 0.5,
                band: 0.25,
                gapEnabled: false,
            },
        });
    });

    test("floors fractional index positions", () => {
        const data = [{ x: 4.9 }, { x: 9 }];
        const mark = createMark("point", data, {
            x: createEncoder((datum) => datum.x, {
                scale: createIndexScale([3, 10]),
                channelDef: { field: "x", type: "index" },
            }),
        });
        mark.encoders.x.branches[0].accessor.fieldBinding = { field: "x" };

        const translate = () => createWebGpuMarkConfig(mark, Rectangle.ZERO);
        const x = /** @type {any} */ (translate()).config.channels.x;
        expect(x.data).toEqual(new Uint32Array([4, 9]));

        // Truncating before validation would silently turn this into zero.
        publishRows(
            /** @type {ColumnarReadout} */ (mark.unitView.getDataReadout()),
            [{ x: -0.5 }]
        );
        expect(translate).toThrow("must contain finite non-negative values");
    });

    test("shares compatible rectangle inputs across data replacements", async () => {
        const { view } = await createHeadlessEngine({
            config: { mark: { color: "black" } },
            mark: "rect",
            datasets: { positions: [{ x: 4 }, { x: 9 }] },
            data: { name: "positions" },
            encoding: {
                x: { field: "x", type: "index", band: 0 },
                x2: { field: "x", band: 1 },
                y: { value: 0 },
                y2: { value: 1 },
                fillOpacity: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 10], range: [0, 1] },
                },
                strokeOpacity: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 10], range: [1, 0] },
                },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const unit = /** @type {UnitView} */ (view);
        const bounds = Rectangle.create(0, 0, 100, 100);
        const translate = () =>
            /** @type {any} */ (createWebGpuMarkConfig(unit.mark, bounds))
                .config.channels;
        const first = translate();
        expect(first.x.data).toBe(first.x2.data);
        expect(first.fillOpacity.data).toBe(first.strokeOpacity.data);
        expect(first.fillOpacity.scale.range).toEqual([0, 1]);
        expect(first.strokeOpacity.scale.range).toEqual([1, 0]);

        // A selected block followed by a contiguous block must keep packed order.
        const block = getPackedMarkData(unit.mark).data.blocks[0];
        const columns = { ...block.columns, x: Uint32Array.of(4, 9) };
        const data = new ColumnarMarkData(
            [
                { ...block, columns, selection: Uint32Array.of(1, 1, 0) },
                { ...block, columns, selection: undefined },
            ],
            5,
            unit
        );
        const packed = /** @type {any} */ (
            createWebGpuMarkConfig(unit.mark, bounds, data)
        ).config.channels;
        expect(packed.x.data).toEqual(Uint32Array.of(9, 9, 4, 4, 9));

        createViewMutationApi({ viewRoot: view })
            .root()
            .datasets.set("positions", [{ x: 5 }]);
        const updated = translate();
        expect(updated.x.data).toBe(updated.x2.data);
        expect(updated.fillOpacity.data).toBe(updated.strokeOpacity.data);
        expect(updated.strokeOpacity.data).toEqual(Float32Array.of(5));
        expect(updated.x.data).toEqual(Uint32Array.of(5));
        expect(first.x.data).toEqual(Uint32Array.of(4, 9));
    });

    test("prepares cloneable fields with shared inputs and host-assigned category IDs", async () => {
        const { view } = await createHeadlessEngine({
            mark: "rect",
            data: {
                values: [
                    { x: 3, base: "T" },
                    { x: 7, base: "C" },
                ],
            },
            encoding: {
                x: { field: "x", type: "index", band: 0 },
                x2: { field: "x", band: 1 },
                y: { value: 0 },
                y2: { value: 1 },
                fill: {
                    field: "base",
                    type: "nominal",
                    scale: { domain: ["A", "C", "T"] },
                },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const mark = /** @type {UnitView} */ (view).mark;
        const { data } = getPackedMarkData(mark);
        const first = vi.spyOn(data, "readFirst");
        const translated = translateMark(
            mark,
            Rectangle.ZERO,
            data,
            undefined,
            true
        );
        if (!("prepared" in translated))
            throw new Error("Expected prepared fields");
        const { fields, indexers } = translated.prepared.key;
        expect(first).not.toHaveBeenCalled();
        const blocks = [
            { ...data.blocks[0], selection: Uint32Array.of(1, 0, 1) },
        ];
        const lookups = {
            fill: new Map([
                ["T", indexers.fill("T")],
                ["C", indexers.fill("C")],
            ]),
        };
        const request = structuredClone({
            layout: /** @type {seriesApi.SeriesLayout} */ ({}),
            blocks,
            fields,
            lookups,
        });
        // Only the renderer owns the layout. Observe its public inputs here.
        const pack = vi
            .spyOn(seriesApi, "prepareSeries")
            .mockReturnValue(undefined);
        onTestFinished(() => pack.mockRestore());
        const local = prepareWebGpuSeries(
            { layout: request.layout, blocks, fields },
            { bindings: translated.prepared.bindings, indexers }
        );
        const cloned = prepareWebGpuSeries(request);
        expect(cloned.widths).toEqual(local.widths);
        const [, arrays] = pack.mock.calls[1];
        expect(arrays).toEqual(pack.mock.calls[0][1]);
        expect(arrays.x).toEqual(Uint32Array.of(7, 3, 7));
        expect(arrays.x).toBe(arrays.x2);
        expect(arrays.fill).toEqual(
            Uint8Array.of(
                indexers.fill("C"),
                indexers.fill("T"),
                indexers.fill("C")
            )
        );
        request.lookups.fill.delete("T");
        expect(() => prepareWebGpuSeries(request)).toThrow(
            MissingCategoryError
        );
    });

    test.each(["raw color", "indirect datum", "named input"])(
        "keeps all channels ordinary for a late %s",
        async (reason) => {
            const { view } = await createHeadlessEngine({
                mark: "rect",
                data: {
                    values: [
                        { x: 3, c: "red", opacity: 0.8 },
                        { x: 4, c: "blue", opacity: 0.2 },
                    ],
                },
                encoding: {
                    x: { field: "x", type: "index" },
                    x2: { value: 1 },
                    y: { value: 0 },
                    y2: { value: 1 },
                    fill:
                        reason === "raw color"
                            ? { field: "c", type: "nominal", scale: null }
                            : { value: "red" },
                    fillOpacity:
                        reason === "indirect datum"
                            ? {
                                  expr: "(datum || {}).opacity || 0",
                                  type: "quantitative",
                                  scale: null,
                              }
                            : { value: 1 },
                },
            });
            onTestFinished(() => view.disposeSubtree());
            const mark = /** @type {UnitView} */ (view).mark;
            if (reason === "named input") mark.nonvisualInputs.add("x");
            const translation = translateMark(
                mark,
                Rectangle.ZERO,
                getPackedMarkData(mark).data,
                undefined,
                true
            );
            expect("prepared" in translation).toBe(false);
            expect(translation.config).toMatchObject({
                channels: { x: { data: Uint32Array.of(3, 4) } },
            });
            if (reason === "indirect datum") {
                expect(translation.config).toMatchObject({
                    channels: {
                        fillOpacity: { data: Float32Array.of(0.8, 0.2) },
                    },
                });
            }
        }
    );

    test("maps large index positions to packed high-precision series", () => {
        const data = [{ x: 2 ** 32 + 4 }, { x: 2 ** 32 + 9 }];
        const mark = createMark("point", data, {
            x: createEncoder((datum) => datum.x, {
                scale: createIndexScale([2 ** 32, 2 ** 32 + 10]),
                channelDef: {
                    field: "x",
                    type: "index",
                    band: 0.25,
                },
            }),
        });

        const translated = createWebGpuMarkConfig(
            mark,
            Rectangle.create(10, 20, 100, 200)
        );
        const x = /** @type {any} */ (translated).config.channels.x;

        expect(x.data).toEqual(new Uint32Array([1048576, 4, 1048576, 9]));
        expect(x.inputComponents).toBe(2);
    });

    test("translates renderer-supported nonlinear position scales", () => {
        const data = [{ x: 1 }, { x: 10 }];
        const mark = createMark("point", data, {
            x: createEncoder((datum) => datum.x, {
                scale: {
                    type: "log",
                    domain: () => [1, 100],
                    base: () => 10,
                    clamp: () => true,
                },
                channelDef: { field: "x", type: "quantitative" },
            }),
        });

        const translated = createWebGpuMarkConfig(
            mark,
            Rectangle.create(10, 20, 100, 200)
        );

        expect(/** @type {any} */ (translated).config.channels.x.scale).toEqual(
            expect.objectContaining({
                type: "log",
                domain: [1, 100],
                range: [0, 100],
                base: 10,
                clamp: true,
            })
        );
    });

    test("translates ordinal position scales to u32 inputs and pixel ranges", () => {
        const data = [{ y: 0 }, { y: 2 }];
        const mark = createMark("point", data, {
            y: createEncoder((datum) => datum.y, {
                scale: {
                    type: "ordinal",
                    domain: () => [0, 1, 2],
                    range: () => [0, 0.5, 1],
                },
                channelDef: { field: "y", type: "nominal" },
            }),
        });

        const translated = createWebGpuMarkConfig(
            mark,
            Rectangle.create(10, 20, 100, 200)
        );

        expect(/** @type {any} */ (translated).config.channels.y).toEqual(
            expect.objectContaining({
                data: new Uint8Array([0, 2]),
                type: "u32",
                scale: expect.objectContaining({
                    type: "ordinal",
                    domain: [0, 1, 2],
                    range: [200, 100, 0],
                }),
            })
        );
    });

    test.each(["time", "utc", "quantile", "bin-ordinal"])(
        "rejects unsupported %s scales",
        (scaleType) => {
            const mark = createMark("point", [{ x: 1 }], {
                x: createEncoder((datum) => datum.x, {
                    scale: {
                        type: scaleType,
                        domain: () => [0, 2],
                        range: () => [0, 1],
                    },
                    channelDef: { field: "x", type: "quantitative" },
                }),
            });

            expect(() => createWebGpuMarkConfig(mark, Rectangle.ZERO)).toThrow(
                `Scale type "${scaleType}"`
            );
        }
    );

    test("rejects raw string categories without a Core domain indexer", () => {
        const mark = createMark("point", [{ category: "A" }], {
            x: createEncoder((datum) => datum.category, {
                scale: {
                    type: "band",
                    domain: () => ["A"],
                    paddingInner: () => 0,
                    paddingOuter: () => 0,
                    align: () => 0.5,
                },
                channelDef: { field: "category", type: "nominal" },
            }),
        });

        expect(() => createWebGpuMarkConfig(mark, Rectangle.ZERO)).toThrow(
            "must contain u32 integers"
        );
    });

    test("translates ordinal color channels to renderer ids", () => {
        const data = [{ category: "A" }, { category: "B" }];
        const mark = createMark("point", data, {
            fill: createEncoder((datum) => datum.category, {
                scale: {
                    type: "ordinal",
                    domain: () => ["A", "B"],
                    range: () => ["red", "blue"],
                    props: {
                        domainIndexer: createCategoryIndexer(["A", "B"]),
                    },
                },
                channelDef: { field: "category", type: "nominal" },
            }),
        });

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);

        expect(/** @type {any} */ (translated).config.channels.fill).toEqual(
            expect.objectContaining({
                data: new Uint8Array([0, 1]),
                type: "u32",
                inputComponents: 1,
                scale: expect.objectContaining({
                    type: "ordinal",
                    domain: [0, 1],
                    range: ["red", "blue"],
                }),
            })
        );
    });

    test("maps selected dictionary entries and nulls through the scale indexer", () => {
        const indexer = vi.fn((value) => (value === null ? 7 : 256));
        const mark = createMark("point", [], {
            fill: createEncoder((datum) => datum.state, {
                scale: {
                    type: "ordinal",
                    domain: () => /** @type {string[]} */ ([]),
                    range: () => ["red"],
                    props: { domainIndexer: indexer },
                },
                channelDef: { field: "state", type: "nominal" },
            }),
        });
        mark.encoders.fill.branches[0].accessor.fieldBinding = {
            field: "state",
        };
        const state = dictionaryColumn(
            Uint8Array.of(0, 1, 2),
            ["unused", "missing", "C"],
            Uint8Array.of(5)
        );
        const data = new ColumnarMarkData(
            [
                {
                    length: 3,
                    columns: { state },
                    selection: Uint32Array.of(2, 1, 2),
                },
            ],
            3,
            mark.unitView
        );
        const { channels } = /** @type {any} */ (
            createWebGpuMarkConfig(mark, Rectangle.ZERO, data).config
        );
        expect(channels.fill.data).toEqual(Uint16Array.of(256, 7, 256));
        expect(indexer.mock.calls.flat()).toEqual(["C", null]);
    });

    test("widens categorical series without truncating IDs or shrinking after filtering", () => {
        const mark = createMark("point", [], {
            fill: createEncoder((datum) => datum.category, {
                scale: {
                    type: "ordinal",
                    domain: () => ["A"],
                    range: () => ["red"],
                    props: {
                        domainIndexer: (/** @type {string} */ value) =>
                            value === "A" ? 0 : Number(value),
                    },
                },
                channelDef: { field: "category", type: "nominal" },
            }),
        });
        const read = (/** @type {string[]} */ categories) => {
            const block = packRows(
                categories.map((category) => ({ category }))
            );
            const data = new ColumnarMarkData(
                [block],
                block.length,
                mark.unitView
            );
            return /** @type {any} */ (
                createWebGpuMarkConfig(mark, Rectangle.ZERO, data)
            ).config.channels.fill.data;
        };

        // Mixed labels exercise repeated character IDs and a multi-character tail.
        const labels = Array.from({ length: 600 }, (_, i) =>
            i % 2 ? "A" : "9"
        );
        const narrow = read([...labels, "255"]);
        expect(narrow).toBeInstanceOf(Uint8Array);
        expect(narrow.slice(-3)).toEqual(Uint8Array.of(9, 0, 255));
        expect(read(["A", "256", "65535"])).toEqual(
            new Uint16Array([0, 256, 65535])
        );
        expect(read(["A"])).toEqual(new Uint16Array([0]));
        expect(read(["65536", "A"])).toEqual(new Uint32Array([65536, 0]));
    });

    test("keeps raster strip band endpoints in the tile buffer format", async () => {
        const { view } = await createHeadlessEngine({
            data: {
                values: [
                    {
                        sequence: "S1",
                        dimensions: {
                            column: { origin: 0, step: 1, count: 2 },
                        },
                        fields: { base: "AC" },
                    },
                ],
            },
            mark: "raster",
            encoding: {
                x: { dimension: "column", type: "index" },
                y: {
                    field: "sequence",
                    type: "nominal",
                    scale: { type: "band" },
                },
                color: {
                    field: "base",
                    type: "nominal",
                    scale: { domain: ["A", "C"], range: ["red", "blue"] },
                },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const unit = /** @type {UnitView} */ (view);
        const { config } = /** @type {any} */ (
            createWebGpuMarkConfig(unit.mark, Rectangle.ZERO)
        );
        expect(config.data.tiles.y0).toEqual(new Uint32Array([0]));
        expect(config.data.tiles.y1).toBe(config.data.tiles.y0);
    });

    test.each([3, 20000])("forwards exact picking ids for %i rows", (count) => {
        const ids = [4, 2 ** 24 + 1, 0xffffffff];
        const data = Array.from({ length: count }, (_, i) => ({
            id: ids[i % 3],
        }));
        const mark = createMark("point", data, {
            uniqueId: createEncoder((datum) => datum.id, {
                channelDef: { field: "id", type: "quantitative" },
            }),
        });

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);

        expect(
            /** @type {any} */ (translated).config.channels.uniqueId
        ).toEqual({
            data: new Uint32Array(data.map((datum) => datum.id)),
            type: "u32",
        });
    });

    test.each([2, 20000])(
        "reuses field series for %i rows until rows or the accessor change",
        (count) => {
            const data = Array.from({ length: count }, (_, i) => ({
                x: i + 1,
            }));
            const read = vi.fn((datum) => datum.x);
            const mark = createMark("point", data, {
                x: createEncoder(read, {
                    scale: createLinearScale([0, 4]),
                    channelDef: { field: "x", type: "quantitative" },
                }),
            });
            const translate = () =>
                /** @type {any} */ (
                    createWebGpuMarkConfig(mark, Rectangle.ZERO).config
                ).channels.x.data;

            const first = translate();
            expect(translate()).toBe(first);
            expect(read).toHaveBeenCalledTimes(count);

            const replacement = [{ x: 3 }];
            publishRows(
                /** @type {ColumnarReadout} */ (mark.unitView.getDataReadout()),
                replacement
            );
            const second = translate();
            expect(second).toEqual(new Float32Array([3]));
            expect(second).not.toBe(first);
            expect(read).toHaveBeenCalledTimes(count + 1);

            mark.encoders.x = createEncoder((datum) => datum.x + 1, {
                scale: createLinearScale([0, 4]),
                channelDef: { field: "x", type: "quantitative" },
            });
            expect(translate()).toEqual(new Float32Array([4]));
        }
    );

    test("validates the tail of large batches without caching partial series", () => {
        const data = Array.from({ length: 20000 }, () => ({ x: 1, id: 1 }));
        const mark = createMark("point", data, {
            x: createEncoder((datum) => datum.x, {
                scale: createLinearScale([0, 4]),
                channelDef: { field: "x", type: "quantitative" },
            }),
            uniqueId: createEncoder((datum) => datum.id, {
                channelDef: { field: "id" },
            }),
        });
        mark.encoders.uniqueId.branches[0].accessor.fieldBinding = {
            field: "id",
        };
        const readout = /** @type {ColumnarReadout} */ (
            mark.unitView.getDataReadout()
        );
        data.at(-1).id = 2 ** 32;
        publishRows(readout, data);
        expect(() => createWebGpuMarkConfig(mark, Rectangle.ZERO)).toThrow(
            'Channel "uniqueId" must contain u32 integers.'
        );
        data.at(-1).id = 1;
        // A field normalizer need not remove infinities.
        mark.encoders.x.branches[0].accessor.fieldBinding = {
            field: "x",
            normalize: (value) => value,
        };
        data.at(-1).x = Infinity;
        publishRows(readout, data);
        expect(() => createWebGpuMarkConfig(mark, Rectangle.ZERO)).toThrow(
            'Channel "x" contains an infinite value.'
        );
        data.at(-1).x = NaN;
        publishRows(readout, data);
        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        expect(
            /** @type {any} */ (translated.config).channels.x.data.at(-1)
        ).toBeNaN();
    });

    test("translates point semantic zoom into generic visibility predicates", () => {
        const selected = new Map();
        const data = [
            { id: 4, score: 0.25 },
            { id: 9, score: 0.75 },
        ];
        const mark = createMark("point", data, {
            uniqueId: createEncoder((datum) => datum.id),
            semanticScore: createEncoder((datum) => datum.score, {
                channelDef: { field: "score", type: "quantitative" },
            }),
            fill: createConditionalEncoder([
                {
                    accessor: createAccessor(
                        () => "red",
                        { value: "red" },
                        true
                    ),
                    predicate: {
                        selection: mockSelection("selected", true, "multi"),
                    },
                },
                {
                    accessor: createAccessor(
                        () => "black",
                        { value: "black" },
                        true
                    ),
                    predicate: {},
                },
            ]),
        });
        Object.assign(mark, {
            getSemanticThreshold: () => 0.5,
            unitView: {
                ...mark.unitView,
                paramRuntime: {
                    findValue: () => ({ type: "multi", data: selected }),
                },
            },
        });

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        const config = /** @type {any} */ (translated).config;

        expect(config.inputs.semanticScoreInput).toEqual({
            data: new Float32Array([0.25, 0.75]),
            type: "f32",
        });
        expect(config.scalarSlots.semanticThreshold).toMatchObject({
            value: 0.5,
            type: "f32",
        });
        expect(config.visibleWhen).toEqual({
            any: [
                expectedSamplingMatch("selected", "multi"),
                {
                    compare: ">=",
                    left: { input: "semanticScoreInput" },
                    right: { slot: "semanticThreshold" },
                },
            ],
        });
        /** @type {[number, number]} */
        const range = [0, 0];
        expect(translated.pointVisibility.resolveRange(range)).toBe(true);
        expect(range).toEqual([1, 2]);
        selected.set(4, data[0]);
        expect(translated.pointVisibility.resolveRange(range)).toBe(false);
        selected.clear();
        expect(translated.pointVisibility.resolveRange(range)).toBe(true);
    });

    test("omits semantic selection bypasses when unique ids are unavailable", () => {
        const mark = createMark("point", [{ score: 0.25 }], {
            semanticScore: createEncoder((datum) => datum.score),
        });
        Object.assign(mark, { getSemanticThreshold: () => 0.5 });

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        expect(/** @type {any} */ (translated).config.visibleWhen).toEqual({
            compare: ">=",
            left: { input: "semanticScoreInput" },
            right: { slot: "semanticThreshold" },
        });
    });

    test("translates every relevant selection into a semantic zoom bypass", () => {
        const mark = createMark("point", [{ id: 4, score: 0.25 }], {
            uniqueId: createEncoder((datum) => datum.id),
            semanticScore: createEncoder((datum) => datum.score),
            fill: createConditionalEncoder([
                {
                    accessor: createAccessor(
                        () => "red",
                        { value: "red" },
                        true
                    ),
                    predicate: {
                        selection: mockSelection("first", false),
                    },
                },
                {
                    accessor: createAccessor(
                        () => "blue",
                        { value: "blue" },
                        true
                    ),
                    predicate: {
                        selection: mockSelection("second", false),
                    },
                },
                {
                    accessor: createAccessor(
                        () => "black",
                        { value: "black" },
                        true
                    ),
                    predicate: {},
                },
            ]),
        });
        Object.assign(mark, {
            getSemanticThreshold: () => 0.5,
            unitView: {
                ...mark.unitView,
                paramRuntime: {
                    findValue: () => ({ type: "single", uniqueId: 4 }),
                },
            },
        });

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        expect(/** @type {any} */ (translated).config.visibleWhen.any).toEqual([
            expectedSamplingMatch("first", "single"),
            expectedSamplingMatch("second", "single"),
            {
                compare: ">=",
                left: { input: "semanticScoreInput" },
                right: { slot: "semanticThreshold" },
            },
        ]);
    });

    test("keeps unseen union members when a single-param selection overlaps", () => {
        const mark = createMark("point", [{ id: 4, score: 0.25 }], {
            uniqueId: createEncoder((datum) => datum.id),
            semanticScore: createEncoder((datum) => datum.score),
            fill: createConditionalEncoder([
                {
                    accessor: createAccessor(
                        () => "red",
                        { value: "red" },
                        true
                    ),
                    predicate: {
                        selection: mockSelection("first", false),
                    },
                },
                {
                    accessor: createAccessor(
                        () => "blue",
                        { value: "blue" },
                        true
                    ),
                    predicate: {
                        selection: mockFlatUnion(["first", "second"], false),
                    },
                },
                {
                    accessor: createAccessor(
                        () => "black",
                        { value: "black" },
                        true
                    ),
                    predicate: {},
                },
            ]),
        });
        Object.assign(mark, {
            getSemanticThreshold: () => 0.5,
            unitView: {
                ...mark.unitView,
                paramRuntime: {
                    findValue: () => ({ type: "single", uniqueId: 4 }),
                },
            },
        });

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);

        expect(/** @type {any} */ (translated).config.visibleWhen.any).toEqual([
            expectedSamplingMatch("first", "single"),
            expectedSamplingMatch("second", "single"),
            {
                compare: ">=",
                left: { input: "semanticScoreInput" },
                right: { slot: "semanticThreshold" },
            },
        ]);
    });

    test("maps sequential and threshold color encodings", () => {
        const data = [{ value: -1 }, { value: 1 }];
        const interpolator = (/** @type {number} */ t) =>
            t < 0.5 ? "purple" : "yellow";
        const sequentialMark = createMark("point", data, {
            fill: createEncoder((datum) => datum.value, {
                scale: createSequentialScale([-1, 1], interpolator),
                channelDef: {
                    field: "value",
                    type: "quantitative",
                },
            }),
        });
        const thresholdMark = createMark("point", data, {
            fill: createEncoder((datum) => datum.value, {
                scale: createThresholdScale([0], ["white", "black"]),
                channelDef: {
                    field: "value",
                    type: "quantitative",
                },
            }),
        });

        const sequential = createWebGpuMarkConfig(
            sequentialMark,
            Rectangle.ZERO
        );
        const threshold = createWebGpuMarkConfig(thresholdMark, Rectangle.ZERO);

        expect(/** @type {any} */ (sequential).config.channels.fill).toEqual({
            data: new Float32Array([-1, 1]),
            type: "f32",
            inputComponents: 1,
            scale: {
                type: "linear",
                definition: linearScaleDefinition,
                domain: [-1, 1],
                range: interpolator,
                clamp: true,
            },
        });
        expect(/** @type {any} */ (threshold).config.channels.fill).toEqual({
            data: new Float32Array([-1, 1]),
            type: "f32",
            inputComponents: 1,
            scale: {
                type: "threshold",
                definition: thresholdScaleDefinition,
                domain: [0],
                range: ["white", "black"],
            },
        });
    });

    test("preserves missing quantitative values but rejects infinities", () => {
        const data = [{ value: undefined }, { value: 1 }];
        const interpolator = (/** @type {number} */ t) =>
            t < 0.5 ? "purple" : "yellow";
        const mark = createMark("point", data, {
            y: createEncoder((datum) => datum.value, {
                scale: createLinearScale([0, 1]),
                channelDef: { field: "value", type: "quantitative" },
            }),
            fill: createEncoder((datum) => datum.value, {
                scale: createSequentialScale([0, 1], interpolator),
                channelDef: { field: "value", type: "quantitative" },
            }),
        });

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        const channels = /** @type {any} */ (translated).config.channels;
        expect(channels.y.data).toEqual(new Float32Array([Number.NaN, 1]));
        expect(channels.fill.data).toEqual(new Float32Array([Number.NaN, 1]));

        for (const value of [
            Number.POSITIVE_INFINITY,
            Number.NEGATIVE_INFINITY,
        ]) {
            data[0].value = value;
            expect(() =>
                createWebGpuMarkConfig(
                    createMark("point", data, {
                        y: createEncoder((datum) => datum.value, {
                            scale: createLinearScale([0, 1]),
                            channelDef: {
                                field: "value",
                                type: "quantitative",
                            },
                        }),
                    }),
                    Rectangle.ZERO
                )
            ).toThrow('Channel "y" contains an infinite value.');
        }
    });

    test("translates a categorical bar to the generic rect mark", () => {
        const data = [
            { category: "A", value: 28 },
            { category: "B", value: 55 },
        ];
        /** @param {number} band */
        const categorical = (band) => ({
            scale: createBandScale(["A", "B"]),
            channelDef: {
                field: "category",
                type: "nominal",
                band,
            },
        });
        const mark = createMark(
            "rect",
            data,
            {
                x: createEncoder((datum) => datum.category, categorical(0)),
                x2: createEncoder((datum) => datum.category, categorical(1)),
                y: createEncoder((datum) => datum.value, {
                    scale: createLinearScale([0, 100]),
                    channelDef: { field: "value", type: "quantitative" },
                }),
                y2: createConstantEncoder(0),
                xOffset: createConstantEncoder(0),
                x2Offset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                y2Offset: createConstantEncoder(0),
                fill: createConstantEncoder("#336699"),
                stroke: createConstantEncoder(null),
                fillOpacity: createConstantEncoder(1),
                strokeOpacity: createConstantEncoder(1),
                strokeWidth: createConstantEncoder(0),
            },
            {
                cornerRadius: 0,
                minWidth: 0.5,
                minHeight: 0.5,
                minOpacity: 1,
            }
        );

        const translated = createWebGpuMarkConfig(
            mark,
            Rectangle.create(10, 20, 100, 200)
        );
        const channels = /** @type {any} */ (translated).config.channels;

        expect(translated?.definition.type).toBe("rect");
        expect(channels.x.data).toEqual(new Uint8Array([0, 1]));
        expect(channels.x.scale.band).toBe(0);
        expect(channels.x2.scale.band).toBe(1);
        expect(channels.y.data).toEqual(new Float32Array([28, 55]));
        expect(channels.y2.value).toBe(0);
        expect(channels.y2.scale.range).toEqual([200, 0]);
        expect(channels.fill.value).toEqual([0.2, 0.4, 0.6, 1]);
        expect(channels.strokeWidth).toEqual({ value: 0 });
        expect(channels.hatchPattern).toEqual({ value: 0, type: "u32" });
    });

    test.each(["field", "expression"])(
        "prepares selected rectangle series with %s positions",
        async (position) => {
            const start = 2 ** 32 + 17;
            const { view } = await createHeadlessEngine({
                name: "selected-rectangles",
                mark: "rect",
                data: {
                    values: [
                        { start, stop: start + 10, score: 2, state: "A" },
                        {
                            start: start + 20,
                            stop: start + 30,
                            score: null,
                            state: "B",
                        },
                    ],
                },
                params: [{ name: "shift", value: 0 }],
                encoding: {
                    x: {
                        ...(position === "field"
                            ? { field: "start" }
                            : { expr: "datum.start + shift" }),
                        type: "index",
                        scale: {
                            domain: [start - 10, start + 40],
                            ...(position === "expression" && { zoom: false }),
                        },
                    },
                    x2: { field: "stop" },
                    y: {
                        field: "score",
                        type: "quantitative",
                        scale: { domain: [0, 10] },
                    },
                    y2: {
                        expr: "datum.stop - datum.start - 10 + shift",
                        type: "quantitative",
                    },
                    color: {
                        field: "state",
                        type: "nominal",
                        scale: { domain: ["A", "B"] },
                    },
                },
            });
            onTestFinished(() => view.disposeSubtree());
            const unit = /** @type {UnitView} */ (
                view
                    .getDescendants()
                    .find(
                        (candidate) => candidate.name === "selected-rectangles"
                    )
            );
            const readout = unit.getDataReadout();
            if (!(readout instanceof ColumnarReadout)) {
                throw new Error("Expected a columnar rectangle publication.");
            }
            const original = readout.snapshot;
            const [{ blocks }] = original.facets;
            // Exercise repeated selections followed by an unselected span.
            const count = position === "field" ? 10_003 : 3;
            const selection = new Uint32Array(count - 2);
            readout.install({
                status: "ready",
                snapshot: snapshot(
                    [
                        {
                            key: null,
                            blocks: [
                                {
                                    ...blocks[0],
                                    selection,
                                },
                                { ...blocks[0], selection: undefined },
                            ],
                        },
                    ],
                    original.revision + 1
                ),
            });

            const packed = getPackedMarkData(unit.mark);
            expect(packed.data).toBeInstanceOf(ColumnarMarkData);
            expect(packed.xIndexSpec !== undefined).toBe(position === "field");
            const { firstInstance, instanceCount, xIndex } = [
                ...packed.ranges.values(),
            ][0];
            expect([firstInstance, instanceCount]).toEqual([0, count]);
            expect(xIndex !== undefined).toBe(position === "field");
            const rows = Array.from(readout.getData());

            /** @param {ColumnarMarkData} data */
            const channels = (data) =>
                /** @type {any} */ (
                    createWebGpuMarkConfig(
                        unit.mark,
                        Rectangle.create(0, 0, 100, 100),
                        data
                    ).config
                ).channels;
            const materialize = vi.spyOn(blocksApi, "materializeRow");
            onTestFinished(() => materialize.mockRestore());
            const readFromBlocks = channels(packed.data);
            expect(materialize).not.toHaveBeenCalled();
            expect(readFromBlocks.x.data).toBeInstanceOf(Uint32Array);
            expect(readFromBlocks.x.data).toHaveLength(count * 2);
            const scores = new Float32Array(count).fill(2);
            scores[count - 1] = NaN;
            expect(readFromBlocks.y.data).toEqual(scores);
            expect(readFromBlocks.uniqueId.data).toEqual(
                Uint32Array.from(rows, (row) => Number(row.__uniqueId))
            );

            const previousRevision = getWebGpuMarkConfigRevision(unit.mark);
            unit.paramRuntime.setValue("shift", 4);
            await unit.paramRuntime.whenPropagated();
            expect(getWebGpuMarkConfigRevision(unit.mark)).toBeGreaterThan(
                previousRevision
            );
            expect(getPackedMarkData(unit.mark)).toBe(packed);
            materialize.mockClear();
            const updated = channels(packed.data);
            expect(materialize).not.toHaveBeenCalled();
            expect(updated.y2.data).toEqual(new Float32Array(count).fill(4));
            if (position === "expression") {
                expect(updated.x.data).not.toEqual(readFromBlocks.x.data);
            } else {
                expect(updated.x.data).toBe(readFromBlocks.x.data);
            }
        }
    );

    test("reads scoped scale expressions and reports missing static fields without records", async () => {
        const { view } = await createHeadlessEngine({
            name: "points",
            mark: { type: "point", color: "black" },
            params: [{ name: "offset", value: 3 }],
            data: {
                values: [{ pos: 2, enabled: false, score: 5 }],
            },
            encoding: {
                x: {
                    field: "pos",
                    type: "quantitative",
                    scale: { domain: [0, 10], range: [0, 20] },
                },
                size: {
                    expr: "(datum.enabled ? indexof(datum.score, 0) : 0) + scale('x', datum.pos) + offset",
                    type: "quantitative",
                    scale: null,
                },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const unit = /** @type {UnitView} */ (
            view
                .getDescendants()
                .find((candidate) => candidate.name === "points")
        );
        const readout = unit.getDataReadout();
        expect(readout).toBeInstanceOf(ColumnarReadout);
        const columnar = /** @type {ColumnarReadout} */ (readout);
        const [datum] = columnar.getData();
        const materialize = vi.spyOn(blocksApi, "materializeRow");
        onTestFinished(() => materialize.mockRestore());
        const translate = () =>
            /** @type {any} */ (
                createWebGpuMarkConfig(
                    unit.mark,
                    Rectangle.create(0, 0, 100, 100),
                    getPackedMarkData(unit.mark).data
                ).config
            );
        expect(translate().channels.size.data).toEqual(
            Float32Array.of(Number(unit.mark.encoders.size(datum)))
        );
        expect(materialize).not.toHaveBeenCalled();

        /** @param {import("../../data/dataReadout.js").Datum} next */
        const replace = (next) =>
            columnar.install({
                status: "ready",
                snapshot: snapshot(
                    [{ key: null, blocks: [packRows([datum, next])] }],
                    columnar.dataRevision + 1
                ),
            });
        const missingScore = { ...datum };
        delete missingScore.score;
        replace(missingScore);
        expect(translate).toThrow(
            'Invalid field "score". Available fields or properties: pos, enabled, __uniqueId'
        );
        const invalidScore = { ...datum, enabled: true };
        replace(invalidScore);
        let authoredError;
        try {
            unit.mark.encoders.size(invalidScore);
        } catch (error) {
            authoredError = error;
        }
        expect(authoredError).toBeInstanceOf(Error);
        expect(translate).toThrow(authoredError);
        expect(materialize).not.toHaveBeenCalled();
    });

    test("keeps clamping local to the selected axes after resizing", () => {
        for (const clamp of [false, "x", "y", true]) {
            const mark = createMark("point", [{}], {}, { clamp });
            for (const width of [100, 240]) {
                const coords = Rectangle.create(10, 20, width, 200);
                const { channels } = /** @type {any} */ (
                    createWebGpuMarkConfig(mark, coords)
                ).config;
                expect(channels.xClampRange?.value).toEqual(
                    clamp === true || clamp === "x" ? [0, width] : undefined
                );
                expect(channels.yClampRange?.value).toEqual(
                    clamp === true || clamp === "y" ? [0, 200] : undefined
                );
            }
        }
    });

    test("preserves nested rect endpoint bands", () => {
        const data = [{ group: "First" }, { group: "Second" }];
        const offsetScale = {
            ...createBandScale(["First", "Second"]),
            range: () => [0, 1],
        };
        /** @param {number} band */
        const endpoint = (band) =>
            createEncoder((datum) => datum.group, {
                scale: offsetScale,
                channelDef: {
                    field: "group",
                    type: "nominal",
                    band,
                },
            });
        const mark = createMark("rect", data, {
            x: createConstantEncoder(0),
            x2: createConstantEncoder(1),
            y: createConstantEncoder(0),
            y2: createConstantEncoder(1),
            xOffset: endpoint(0),
            x2Offset: endpoint(1),
            yOffset: createConstantEncoder(0),
            y2Offset: createConstantEncoder(0),
            fill: createConstantEncoder("black"),
            stroke: createConstantEncoder(null),
            fillOpacity: createConstantEncoder(1),
            strokeOpacity: createConstantEncoder(1),
            strokeWidth: createConstantEncoder(0),
        });

        const translated = createWebGpuMarkConfig(
            mark,
            Rectangle.create(0, 0, 100, 100)
        );
        const channels = /** @type {any} */ (translated).config.channels;

        expect(channels.xOffset.scale.band).toBe(0);
        expect(channels.x2Offset.scale.band).toBe(1);
    });

    test("keeps rectangle endpoint offsets as independently scaled channels", () => {
        const data = [
            { xOffset: -1, x2Offset: 0.5, yOffset: 0.25, y2Offset: 1 },
        ];
        const offsetScale = {
            type: "linear",
            domain: () => [0, 1],
            range: () => [0, 20],
            clamp: () => false,
        };
        const mark = createMark(
            "rect",
            data,
            {
                x: createConstantEncoder(0),
                x2: createConstantEncoder(1),
                y: createConstantEncoder(0),
                y2: createConstantEncoder(1),
                xOffset: createEncoder((datum) => datum.xOffset, {
                    scale: offsetScale,
                }),
                x2Offset: createEncoder((datum) => datum.x2Offset, {
                    scale: offsetScale,
                }),
                yOffset: createEncoder((datum) => datum.yOffset, {
                    scale: offsetScale,
                }),
                y2Offset: createEncoder((datum) => datum.y2Offset, {
                    scale: offsetScale,
                }),
                fill: createConstantEncoder("black"),
                stroke: createConstantEncoder(null),
                fillOpacity: createConstantEncoder(1),
                strokeOpacity: createConstantEncoder(1),
                strokeWidth: createConstantEncoder(0),
            },
            { cornerRadius: 0, minWidth: 0, minHeight: 0, minOpacity: 0 }
        );

        const translated = createWebGpuMarkConfig(
            mark,
            Rectangle.create(10, 20, 100, 200)
        );
        const channels = /** @type {any} */ (translated).config.channels;

        expect(channels.x.value).toBe(0);
        expect(channels.x2.value).toBe(1);
        expect(channels.x.scale.range).toEqual([0, 100]);
        expect(channels.x2.scale.range).toEqual([0, 100]);
        expect(channels.xOffset.data).toEqual(new Float32Array([-1]));
        expect(channels.x2Offset.data).toEqual(new Float32Array([0.5]));
        expect(channels.xOffset.scale.range).toEqual([0, 20]);
        expect(channels.yOffset.scale.range).toEqual([0, 20]);
    });

    test("maps independent rectangle corner radii", () => {
        const mark = createMark(
            "rect",
            [{}],
            {
                x: createConstantEncoder(0),
                x2: createConstantEncoder(1),
                y: createConstantEncoder(0),
                y2: createConstantEncoder(1),
                xOffset: createConstantEncoder(0),
                x2Offset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                y2Offset: createConstantEncoder(0),
                fill: createConstantEncoder("black"),
                stroke: createConstantEncoder(null),
                fillOpacity: createConstantEncoder(1),
                strokeOpacity: createConstantEncoder(1),
                strokeWidth: createConstantEncoder(0),
            },
            {
                cornerRadius: 4,
                cornerRadiusTopRight: 1,
                cornerRadiusBottomRight: 2,
                cornerRadiusTopLeft: 3,
                cornerRadiusBottomLeft: 4,
                minWidth: 0,
                minHeight: 0,
                minOpacity: 0,
            }
        );
        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        const channels = /** @type {any} */ (translated).config.channels;

        expect(channels.cornerRadiusTopRight).toEqual({ value: 1 });
        expect(channels.cornerRadiusBottomRight).toEqual({ value: 2 });
        expect(channels.cornerRadiusTopLeft).toEqual({ value: 3 });
        expect(channels.cornerRadiusBottomLeft).toEqual({ value: 4 });
    });

    test("keeps expression-backed rectangle edge properties updateable", () => {
        const mark = createMark(
            "rect",
            [{}],
            {
                x: createConstantEncoder(0),
                x2: createConstantEncoder(1),
                y: createConstantEncoder(0),
                y2: createConstantEncoder(1),
                xOffset: createConstantEncoder(0),
                x2Offset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                y2Offset: createConstantEncoder(0),
                fill: createConstantEncoder("black"),
                stroke: createConstantEncoder(null),
                fillOpacity: createConstantEncoder(1),
                strokeOpacity: createConstantEncoder(1),
                strokeWidth: createConstantEncoder(0),
            },
            { cornerRadius: { expr: "radius" } }
        );
        /** @type {any} */ (mark.unitView).paramRuntime.evaluateAndGet = () =>
            0;

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        const channels = /** @type {any} */ (translated).config.channels;

        expect(channels.cornerRadiusTopRight).toEqual(dynamicValue(0));
        expect(channels.cornerRadiusBottomRight).toEqual(dynamicValue(0));
        expect(channels.cornerRadiusTopLeft).toEqual(dynamicValue(0));
        expect(channels.cornerRadiusBottomLeft).toEqual(dynamicValue(0));
    });

    test.each([
        ["alphabetic", 0],
        ["baseline", 0],
        ["middle", 1],
        ["top", 2],
        ["bottom", 3],
    ])("maps the %s text baseline to renderer code %i", (baseline, code) => {
        const mark = createMark(
            "text",
            [{ label: "3.0" }],
            {
                x: createConstantEncoder(0),
                y: createConstantEncoder(0),
                text: createEncoder((datum) => datum.label),
                size: createConstantEncoder(12),
                angle: createConstantEncoder(0),
                xOffset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                fill: createConstantEncoder("black"),
                opacity: createConstantEncoder(1),
            },
            {
                align: "left",
                baseline,
                font: "sans-serif",
                fontStyle: "normal",
                fontWeight: 400,
                paddingX: 0,
                paddingY: 0,
                flushX: false,
                flushY: false,
                squeeze: false,
            }
        );

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);

        expect(
            /** @type {any} */ (translated).config.channels.baseline
        ).toEqual({ value: code, type: "u32" });
    });

    test("reports invalid direct colors with view context", () => {
        const mark = createMark("point", [{ color: "invalid" }], {
            fill: createEncoder((datum) => datum.color, {
                scale: scaleNull(),
                channelDef: { field: "color", type: "nominal", scale: null },
            }),
        });

        expect(() => createWebGpuMarkConfig(mark, Rectangle.ZERO)).toThrow(
            "Invalid color: invalid Mark: point. View: root/plot"
        );
    });

    test("reuses field-backed columns across scale-only updates", () => {
        const data = [
            { x: 1, y: 2 },
            { x: 3, y: 4 },
        ];
        const x = vi.fn((datum) => datum.x);
        const y = vi.fn((datum) => datum.y);
        const mark = createMark("point", data, {
            x: createEncoder(x, {
                scale: createLinearScale([0, 4]),
                channelDef: { field: "x", type: "quantitative" },
            }),
            y: createEncoder(y, {
                scale: createLinearScale([0, 4]),
                channelDef: { field: "y", type: "quantitative" },
            }),
        });
        const first = createWebGpuMarkConfig(
            mark,
            Rectangle.create(0, 0, 100, 100)
        );
        const second = createWebGpuMarkConfig(
            mark,
            Rectangle.create(10, 0, 100, 100)
        );
        if (!first || !second) {
            throw new Error("Expected translated point marks.");
        }

        const firstChannels = /** @type {any} */ (first.config).channels;
        const secondChannels = /** @type {any} */ (second.config).channels;
        expect(secondChannels.x.data).toBe(firstChannels.x.data);
        expect(secondChannels.y.data).toBe(firstChannels.y.data);
        expect(secondChannels.x.scale.range).toEqual([0, 100]);
        expect(x).toHaveBeenCalledTimes(data.length);
        expect(y).toHaveBeenCalledTimes(data.length);
    });

    test("packs a selection-driven color field with a disabled scale", () => {
        const data = [{ color: "#12345680" }, { color: "blue" }, {}];
        const mark = createMark("point", data, {
            fill: createConditionalEncoder([
                {
                    accessor: createAccessor(
                        /** @param {{color: string}} datum */
                        (datum) => datum.color,
                        { field: "color", type: "nominal", scale: null }
                    ),
                    predicate: {
                        selection: mockSelection("chosen", false),
                    },
                },
                {
                    accessor: createAccessor(
                        () => "black",
                        { value: "black" },
                        true
                    ),
                    predicate: {},
                },
            ]),
        });
        mark.encoders.fill.scale = /** @type {any} */ (scaleNull());
        /** @type {any} */ (mark.unitView).paramRuntime = {
            findValue: () => ({ type: "single", uniqueId: 1 }),
        };

        const translated = createWebGpuMarkConfig(
            mark,
            /** @type {any} */ Rectangle.create(0, 0, 100, 100)
        );
        const fill = /** @type {any} */ (translated).config.channels.fill;

        expect(fill.value).toEqual([0, 0, 0, 1]);
        expect(fill.conditions).toEqual([
            {
                when: {
                    selection: "chosen",
                    type: "single",
                    empty: false,
                },
                channel: {
                    data: new Uint32Array([0x80563412, 0xffff0000, 0]),
                    type: "u32",
                    scale: rgba8Unorm,
                },
            },
        ]);
        expect(getWebGpuMarkResourceRevision(mark)).toBe(0);
    });

    test("translates a selection union with a shared empty policy", () => {
        const mark = createMark("point", [{ color: "red" }], {
            fill: createConditionalEncoder([
                {
                    accessor: createAccessor(
                        /** @param {{color: string}} datum */
                        (datum) => datum.color,
                        { field: "color" }
                    ),
                    predicate: {
                        selection: mockFlatUnion(["first", "second"], true),
                    },
                },
                {
                    accessor: createAccessor(
                        () => "black",
                        { value: "black" },
                        true
                    ),
                    predicate: {},
                },
            ]),
        });
        /** @type {any} */ (mark.unitView).paramRuntime = {
            findValue: () => ({ type: "single", uniqueId: 1 }),
        };

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);

        expect(
            /** @type {any} */ (translated).config.channels.fill.conditions[0]
                .when
        ).toEqual({
            any: [
                ...["first", "second"].map((selection) => ({
                    all: [
                        { selection, type: "single", empty: true },
                        { selectionActive: { selection, type: "single" } },
                    ],
                })),
                {
                    not: {
                        any: ["first", "second"].map((selection) => ({
                            selectionActive: { selection, type: "single" },
                        })),
                    },
                },
            ],
        });
    });

    test("translates an interval condition on a numeric channel", () => {
        const data = [{ x: 1 }, { x: 2 }];
        const mark = createMark("point", data, {
            x: createConditionalEncoder([
                {
                    accessor: createAccessor(
                        /** @param {{x: number}} datum */
                        (datum) => datum.x,
                        {
                            field: "x",
                        }
                    ),
                    predicate: {
                        selection: mockSelection("brush", true, "interval", [
                            { component: "x", input: "x" },
                            { component: "y", input: "y" },
                        ]),
                    },
                },
                {
                    accessor: createAccessor(() => 0.5, { value: 0.5 }, true),
                    predicate: {},
                },
            ]),
        });
        /** @type {any} */ (mark.unitView).paramRuntime = {
            findValue: () => ({
                type: "interval",
                intervals: { x: [1, 2], y: [3, 4] },
            }),
        };

        const translated = createWebGpuMarkConfig(
            mark,
            /** @type {any} */ Rectangle.create(0, 0, 100, 100)
        );
        const x = /** @type {any} */ (translated).config.channels.x;

        expect(x.conditions[0].when).toEqual({
            selection: "brush",
            type: "interval",
            projections: [
                { component: "x", input: "x" },
                { component: "y", input: "y" },
            ],
            empty: true,
        });
        expect(x.conditions[0].channel.data).toEqual(new Float32Array([1, 2]));
    });

    test.each(["x", "y"])("translates a %s-only interval target", (channel) => {
        const mark = createMark("point", [{ x: 1, y: 2 }], {
            [channel]: createConditionalEncoder([
                {
                    accessor: createAccessor(
                        /** @param {Record<string, number>} datum */
                        (datum) => datum[channel],
                        { field: channel }
                    ),
                    predicate: {
                        selection: mockSelection("brush", false, "interval", [
                            { component: channel, input: channel },
                        ]),
                    },
                },
                {
                    accessor: createAccessor(() => 0.5, { value: 0.5 }, true),
                    predicate: {},
                },
            ]),
        });
        /** @type {any} */ (mark.unitView).paramRuntime = {
            findValue: () => ({
                type: "interval",
                intervals: { [channel]: [0, 3] },
            }),
        };

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);

        expect(
            /** @type {any} */ (translated).config.channels[channel]
                .conditions[0].when.projections
        ).toEqual([{ component: channel, input: channel }]);
    });

    test("translates ranged hit testing and independent interval projections", () => {
        const mark = createMark(
            "rect",
            [{ x: 1, x2: 3, y: 1, y2: 3, color: "red" }],
            {
                x: createEncoder((datum) => datum.x),
                x2: createEncoder((datum) => datum.x2),
                y: createEncoder((datum) => datum.y),
                y2: createEncoder((datum) => datum.y2),
                xOffset: createConstantEncoder(0),
                x2Offset: createConstantEncoder(0),
                yOffset: createConstantEncoder(0),
                y2Offset: createConstantEncoder(0),
                fill: createConditionalEncoder([
                    {
                        accessor: createAccessor(
                            /** @param {{color: string}} datum */
                            (datum) => datum.color,
                            { field: "color" }
                        ),
                        predicate: {
                            selection: mockSelection(
                                "brush",
                                true,
                                "interval",
                                [
                                    {
                                        component: "x",
                                        input: "x",
                                        secondaryInput: "x2",
                                        hitTest: "intersects",
                                    },
                                ]
                            ),
                        },
                    },
                    {
                        accessor: createAccessor(
                            () => "blue",
                            { value: "blue" },
                            true
                        ),
                        predicate: {
                            selection: mockSelection(
                                "brush",
                                false,
                                "interval",
                                [{ component: "x", input: "x2" }]
                            ),
                        },
                    },
                    {
                        accessor: createAccessor(
                            () => "gray",
                            { value: "gray" },
                            true
                        ),
                        predicate: {},
                    },
                ]),
                stroke: createConstantEncoder(null),
                fillOpacity: createConstantEncoder(1),
                strokeOpacity: createConstantEncoder(1),
                strokeWidth: createConstantEncoder(0),
            },
            { cornerRadius: 0, minWidth: 0, minHeight: 0, minOpacity: 1 }
        );
        /** @type {any} */ (mark.unitView).paramRuntime = {
            findValue: () => ({
                type: "interval",
                intervals: { x: [1, 2] },
            }),
        };

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);

        expect(
            /** @type {any} */ (translated).config.channels.fill.conditions[0]
                .when.projections
        ).toEqual([
            {
                component: "x",
                input: "x",
                secondaryInput: "x2",
                hitTest: "intersects",
            },
        ]);
        expect(
            /** @type {any} */ (translated).config.channels.fill.conditions[1]
                .when.projections
        ).toEqual([{ component: "x", input: "x2" }]);
    });

    test("translates a two-component interval target", () => {
        const mark = createMark("point", [{ x: 1, color: "red" }], {
            x: createEncoder((datum) => datum.x, {
                scale: {
                    type: "index",
                    domain: () => [0, 2 ** 32 + 1],
                    paddingInner: () => 0,
                    paddingOuter: () => 0,
                    align: () => 0.5,
                },
            }),
            fill: createConditionalEncoder([
                {
                    accessor: createAccessor(
                        /** @param {{color: string}} datum */
                        (datum) => datum.color,
                        { field: "color" }
                    ),
                    predicate: {
                        selection: mockSelection("brush", true, "interval"),
                    },
                },
                {
                    accessor: createAccessor(
                        () => "gray",
                        { value: "gray" },
                        true
                    ),
                    predicate: {},
                },
            ]),
        });
        /** @type {any} */ (mark.unitView).paramRuntime = {
            findValue: () => ({
                type: "interval",
                intervals: { x: [1, 2] },
            }),
        };

        const translated = createWebGpuMarkConfig(mark, Rectangle.ZERO);
        const config = /** @type {any} */ (translated).config;
        expect(config.channels.x.inputComponents).toBe(2);
        expect(config.channels.fill.conditions[0].when.projections).toEqual([
            {
                component: "x",
                input: "x",
                secondaryInput: undefined,
                hitTest: undefined,
            },
        ]);
    });
});

/** @param {ColumnarReadout} readout @param {import("../../data/dataReadout.js").Datum[]} rows */
function publishRows(readout, rows) {
    readout.install({
        status: "ready",
        snapshot: snapshot(
            [{ key: null, blocks: [packRows(rows)] }],
            readout.dataRevision + 1
        ),
    });
}

/**
 * @param {string} type
 * @param {import("../../data/dataReadout.js").Datum[]} data
 * @param {Record<string, any>} encoders
 * @param {Record<string, any>} [properties]
 */
function createMark(type, data, encoders, properties = {}) {
    const defaultEncoders =
        type == "point"
            ? {
                  x: createConstantEncoder(0),
                  y: createConstantEncoder(0),
                  size: createConstantEncoder(64),
                  shape: createConstantEncoder("circle"),
                  strokeWidth: createConstantEncoder(0),
                  xOffset: createConstantEncoder(0),
                  yOffset: createConstantEncoder(0),
                  fill: createConstantEncoder("black"),
                  stroke: createConstantEncoder(null),
                  fillOpacity: createConstantEncoder(1),
                  strokeOpacity: createConstantEncoder(1),
                  angle: createConstantEncoder(0),
              }
            : type == "rule"
              ? {
                    fillOpacity: createConstantEncoder(1),
                    stroke: createConstantEncoder(null),
                    strokeWidth: createConstantEncoder(0),
                    strokeOpacity: createConstantEncoder(1),
                }
              : type == "text"
                ? { fillOpacity: createConstantEncoder(1) }
                : {};
    const readout = new ColumnarReadout();
    publishRows(readout, data);
    /** @type {Record<"configuration" | "resources", number>} */
    const revisions = { configuration: 0, resources: 0 };
    return /** @type {import("../../marks/mark.js").default} */ (
        /** @type {unknown} */ ({
            nonvisualInputs: new Set(),
            encoders: { ...defaultEncoders, ...encoders },
            properties: {
                minWidth: 0,
                minHeight: 0,
                minOpacity: 0,
                minLength: 0,
                strokeDashOffset: 0,
                cornerRadius: 0,
                dx: 0,
                dy: 0,
                fillGradientStrength: 0,
                inwardStroke: false,
                ...properties,
            },
            getType: () => type,
            initializeRenderingRevisions: vi.fn(),
            /**
             * @this {import("../../marks/mark.js").default}
             * @param {import("../../spec/parameter.js").ExprRef} expression
             */
            getRenderingExpression(expression) {
                return () =>
                    this.unitView.paramRuntime.evaluateAndGet(expression);
            },
            getRenderingRevision: (
                /** @type {"configuration" | "resources"} */ kind
            ) => revisions[kind],
            advanceRenderingRevision: (
                /** @type {"configuration" | "resources"} */ kind
            ) => revisions[kind]++,
            defaultHitTestMode: "intersects",
            unitView: {
                getDataReadout: () => readout,
                getEncodingScaleResolution: (/** @type {string} */ channel) => {
                    const scale =
                        encoders[channel]?.scale ??
                        encoders[channel + "2"]?.scale;
                    return scale
                        ? {
                              getScale: () => scale,
                              getDomainRef: () => ({
                                  get: () => scale.domain().slice(),
                              }),
                              getMappingRef: () => ({
                                  get: () => ({
                                      viewport:
                                          "viewport" in scale
                                              ? scale.viewport()
                                              : null,
                                  }),
                              }),
                          }
                        : undefined;
                },
                getPathString: () => "root/plot",
                paramRuntime: {
                    watchExpression: vi.fn(),
                    getSpecLocation: /** @returns {undefined} */ () =>
                        undefined,
                },
                registerDisposer: vi.fn(),
                context: {
                    animator: { requestRender: vi.fn() },
                    textMetrics: {
                        getPreparedFont: () => ({ getGlyph() {} }),
                    },
                },
            },
        })
    );
}

/**
 * @param {(datum: any) => any} accessor
 * @param {{scale?: any, channelDef?: any}} [options]
 */
function createEncoder(accessor, options = {}) {
    const channelDef = options.channelDef ?? {};
    Object.assign(accessor, { channelDef });
    return /** @type {import("../../types/encoder.js").Encoder} */ (
        /** @type {unknown} */ (
            Object.assign(vi.fn(accessor), {
                constant: false,
                scale: options.scale,
                branches: [{ accessor, predicate: () => true }],
                channelDef,
            })
        )
    );
}

/** @param {any} value */
function createConstantEncoder(value) {
    const accessor = () => value;
    return /** @type {import("../../types/encoder.js").Encoder} */ (
        /** @type {unknown} */ (
            Object.assign(vi.fn(accessor), {
                constant: true,
                branches: [{ accessor, predicate: () => true }],
                channelDef: { value },
            })
        )
    );
}

/**
 * @param {number | number[]} value
 * @param {import("@genome-spy/webgpu-renderer").ScalarType} [type]
 */
function dynamicValue(value, type) {
    return { value, ...(type ? { type } : {}), dynamic: true };
}

/**
 * @param {{accessor: Function, predicate: any}[]} branches
 */
function createConditionalEncoder(branches) {
    const fallbackAccessor = /** @type {any} */ (branches.at(-1).accessor);
    return /** @type {import("../../types/encoder.js").Encoder} */ (
        /** @type {unknown} */ (
            Object.assign(vi.fn(), {
                constant: false,
                branches,
                channelDef: fallbackAccessor.channelDef,
            })
        )
    );
}

/**
 * @param {Function} fn
 * @param {any} channelDef
 * @param {boolean} [constant]
 */
function createAccessor(fn, channelDef, constant = false) {
    return Object.assign(fn, { channelDef, constant });
}

/** @param {[number, number]} domain @param {boolean} [reverse] */
function createLinearScale(domain, reverse = false) {
    return {
        type: "linear",
        domain: () => domain,
        clamp: () => false,
        props: { reverse },
    };
}

/** @param {string[]} domain @param {boolean} [reverse] */
function createBandScale(domain, reverse = false) {
    return {
        type: "band",
        viewport: /** @returns {null} */ () => null,
        domain: () => domain,
        range: () => (reverse ? [1, 0] : [0, 1]),
        props: {
            reverse,
            domainIndexer: createCategoryIndexer(domain),
        },
        paddingInner: () => 0.2,
        paddingOuter: () => 0.1,
        align: () => 0.5,
    };
}

/** @param {string[]} domain */
function createCategoryIndexer(domain) {
    const ids = new Map(domain.map((value, index) => [value, index]));
    /** @param {string} value */
    return (value) => ids.get(value);
}

/** @param {[number, number]} domain */
function createIndexScale(domain) {
    return {
        type: "index",
        domain: () => domain,
        paddingInner: () => 0.2,
        paddingOuter: () => 0.1,
        align: () => 0.5,
    };
}

/**
 * @param {[number, number]} domain
 * @param {(t: number) => string} interpolator
 */
function createSequentialScale(domain, interpolator) {
    return {
        type: "sequential-linear",
        domain: () => domain,
        interpolator: () => interpolator,
        clamp: () => true,
    };
}

/**
 * @param {number[]} domain
 * @param {string[]} range
 */
function createThresholdScale(domain, range) {
    return {
        type: "threshold",
        domain: () => domain,
        range: () => range,
    };
}

test.each(["band", "index"])(
    "retained %s scale padding follows Core without rebuilding columns",
    (type) => {
        const scale =
            type === "band"
                ? createBandScale(["A", "B"])
                : createIndexScale([0, 2]);
        const data = [{ x: type === "band" ? "A" : 0 }];
        const mark = createMark("rect", data, {
            y: createConstantEncoder(0),
            y2: createConstantEncoder(1),
            xOffset: createConstantEncoder(0),
            x2Offset: createConstantEncoder(0),
            yOffset: createConstantEncoder(0),
            y2Offset: createConstantEncoder(0),
            fill: createConstantEncoder("black"),
            stroke: createConstantEncoder(null),
            fillOpacity: createConstantEncoder(1),
            strokeOpacity: createConstantEncoder(1),
            strokeWidth: createConstantEncoder(0),
            x: createEncoder((datum) => datum.x, {
                scale,
                channelDef: {
                    field: "x",
                    type: type === "band" ? "nominal" : "index",
                    band: 0,
                },
            }),
            x2: createEncoder((datum) => datum.x, {
                scale,
                channelDef: {
                    field: "x",
                    type: type === "band" ? "nominal" : "index",
                    band: 1,
                },
            }),
        });
        const config = /** @type {any} */ (
            createWebGpuMarkConfig(mark, Rectangle.create(0, 0, 700, 70))
        ).config;
        const column = config.channels.x.data;
        expect(config.channels.x.scale.paddingInner).toBe(0.2);
        scale.paddingInner = () => 0.4;
        scale.paddingOuter = () => 0.2;
        for (const channel of [config.channels.x, config.channels.x2]) {
            expect(channel.scale.paddingInner).toBe(0.4);
            expect(channel.scale.paddingOuter).toBe(0.2);
        }
        expect(config.channels.x.data).toBe(column);
    }
);
