// @vitest-environment jsdom

import { describe, expect, test, vi } from "vitest";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import { createSinglePointSelection } from "../../../selection/selection.js";
import Rectangle from "../../../view/layout/rectangle.js";
import CanvasXIndexManager from "../canvasXIndexManager.js";
import SoftwarePickingBuffer from "./softwarePickingBuffer.js";
import SoftwarePickingRasterizer from "./softwarePickingRasterizer.js";
import SoftwarePickingViewRenderingContext from "./softwarePickingViewRenderingContext.js";

describe("SoftwarePickingViewRenderingContext", () => {
    test("rule borders share datum identity and stop picking when transparent", async () => {
        const { view } = await createHeadlessEngine({
            params: [{ name: "border", value: "blue" }],
            data: { values: [{}] },
            mark: {
                type: "rule",
                size: 4,
                strokeWidth: 3,
                stroke: { expr: "border" },
            },
            encoding: {
                x: { value: 0.1 },
                x2: { value: 0.9 },
                y: { value: 0.5 },
            },
        });
        try {
            const initial = render(view);
            const id = initial.read(50, 50);
            expect(id).toBeGreaterThan(0);
            expect(initial.read(50, 54)).toBe(id);
            view.paramRuntime.setValue("border", "rgba(0,0,255,0)");
            await view.paramRuntime.whenPropagated();
            const transparent = render(view);
            expect(transparent.read(50, 50)).toBe(id);
            expect(transparent.read(50, 54)).toBe(0);
        } finally {
            view.disposeSubtree();
        }
    });

    test("reactive conditional strokes retain their width with a null fallback", async () => {
        const { view } = await createHeadlessEngine({
            params: [
                { name: "picked", select: { type: "point", toggle: false } },
            ],
            data: { values: [{}] },
            mark: { type: "rule", size: 4, strokeWidth: 3 },
            encoding: {
                x: { value: 0.1 },
                x2: { value: 0.9 },
                y: { value: 0.5 },
                stroke: {
                    condition: { param: "picked", empty: false, value: "blue" },
                    value: null,
                },
            },
        });
        try {
            expect(render(view).read(50, 54)).toBe(0);
            const [datum] =
                /** @type {import("../../../view/unitView.js").default} */ (
                    view
                )
                    .getDataReadout()
                    .getData();
            view.paramRuntime.setValue(
                "picked",
                createSinglePointSelection(datum)
            );
            await view.paramRuntime.whenPropagated();
            const visible = render(view);
            expect(visible.read(50, 54)).toBe(visible.read(50, 50));
            expect(visible.read(50, 54)).toBeGreaterThan(0);
        } finally {
            view.disposeSubtree();
        }
    });

    test("picks the visible outside corner of a diagonal square rule cap", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "rule",
                size: 4,
                stroke: "blue",
                strokeWidth: 3,
                strokeCap: "square",
            },
            encoding: {
                x: { value: 0.4 },
                x2: { value: 0.6 },
                y: { value: 0.6 },
                y2: { value: 0.4 },
            },
        });
        try {
            const buffer = render(view);
            expect(buffer.read(60, 66)).toBe(buffer.read(50, 50));
            expect(buffer.read(60, 66)).toBeGreaterThan(0);
        } finally {
            view.disposeSubtree();
        }
    });

    test("keeps visible rule borders whose centerline is outside the view", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: { type: "rule", size: 2, stroke: "blue", strokeWidth: 3 },
            encoding: {
                x: { value: -0.02 },
                x2: { value: -0.02 },
                y: { value: 0.1 },
                y2: { value: 0.9 },
            },
        });
        try {
            expect(render(view).read(0, 50)).toBeGreaterThan(0);
        } finally {
            view.disposeSubtree();
        }
    });

    test("indexed picking matches full traversal after narrowing the domain", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: Array.from({ length: 1000 }, (_, x) => ({ x })) },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    buildIndex: true,
                    scale: {
                        domain: [450, 550],
                        zoom: { extent: [0, 1000000000] },
                        nice: false,
                        zero: false,
                    },
                },
                y: { value: 0.5 },
                size: { value: 4 },
            },
        });
        try {
            const manager = new CanvasXIndexManager();
            render(view, manager);
            view.getScaleResolution("x").getScale().domain([490, 510]);
            const indexed = render(view, manager);
            expect(indexed.read(50, 50)).toBeGreaterThan(0);
            // Compare against a full pass over stable records, including picking IDs.
            const unit =
                /** @type {import("../../../view/unitView.js").default} */ (
                    view
                );
            const readout = unit.getDataReadout();
            const rows = Array.from(readout.getFacetRows(undefined));
            vi.spyOn(readout, "getFacetRows").mockReturnValue(rows);
            expect(indexed.ids).toEqual(render(view).ids);
        } finally {
            view.disposeSubtree();
        }
    });

    test("writes topmost rect and point IDs using conservative point bounds", async () => {
        const { view } = await createHeadlessEngine({
            params: [{ name: "pickWidth", value: 20 }],
            layer: [
                {
                    data: { values: [{}] },
                    mark: "rect",
                    encoding: {
                        x: { value: 0.2 },
                        x2: { value: 0.8 },
                        y: { value: 0.2 },
                        y2: { value: 0.8 },
                        fill: { value: "black" },
                    },
                },
                {
                    data: { values: [{}] },
                    mark: {
                        type: "point",
                        shape: "square",
                        angle: 45,
                        minPickingSize: { expr: "pickWidth" },
                    },
                    encoding: {
                        x: { value: 0.5 },
                        y: { value: 0.5 },
                        size: { value: 4 },
                        strokeWidth: { value: 0 },
                    },
                },
            ],
        });
        const buffer = render(view);
        const rectId = buffer.read(25, 25);
        const pointId = buffer.read(50, 50);

        expect(rectId).toBeGreaterThan(0);
        expect(pointId).toBeGreaterThan(0);
        expect(pointId).not.toBe(rectId);
        expect(buffer.read(59, 59)).toBe(pointId);
        expect(buffer.read(61, 61)).toBe(rectId);
    });

    test("follows a cubic link without filling its bounding box", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "link",
                linkShape: "diagonal",
                orient: "vertical",
                minPickingSize: 3,
            },
            encoding: {
                x: { value: 0.1 },
                x2: { value: 0.9 },
                y: { value: 0.2 },
                y2: { value: 0.8 },
                size: { value: 1 },
            },
        });
        const buffer = render(view);

        expect(buffer.read(50, 50)).toBeGreaterThan(0);
        expect(buffer.read(50, 75)).toBe(0);
    });

    test("uses displayed logo-letter bounds, including negative ranges", async () => {
        const { view } = await createHeadlessEngine({
            data: {
                values: [
                    { x: 0.2, x2: 0.6 },
                    { x: 0.9, x2: 0.7 },
                ],
            },
            mark: { type: "text", logoLetters: true },
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 1] },
                },
                x2: { field: "x2" },
                y: { value: 0.2 },
                y2: { value: 0.4 },
                text: { value: "A" },
                size: { value: 12 },
            },
        });
        const buffer = render(view);

        expect(buffer.read(25, 65)).toBeGreaterThan(0);
        expect(buffer.read(75, 65)).toBeGreaterThan(0);
        expect(buffer.read(10, 65)).toBe(0);
    });

    test("picks rotated text and arrow stems without whole-arrow bounds", async () => {
        const { view } = await createHeadlessEngine({
            layer: [
                {
                    data: { values: [{}] },
                    mark: {
                        type: "text",
                        align: "center",
                        baseline: "middle",
                    },
                    encoding: {
                        x: { value: 0.5 },
                        y: { value: 0.25 },
                        text: { value: "TEST" },
                        size: { value: 20 },
                        angle: { value: 45 },
                    },
                },
                {
                    data: { values: [{}] },
                    mark: { type: "arrow", headSpacing: 3 },
                    encoding: {
                        x: { value: 0.1 },
                        x2: { value: 0.9 },
                        y: { value: 0.7 },
                        y2: { value: 0.7 },
                        size: { value: 4 },
                        strokeWidth: { value: 1 },
                    },
                },
            ],
        });
        const buffer = render(view);

        expect(buffer.read(50, 75)).toBeGreaterThan(0);
        expect(buffer.read(50, 30)).toBeGreaterThan(0);
        expect(buffer.read(50, 15)).toBe(0);
    });

    test("picks both bidirectional arrowheads with outside placement", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "arrow",
                direction: /** @type {any} */ ("both"),
                headPlacement: "outside",
                size: 10,
                headWidth: 2,
                fill: "black",
                stroke: null,
            },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { value: 0.5 },
            },
        });
        const buffer = render(view);
        const startHeadId = buffer.read(10, 50);

        expect(startHeadId).toBeGreaterThan(0);
        expect(buffer.read(50, 50)).toBe(startHeadId);
        expect(buffer.read(90, 50)).toBe(startHeadId);
        expect(buffer.read(50, 40)).toBe(0);
    });

    test("picks a headless arrow within its flat ends", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "arrow",
                direction: "none",
                headPlacement: "outside",
                size: 10,
                strokeWidth: 0,
            },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { value: 0.5 },
            },
        });
        try {
            const buffer = render(view);
            expect(buffer.read(21, 54)).toBeGreaterThan(0);
            expect(buffer.read(79, 54)).toBeGreaterThan(0);
            expect(buffer.read(16, 50)).toBe(0);
            expect(buffer.read(84, 50)).toBe(0);
        } finally {
            view.disposeSubtree();
        }
    });

    test("skips nonparticipating marks without allocating", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: { type: "rect", tooltip: null },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { value: 0.2 },
                y2: { value: 0.8 },
                fill: { value: "black" },
            },
        });
        const getRasterizer = vi.fn();

        view.arrange(
            new SoftwarePickingViewRenderingContext({
                width: 100,
                height: 100,
                devicePixelRatio: 2,
                getRasterizer,
            }),
            Rectangle.create(0, 0, 100, 100),
            { firstFacet: true }
        );

        expect(getRasterizer).not.toHaveBeenCalled();
    });

    test("skips offscreen explicit sample facets but renders partial ones", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: "rect",
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { value: 0.2 },
                y2: { value: 0.8 },
                fill: { value: "black" },
            },
        });
        const buffer = new SoftwarePickingBuffer(100, 100);
        const rasterizer = new SoftwarePickingRasterizer(buffer);
        const getRasterizer = vi.fn(() => rasterizer);
        const context = new SoftwarePickingViewRenderingContext({
            width: 100,
            height: 100,
            devicePixelRatio: 1,
            getRasterizer,
        });
        const coords = Rectangle.create(0, 0, 100, 100);

        view.arrange(context, coords, {
            sampleFacetRenderingOptions: {
                locSize: { location: -21, size: 20 },
                pixelToUnit: 0.01,
            },
        });

        expect(getRasterizer).not.toHaveBeenCalled();

        view.arrange(context, coords, {
            sampleFacetRenderingOptions: {
                locSize: { location: 90, size: 20 },
                pixelToUnit: 0.01,
            },
        });

        expect(getRasterizer).toHaveBeenCalledOnce();
        expect(buffer.read(50, 96)).toBeGreaterThan(0);
    });

    test("calls onBeforeRender once for repeated view scopes", () => {
        const onBeforeRender = vi.fn();
        const view = /** @type {any} */ ({ onBeforeRender });
        const context = new SoftwarePickingViewRenderingContext({
            width: 10,
            height: 10,
            devicePixelRatio: 1,
            getRasterizer: vi.fn(),
        });
        const coords = Rectangle.create(0, 0, 10, 10);

        context.pushView(view, coords);
        context.popView(view);
        context.pushView(view, coords);
        context.popView(view);

        expect(onBeforeRender).toHaveBeenCalledOnce();
    });
});

/**
 * @param {import("../../../view/view.js").default} view
 * @param {import("../canvasXIndexManager.js").default} [xIndexManager]
 */
function render(view, xIndexManager) {
    const buffer = new SoftwarePickingBuffer(100, 100);
    const rasterizer = new SoftwarePickingRasterizer(buffer);
    view.arrange(
        new SoftwarePickingViewRenderingContext({
            width: 100,
            height: 100,
            devicePixelRatio: 1,
            getRasterizer: () => rasterizer,
            xIndexManager,
        }),
        Rectangle.create(0, 0, 100, 100),
        { firstFacet: true }
    );
    return buffer;
}
