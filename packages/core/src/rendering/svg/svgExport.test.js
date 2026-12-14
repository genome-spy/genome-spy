// @vitest-environment jsdom

import { describe, expect, test, vi } from "vitest";
import { createLayoutResult } from "../../view/layout/layoutResult.js";
import Rectangle from "../../view/layout/rectangle.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import * as facetRows from "../facetRows.js";
import { RasterizationUnavailableError } from "../rasterization.js";
import { analyzeSvgExport, createSvg, createSvgExport } from "./index.js";
import { createEmbedParamNamespace } from "../../paramRuntime/embedParamApi.js";
import {
    createIntervalSelection,
    createMultiPointSelection,
} from "../../selection/selection.js";

const { rasterizeSvgRuns } = vi.hoisted(() => ({
    rasterizeSvgRuns: vi.fn(
        (
            /** @type {{runs: import("./svgViewRenderingContext.js").SvgRasterRun[]}} */ options
        ) => {
            for (const run of options.runs) {
                const image = /** @type {SVGImageElement} */ (run.image);
                image.setAttribute("href", "data:image/png;base64,stub");
            }
        }
    ),
}));

describe("SVG export", () => {
    test("adjacent rotated raster tracks have separate physical crops", async () => {
        const { view } = await createHeadlessEngine({
            templates: { track: { ...rasterLayer(), height: 20 } },
            spacing: 10,
            hconcat: [
                { import: { template: "track", transpose: true } },
                { import: { template: "track", transpose: true } },
            ],
        });
        const { svg } = await createSvgExport({
            viewRoot: view,
            logicalWidth: 50,
            logicalHeight: 160,
            background: null,
            rasterizeSvgRuns: async (options) => {
                expect(options.runs.map((run) => run.bounds)).toEqual([
                    { x1: 0, x2: 20, y1: 0, y2: 160 },
                    { x1: 30, x2: 50, y1: 0, y2: 160 },
                ]);
                rasterizeSvgRuns(options);
            },
        });
        expect(svg.querySelectorAll("image")).toHaveLength(2);
    });

    test("fades nested mixed-mark views without changing encoded paint opacity", async () => {
        const { view } = await createHeadlessEngine({
            name: "outer",
            params: [{ name: "fade", value: 0.5 }],
            opacity: { expr: "fade" },
            layer: [
                {
                    name: "inner",
                    opacity: 0.25,
                    data: { values: [{ alpha: 0.4 }] },
                    layer: [
                        {
                            mark: {
                                type: "point",
                                opacity: 0.6,
                                fill: "red",
                                stroke: "blue",
                                strokeWidth: 4,
                            },
                            encoding: {
                                x: { value: 0.5 },
                                y: { value: 0.5 },
                                fillOpacity: {
                                    field: "alpha",
                                    type: "quantitative",
                                    scale: null,
                                },
                                strokeOpacity: { value: 0.8 },
                            },
                        },
                        {
                            mark: "rect",
                            encoding: {
                                fill: { value: "black" },
                                x: { value: 0.2 },
                                x2: { value: 0.8 },
                            },
                        },
                    ],
                },
            ],
        });
        try {
            const render = () =>
                createSvg({
                    viewRoot: view,
                    logicalWidth: 100,
                    logicalHeight: 100,
                }).svg;
            const svg = render();
            expect(
                svg.querySelector('[data-name="outer"]').getAttribute("opacity")
            ).toBe("0.5");
            expect(
                svg.querySelector('[data-name="inner"]').getAttribute("opacity")
            ).toBe("0.25");
            const point = svg.querySelector('[data-mark-type="point"]');
            expect(
                point.querySelector("circle").getAttribute("fill-opacity")
            ).toBe("0.4");
            expect(point.getAttribute("stroke-opacity")).toBe("0.8");
            const paints = Array.from(
                svg.querySelectorAll("[data-mark-type]"),
                (node) => node.outerHTML
            );
            const params = createEmbedParamNamespace(view);
            params.get("fade").setValue(1);
            await view.paramRuntime.whenPropagated();
            expect(
                Array.from(
                    render().querySelectorAll("[data-mark-type]"),
                    (node) => node.outerHTML
                )
            ).toEqual(paints);
            params.get("fade").setValue(0);
            await view.paramRuntime.whenPropagated();
            const hidden = render();
            expect(
                hidden
                    .querySelector('[data-name="outer"]')
                    .getAttribute("opacity")
            ).toBe("0");
            expect(hidden.querySelector("[data-mark-type]")).toBeNull();
        } finally {
            view.disposeSubtree();
        }
    });

    test("analyzes visible layers without emitting mark elements", async () => {
        const { view } = await createHeadlessEngine(
            /** @type {import("../../spec/root.js").RootSpec} */ ({
                layer: [
                    {
                        name: "points",
                        title: "Point observations",
                        data: { values: [{}, {}] },
                        mark: "point",
                        encoding: {
                            x: { value: 0.5 },
                            y: { value: 0.5 },
                            size: { value: 100 },
                            fill: { value: "black" },
                        },
                    },
                    {
                        name: "empty-points",
                        data: { values: [] },
                        mark: "point",
                        encoding: {
                            x: { value: 0.5 },
                            y: { value: 0.5 },
                            size: { value: 100 },
                            fill: { value: "black" },
                        },
                    },
                ],
            })
        );

        const analysis = await analyzeSvgExport({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
        });

        const pointLayer = analysis.layers.find(
            (layer) => layer.viewName == "points"
        );
        expect(pointLayer).toEqual(
            expect.objectContaining({
                viewName: "points",
                viewTitle: "Point observations",
                markType: "point",
                instanceCount: 2,
            })
        );
        expect(pointLayer.viewPath).toContain("points");
        expect(analysis.layers).not.toContainEqual(
            expect.objectContaining({ viewName: "empty-points" })
        );
    });

    test("counts dense rectangles for preview and export without retaining facet rows", async () => {
        const { view } = await createHeadlessEngine({
            name: "rectangles",
            data: {
                values: Array.from({ length: 10_000 }, (_, i) => ({
                    x: i % 2 === 0 ? 0.25 : 2,
                    x2: i % 2 === 0 ? 0.75 : 3,
                })),
            },
            mark: "rect",
            encoding: {
                x: { field: "x", type: "quantitative", scale: null },
                x2: { field: "x2" },
                y: { value: 0.25 },
                y2: { value: 0.75 },
                fill: { value: "black" },
            },
        });
        // Preparing an indexed facet here would retain every input row for
        // the life of the publication, even though the layer is rasterized.
        const materialize = vi.spyOn(facetRows, "getFacetRowArray");
        try {
            const options = {
                viewRoot: view,
                logicalWidth: 100,
                logicalHeight: 100,
            };
            const analysis = await analyzeSvgExport(options);
            expect(analysis.layers).toContainEqual(
                expect.objectContaining({
                    viewName: "rectangles",
                    instanceCount: 5_000,
                })
            );
            const { rasterized } = await createSvgExport({
                ...options,
                rasterizeSvgRuns,
                rasterization: { maxVectorInstances: 1_000 },
            });
            expect(rasterized[0].targets).toEqual([
                { markType: "rect", instanceCount: 5_000 },
            ]);
            expect(materialize).not.toHaveBeenCalled();
        } finally {
            materialize.mockRestore();
            view.disposeSubtree();
        }
    });

    test("embeds raster layers in paint order without a vector threshold", async () => {
        const { view } = await createHeadlessEngine({
            layer: [
                rasterLayer(),
                {
                    data: { values: [{}] },
                    mark: { type: "rule", color: "black" },
                    encoding: { x: { value: 0.5 } },
                },
                rasterLayer(),
            ],
        });
        const options = {
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
        };

        const analysis = await analyzeSvgExport(options);
        expect(
            analysis.layers.filter((layer) => layer.requiresRasterization)
        ).toEqual([
            expect.objectContaining({ markType: "raster", instanceCount: 1 }),
            expect.objectContaining({ markType: "raster", instanceCount: 1 }),
        ]);

        const { svg, rasterized } = await createSvgExport({
            ...options,
            rasterizeSvgRuns,
        });
        expect(
            Array.from(
                svg.querySelectorAll(
                    "[data-rasterized], [data-mark-type=rule]"
                ),
                (node) =>
                    node.hasAttribute("data-rasterized") ? "image" : "rule"
            )
        ).toEqual(["image", "rule", "image"]);
        expect(rasterized).toEqual(
            Array.from({ length: 2 }, () => ({
                targets: [{ markType: "raster", instanceCount: 1 }],
                reason: "raster-mark",
                pixelRatio: 2,
            }))
        );
    });

    test("keeps hybrid raster coordinates after the screen scrolls", async () => {
        const { view } = await createHeadlessEngine({
            spacing: 0,
            data: { values: [{}, {}] },
            vconcat: [
                {
                    name: "scroll",
                    viewportHeight: 75,
                    width: 100,
                    height: 300,
                    mark: "point",
                    encoding: {
                        x: { value: 0.5 },
                        y: { value: 0.8 },
                        fill: { value: "black" },
                    },
                },
            ],
        });
        const screen = Rectangle.create(0, 0, 100, 75);
        createLayoutResult(view, screen);
        const bar =
            /** @type {import("../../view/gridView/scrollbar.js").default} */ (
                view
                    .getDescendants()
                    .find((v) => v.name === "scrollbar-vertical")
            );
        bar.setViewportOffset(30);
        const screenY = bar.dataParent.layoutCoords.snapshot().y;
        const arrange = vi.spyOn(view, "arrange");

        await createSvgExport({
            viewRoot: view,
            logicalWidth: 120,
            logicalHeight: 160,
            rasterization: { maxVectorInstances: 0, pixelRatio: 1.25 },
            beginExportLayout: () => {
                const restore = bar.preservePresentation();
                return {
                    restore: () => {
                        restore();
                        createLayoutResult(view, screen);
                    },
                };
            },
            rasterizeSvgRuns: async (options) => {
                const occurrence = () =>
                    options.layoutResult
                        .getMarkOccurrences(
                            (mark) => mark.unitView === bar.dataParent
                        )
                        .values()
                        .next().value[0];
                const prepared = occurrence().coords;
                expect(arrange).toHaveBeenCalledOnce();
                expect(prepared.y).toBe(-30);
                expect(options.pixelRatio).toBe(1.25);

                // The live host has restored its arrangement before readback.
                await Promise.resolve();
                expect(view.layoutCoords.width).toBe(100);
                bar.setViewportOffset(55);
                expect(bar.dataParent.layoutCoords.snapshot().y).toBe(
                    screenY - 25
                );
                expect(occurrence().coords.y).toBe(prepared.y);
                rasterizeSvgRuns(options);
            },
        });
        expect(arrange).toHaveBeenCalledTimes(2);
        expect(bar.viewportOffset).toBe(55);
    });

    test("reports a mixed run as required and rejects it when rasterization is unavailable", async () => {
        const { view } = await createHeadlessEngine({
            layer: [
                rasterLayer(),
                {
                    data: { values: [{}, {}] },
                    mark: "point",
                    encoding: {
                        x: { value: 0.5 },
                        y: { value: 0.5 },
                        fill: { value: "black" },
                    },
                },
            ],
        });

        const options = {
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            rasterization: { maxVectorInstances: 1 },
        };
        const { rasterized } = await createSvgExport({
            ...options,
            rasterizeSvgRuns,
        });
        expect(rasterized).toEqual([
            {
                targets: [
                    { markType: "raster", instanceCount: 1 },
                    { markType: "point", instanceCount: 2 },
                ],
                reason: "raster-mark",
                maxVectorInstances: 1,
                pixelRatio: 2,
            },
        ]);
        await expect(
            createSvgExport({
                ...options,
                rasterizeSvgRuns: () => {
                    throw new RasterizationUnavailableError("No Canvas2D");
                },
            })
        ).rejects.toThrow(
            "requires a raster rendering backend for raster marks"
        );
    });

    test("falls back to vectors when no rasterizer is available", async () => {
        const { view } = await createHeadlessEngine({
            layer: [
                // The tile touches the viewport edge and covers no visible area.
                rasterLayer(-1),
                {
                    data: { values: [{}, {}] },
                    mark: "point",
                    encoding: {
                        x: { value: 0.5 },
                        y: { value: 0.5 },
                        size: { value: 100 },
                        fill: { value: "black" },
                    },
                },
            ],
        });
        const { svg, warnings, rasterized } = await createSvgExport({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
            rasterization: { maxVectorInstances: 1 },
        });

        expect(svg.querySelectorAll("circle")).toHaveLength(2);
        expect(svg.querySelector("image")).toBeNull();
        expect(warnings).toContainEqual(
            expect.stringContaining("no raster rendering backend")
        );
        expect(rasterized).toEqual([]);
    });

    test("falls back to vectors when rasterizer initialization is unavailable", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}, {}] },
            mark: "point",
            encoding: {
                x: { value: 0.5 },
                y: { value: 0.5 },
                size: { value: 100 },
                fill: { value: "black" },
            },
        });

        const result = await createSvgExport({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            rasterization: { maxVectorInstances: 1 },
            rasterizeSvgRuns: () => {
                throw new RasterizationUnavailableError("No Canvas2D");
            },
        });

        expect(result.svg.querySelectorAll("circle")).toHaveLength(2);
        expect(result.svg.querySelector("image")).toBeNull();
        expect(result.warnings).toHaveLength(1);
        expect(result.rasterized).toEqual([]);
    });

    test("rasterizes adjacent over-threshold layers as one run", async () => {
        const { view } = await createHeadlessEngine(
            /** @type {import("../../spec/root.js").RootSpec} */ ({
                layer: ["point", "rect"].map((mark) => ({
                    data: { values: [{}, {}] },
                    mark,
                    encoding: {
                        x: { value: 0.25 },
                        x2: { value: 0.75 },
                        y: { value: 0.25 },
                        y2: { value: 0.75 },
                        fill: { value: "black" },
                    },
                })),
            })
        );

        const result = await createSvgExport({
            viewRoot: view,
            rasterizeSvgRuns,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
            rasterization: { maxVectorInstances: 1, pixelRatio: 3 },
        });

        expect(result.svg.querySelectorAll("image")).toHaveLength(1);
        expect(result.svg.querySelector("image").getAttribute("href")).toBe(
            "data:image/png;base64,stub"
        );
        expect(result.rasterized).toEqual([
            {
                targets: [
                    { markType: "point", instanceCount: 2 },
                    { markType: "rect", instanceCount: 2 },
                ],
                reason: "instance-threshold",
                maxVectorInstances: 1,
                pixelRatio: 3,
            },
        ]);
        expect(rasterizeSvgRuns).toHaveBeenCalledOnce();
    });

    test("propagates errors after raster rendering starts", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}, {}] },
            mark: "point",
            encoding: {
                x: { value: 0.5 },
                y: { value: 0.5 },
                size: { value: 100 },
                fill: { value: "black" },
            },
        });
        const failure = new Error("paint failed");

        await expect(
            createSvgExport({
                viewRoot: view,
                logicalWidth: 100,
                logicalHeight: 100,
                rasterization: { maxVectorInstances: 1 },
                rasterizeSvgRuns: () => {
                    throw failure;
                },
            })
        ).rejects.toBe(failure);
    });

    test("emits scaled rule and plain text elements", async () => {
        const { view } = await createHeadlessEngine({
            data: {
                values: [{ start: 2, end: 8, y: 0.25, label: "Range" }],
            },
            layer: [
                {
                    mark: {
                        type: "rule",
                        strokeCap: "square",
                        strokeDash: [2, 3],
                    },
                    encoding: {
                        x: {
                            field: "start",
                            type: "quantitative",
                            scale: { domain: [0, 10] },
                        },
                        x2: { field: "end" },
                        y: {
                            field: "y",
                            type: "quantitative",
                            scale: { domain: [0, 1] },
                        },
                        y2: { field: "y" },
                        color: { value: "#123456" },
                        size: { value: 2 },
                    },
                },
                {
                    mark: { type: "text", dx: 3, dy: -2 },
                    encoding: {
                        x: {
                            field: "end",
                            type: "quantitative",
                            scale: { domain: [0, 10] },
                        },
                        y: {
                            field: "y",
                            type: "quantitative",
                            scale: { domain: [0, 1] },
                        },
                        text: { field: "label" },
                        size: { value: 12 },
                        color: { value: "#654321" },
                    },
                },
            ],
        });

        const { svg, warnings } = createSvg({
            viewRoot: view,
            logicalWidth: 200,
            logicalHeight: 100,
            background: null,
        });
        const line = svg.querySelector("line");
        const text = svg.querySelector("text");
        const ruleGroup = line.closest('[data-mark-type="rule"]');
        const textGroup = text.closest('[data-mark-type="text"]');

        expect(line?.getAttribute("x1")).toBe("40");
        expect(line?.getAttribute("x2")).toBe("160");
        expect(line?.getAttribute("y1")).toBe("75");
        expect(line?.hasAttribute("stroke")).toBe(false);
        expect(ruleGroup?.getAttribute("stroke")).toBe("#123456");
        expect(ruleGroup?.getAttribute("stroke-dasharray")).toBe("2 3");
        expect(text?.getAttribute("x")).toBe("0");
        expect(text?.getAttribute("y")).toBe("0");
        expect(text?.hasAttribute("font-family")).toBe(false);
        expect(textGroup?.getAttribute("font-family")).toBe(
            "'Lato', 'Avenir Next', 'Avenir', 'Segoe UI', 'Ubuntu', 'Noto Sans', 'Helvetica Neue', 'Helvetica', 'Arial', sans-serif"
        );
        expect(textGroup?.getAttribute("font-size")).toBe("12");
        expect(text?.hasAttribute("textLength")).toBe(false);
        expect(text?.hasAttribute("dx")).toBe(false);
        expect(text?.getAttribute("dy")).toBe("4.2");
        expect(text?.getAttribute("transform")).toBe(
            "translate(160 75) translate(3 -2)"
        );
        expect(svg.querySelectorAll('[data-mark-type="rule"]')).toHaveLength(1);
        expect(svg.querySelectorAll('[data-mark-type="text"]')).toHaveLength(1);
        expect(warnings).toEqual([]);
    });

    test("emits circle points and axis-aligned rectangles", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{ x: 0.5, y: 0.5 }] },
            layer: [
                {
                    mark: "rect",
                    encoding: {
                        x: { value: 0.1 },
                        x2: { value: 0.4 },
                        y: { value: 0.2 },
                        y2: { value: 0.7 },
                        fill: { value: "#abcdef" },
                    },
                },
                {
                    mark: "point",
                    encoding: {
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: { domain: [0, 1] },
                        },
                        y: {
                            field: "y",
                            type: "quantitative",
                            scale: { domain: [0, 1] },
                        },
                        xOffset: { value: 4 },
                        yOffset: { value: 3 },
                        size: { value: 100 },
                        fill: { value: "#fedcba" },
                    },
                },
            ],
        });

        const { svg } = createSvg({
            viewRoot: view,
            logicalWidth: 200,
            logicalHeight: 100,
            background: null,
        });
        const rect = svg.querySelector('[data-mark-type="rect"] rect');
        const circle = svg.querySelector("circle");
        const rectGroup = rect.closest('[data-mark-type="rect"]');
        const pointGroup = circle.closest('[data-mark-type="point"]');

        expect(rect?.getAttribute("x")).toBe("19.9");
        expect(Number(rect?.getAttribute("y"))).toBeCloseTo(29.9);
        expect(rect?.getAttribute("width")).toBe("60.2");
        expect(rect?.getAttribute("height")).toBe("50.2");
        expect(rect?.hasAttribute("fill")).toBe(false);
        expect(rectGroup?.getAttribute("fill")).toBe("#abcdef");
        expect(circle?.getAttribute("cx")).toBe("104");
        expect(circle?.getAttribute("cy")).toBe("53");
        expect(circle?.getAttribute("r")).toBe("5");
        expect(circle?.hasAttribute("fill")).toBe(false);
        expect(pointGroup?.getAttribute("fill")).toBe("#fedcba");
    });

    test("preserves all-empty selection-union color branches in SVG export", async () => {
        const { view } = await createHeadlessEngine({
            data: {
                values: [
                    { x: 1, y: 2, group: "A" },
                    { x: 2, y: 5, group: "B" },
                ],
            },
            params: [
                { name: "picked", select: "point" },
                {
                    name: "brush",
                    select: { type: "interval", encodings: ["x"] },
                },
            ],
            mark: { type: "point", size: 100 },
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
                color: {
                    condition: {
                        test: {
                            param: { or: ["picked", "brush"] },
                            empty: true,
                        },
                        field: "group",
                        type: "nominal",
                    },
                    value: "#cbd2d6",
                },
            },
        });

        const { svg } = createSvg({
            viewRoot: view,
            logicalWidth: 200,
            logicalHeight: 100,
            background: null,
        });
        const fills = Array.from(
            svg.querySelectorAll('[data-mark-type="point"] circle')
        ).map((circle) => circle.getAttribute("fill"));

        expect(fills).toHaveLength(2);
        expect(fills).toEqual(["#4c78a8", "#f58518"]);

        const data = Array.from(
            /** @type {any} */ (view).getDataReadout().getData()
        );
        view.paramRuntime.setValue(
            "picked",
            createMultiPointSelection([data[0]])
        );
        const active = createSvg({
            viewRoot: view,
            logicalWidth: 200,
            logicalHeight: 100,
            background: null,
        });
        const activeFills = Array.from(
            active.svg.querySelectorAll('[data-mark-type="point"] circle')
        ).map((circle) => circle.getAttribute("fill"));
        expect(activeFills).toEqual(["#4c78a8", "#cbd2d6"]);

        view.paramRuntime.setValue("picked", createMultiPointSelection([]));
        view.paramRuntime.setValue("brush", {
            type: "interval",
            intervals: { x: [1, 1.5] },
        });
        const brush = createSvg({
            viewRoot: view,
            logicalWidth: 200,
            logicalHeight: 100,
            background: null,
        });
        const brushFills = Array.from(
            brush.svg.querySelectorAll('[data-mark-type="point"] circle')
        ).map((circle) => circle.getAttribute("fill"));
        expect(brushFills).toEqual(["#4c78a8", "#cbd2d6"]);

        view.paramRuntime.setValue("brush", createIntervalSelection(["x"]));
        const cleared = createSvg({
            viewRoot: view,
            logicalWidth: 200,
            logicalHeight: 100,
            background: null,
        });
        const clearedFills = Array.from(
            cleared.svg.querySelectorAll('[data-mark-type="point"] circle')
        ).map((circle) => circle.getAttribute("fill"));
        expect(clearedFills).toEqual(["#4c78a8", "#f58518"]);
    });
});

/** @returns {import("../../spec/view.js").UnitSpec} */
function rasterLayer(origin = 0) {
    return {
        mark: { type: "raster", clip: true },
        data: {
            values: [
                {
                    dimensions: {
                        column: { origin, step: 1, count: 1 },
                        row: { origin: 0, step: 1, count: 1 },
                    },
                    fields: { value: [1] },
                },
            ],
        },
        encoding: {
            x: {
                dimension: "column",
                type: "quantitative",
                scale: { domain: [0, 1] },
                axis: null,
            },
            y: {
                dimension: "row",
                type: "quantitative",
                scale: { domain: [0, 1] },
                axis: null,
            },
            color: { field: "value", type: "quantitative", legend: null },
        },
    };
}
