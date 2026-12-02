// @vitest-environment jsdom
import PointerCanvas from "../../../testFixtures/pointerCanvas.js";
import { expect, test, vi } from "vitest";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import { IntervalSelectionController } from "./intervalSelectionController.js";
import { INTERVAL_RESIZE_CURSOR_PARAM } from "./selectionRect.js";
import Rectangle from "../layout/rectangle.js";
import Point from "../layout/point.js";

// Exercise real scale inversion, interval normalization, and captured pointer drags.
test("brushes stay defined over gaps and use their visible bounds for translation", async () => {
    const { view, context } = await createHeadlessEngine({
        params: [{ name: "brush", value: { type: "interval", intervals: {} } }],
        data: { values: [{ x: 0 }, { x: 19 }] },
        mark: "point",
        encoding: {
            x: {
                field: "x",
                type: "index",
                axis: null,
                scale: {
                    domain: [0, 19],
                    gapPositions: [10],
                    gapWidth: 6,
                },
            },
        },
    });
    const coords = Rectangle.create(0, 0, 100, 50);
    const listeners = new Map();
    view.addInteractionListener = (type, listener) => {
        listeners.set(type, listener);
    };
    const controller = new IntervalSelectionController(
        {
            view,
            context,
            layoutParent: /** @type {any} */ (view),
            getInteractionCoords: () => coords,
            getProjectionCoords: () => coords,
        },
        "brush",
        { name: "brush", select: { type: "interval" } },
        { type: "interval", encodings: ["x"], on: { type: "mousedown" } },
        view.paramRuntime,
        false
    );
    const canvas = new PointerCanvas();
    const drag = (/** @type {number} */ start, /** @type {number} */ end) => {
        const pointerEvent = canvas.event("pointerdown", {
            clientX: start,
            clientY: 25,
        });
        listeners.get("mousedown")({
            point: new Point(start, 25),
            mouseEvent: pointerEvent,
            proxiedMouseEvent: {},
            stopPropagation: vi.fn(),
        });
        canvas.dispatch("pointermove", { clientX: end, clientY: 25 });
        canvas.dispatch("pointerup", { clientX: end, clientY: 25 });
        return view.paramRuntime.getValue("brush").intervals.x;
    };
    const state = view.paramRuntime.getIntervalSelectionState("brush");
    try {
        for (const [a, b] of [
            [48, 52],
            [52, 48],
        ]) {
            state.clear();
            expect(drag(a, b)).toEqual([10, 10]);
            expect(controller.contains(new Point(50, 25))).toBe(false);
        }
        state.clear();
        expect(drag(20, 50)).toEqual([4, 10]);
        state.clear();
        expect(drag(50, 20)).toEqual([4, 10]);
        view.paramRuntime.setValue("brush", {
            type: "interval",
            intervals: { x: [0, 10], y: null },
        });
        expect(controller.contains(new Point(45, 25))).toBe(true);
        expect(controller.contains(new Point(50, 25))).toBe(false);
        expect(drag(20, 26)).toEqual([1, 10]);
    } finally {
        controller.dispose();
        view.disposeSubtree();
    }
});

test("dragging a brush edge resizes only that side and updates the hover cursor", async () => {
    const { view, context } = await createHeadlessEngine({
        params: [{ name: "brush", value: { type: "interval", intervals: {} } }],
        data: { values: [{ x: 0 }, { x: 10 }] },
        mark: "point",
        encoding: {
            x: {
                field: "x",
                type: "quantitative",
                axis: null,
                scale: {
                    domain: [0, 10],
                    zoom: false,
                },
            },
        },
    });
    const coords = Rectangle.create(0, 0, 100, 50);
    const listeners = new Map();
    view.addInteractionListener = (type, listener) => {
        listeners.set(type, listener);
    };
    const overlayParamRuntime = { setValue: vi.fn() };
    const controller = new IntervalSelectionController(
        {
            view,
            context,
            layoutParent: /** @type {any} */ (view),
            getInteractionCoords: () => coords,
            getProjectionCoords: () => coords,
        },
        "brush",
        { name: "brush", select: { type: "interval" } },
        { type: "interval", encodings: ["x"], on: { type: "mousedown" } },
        view.paramRuntime,
        false,
        /** @type {any} */ ({
            view: {
                paramRuntime: overlayParamRuntime,
            },
        })
    );
    const canvas = new PointerCanvas();
    const drag = (/** @type {number} */ start, /** @type {number} */ end) => {
        const pointerEvent = canvas.event("pointerdown", {
            clientX: start,
            clientY: 25,
        });
        listeners.get("mousedown")({
            point: new Point(start, 25),
            mouseEvent: pointerEvent,
            proxiedMouseEvent: {},
            stopPropagation: vi.fn(),
        });
        canvas.dispatch("pointermove", { clientX: end, clientY: 25 });
        canvas.dispatch("pointerup", { clientX: end, clientY: 25 });
        return view.paramRuntime.getValue("brush").intervals.x;
    };

    try {
        view.paramRuntime.setValue("brush", {
            type: "interval",
            intervals: { x: [2, 6] },
        });

        listeners.get("mousemove")({
            point: new Point(22, 25),
            mouseEvent: canvas.event("pointermove", {
                clientX: 22,
                clientY: 25,
            }),
        });
        expect(overlayParamRuntime.setValue).toHaveBeenLastCalledWith(
            INTERVAL_RESIZE_CURSOR_PARAM,
            "ew-resize"
        );

        listeners.get("mousemove")({
            point: new Point(17, 25),
            mouseEvent: canvas.event("pointermove", {
                clientX: 17,
                clientY: 25,
            }),
        });
        expect(overlayParamRuntime.setValue).toHaveBeenLastCalledWith(
            INTERVAL_RESIZE_CURSOR_PARAM,
            ""
        );

        expect(drag(22, 40)).toEqual([4, 6]);
        expect(drag(58, 80)).toEqual([4, 8]);

        listeners.get("mouseleave")({});
        expect(overlayParamRuntime.setValue).toHaveBeenLastCalledWith(
            INTERVAL_RESIZE_CURSOR_PARAM,
            ""
        );
    } finally {
        controller.dispose();
        view.disposeSubtree();
    }
});

test("resizing preserves the fixed endpoint when the brush extends beyond the visible domain", async () => {
    const { view, context } = await createHeadlessEngine({
        params: [{ name: "brush", value: { type: "interval", intervals: {} } }],
        data: { values: [{ x: 0 }, { x: 10 }] },
        mark: "point",
        encoding: {
            x: {
                field: "x",
                type: "quantitative",
                axis: null,
                scale: {
                    domain: [0, 10],
                    zoom: true,
                    clamp: true,
                },
            },
        },
    });
    await view.getScaleResolution("x").zoomTo([0, 5], 0);

    const coords = Rectangle.create(0, 0, 100, 50);
    const listeners = new Map();
    view.addInteractionListener = (type, listener) => {
        listeners.set(type, listener);
    };
    const controller = new IntervalSelectionController(
        {
            view,
            context,
            layoutParent: /** @type {any} */ (view),
            getInteractionCoords: () => coords,
            getProjectionCoords: () => coords,
        },
        "brush",
        { name: "brush", select: { type: "interval" } },
        { type: "interval", encodings: ["x"], on: { type: "mousedown" } },
        view.paramRuntime,
        false
    );
    const canvas = new PointerCanvas();

    try {
        view.paramRuntime.setValue("brush", {
            type: "interval",
            intervals: { x: [2, 6] },
        });

        const pointerEvent = canvas.event("pointerdown", {
            clientX: 40,
            clientY: 25,
        });
        listeners.get("mousedown")({
            point: new Point(40, 25),
            mouseEvent: pointerEvent,
            proxiedMouseEvent: {},
            stopPropagation: vi.fn(),
        });
        canvas.dispatch("pointermove", { clientX: 80, clientY: 25 });
        canvas.dispatch("pointerup", { clientX: 80, clientY: 25 });

        expect(view.paramRuntime.getValue("brush").intervals.x).toEqual([4, 6]);
    } finally {
        controller.dispose();
        view.disposeSubtree();
    }
});

test("resizing an index brush keeps at least one snapped domain unit", async () => {
    const { view, context } = await createHeadlessEngine({
        params: [{ name: "brush", value: { type: "interval", intervals: {} } }],
        data: { values: [{ x: 0 }, { x: 10 }] },
        mark: "point",
        encoding: {
            x: {
                field: "x",
                type: "index",
                axis: null,
                scale: {
                    domain: [0, 10],
                },
            },
        },
    });
    const coords = Rectangle.create(0, 0, 100, 50);
    const listeners = new Map();
    view.addInteractionListener = (type, listener) => {
        listeners.set(type, listener);
    };
    const controller = new IntervalSelectionController(
        {
            view,
            context,
            layoutParent: /** @type {any} */ (view),
            getInteractionCoords: () => coords,
            getProjectionCoords: () => coords,
        },
        "brush",
        { name: "brush", select: { type: "interval" } },
        { type: "interval", encodings: ["x"], on: { type: "mousedown" } },
        view.paramRuntime,
        false
    );
    const canvas = new PointerCanvas();

    try {
        view.paramRuntime.setValue("brush", {
            type: "interval",
            intervals: { x: [2, 6] },
        });

        const pointerEvent = canvas.event("pointerdown", {
            clientX: 20,
            clientY: 25,
        });
        listeners.get("mousedown")({
            point: new Point(20, 25),
            mouseEvent: pointerEvent,
            proxiedMouseEvent: {},
            stopPropagation: vi.fn(),
        });
        canvas.dispatch("pointermove", { clientX: 58, clientY: 25 });
        canvas.dispatch("pointerup", { clientX: 58, clientY: 25 });

        expect(view.paramRuntime.getValue("brush").intervals.x).toEqual([5, 6]);
    } finally {
        controller.dispose();
        view.disposeSubtree();
    }
});

test("resizing a y index brush keeps at least one snapped domain unit", async () => {
    const { view, context } = await createHeadlessEngine({
        params: [{ name: "brush", value: { type: "interval", intervals: {} } }],
        data: { values: [{ y: 0 }, { y: 10 }] },
        mark: "point",
        encoding: {
            y: {
                field: "y",
                type: "index",
                axis: null,
                scale: {
                    domain: [0, 10],
                },
            },
        },
    });
    const coords = Rectangle.create(0, 0, 100, 100);
    const listeners = new Map();
    view.addInteractionListener = (type, listener) => {
        listeners.set(type, listener);
    };
    const controller = new IntervalSelectionController(
        {
            view,
            context,
            layoutParent: /** @type {any} */ (view),
            getInteractionCoords: () => coords,
            getProjectionCoords: () => coords,
        },
        "brush",
        { name: "brush", select: { type: "interval" } },
        { type: "interval", encodings: ["y"], on: { type: "mousedown" } },
        view.paramRuntime,
        false
    );
    const canvas = new PointerCanvas();

    try {
        view.paramRuntime.setValue("brush", {
            type: "interval",
            intervals: { y: [2, 6] },
        });

        const pointerEvent = canvas.event("pointerdown", {
            clientX: 50,
            clientY: 46,
        });
        listeners.get("mousedown")({
            point: new Point(50, 46),
            mouseEvent: pointerEvent,
            proxiedMouseEvent: {},
            stopPropagation: vi.fn(),
        });
        canvas.dispatch("pointermove", { clientX: 50, clientY: 80 });
        canvas.dispatch("pointerup", { clientX: 50, clientY: 80 });

        expect(view.paramRuntime.getValue("brush").intervals.y).toEqual([2, 3]);
    } finally {
        controller.dispose();
        view.disposeSubtree();
    }
});

test("narrow brushes still have a center handle for translation", async () => {
    const { view, context } = await createHeadlessEngine({
        params: [{ name: "brush", value: { type: "interval", intervals: {} } }],
        data: { values: [{ x: 0 }, { x: 10 }] },
        mark: "point",
        encoding: {
            x: {
                field: "x",
                type: "quantitative",
                axis: null,
                scale: {
                    domain: [0, 10],
                    zoom: false,
                },
            },
        },
    });
    const coords = Rectangle.create(0, 0, 100, 50);
    const listeners = new Map();
    view.addInteractionListener = (type, listener) => {
        listeners.set(type, listener);
    };
    const controller = new IntervalSelectionController(
        {
            view,
            context,
            layoutParent: /** @type {any} */ (view),
            getInteractionCoords: () => coords,
            getProjectionCoords: () => coords,
        },
        "brush",
        { name: "brush", select: { type: "interval" } },
        { type: "interval", encodings: ["x"], on: { type: "mousedown" } },
        view.paramRuntime,
        false
    );
    const canvas = new PointerCanvas();

    try {
        view.paramRuntime.setValue("brush", {
            type: "interval",
            intervals: { x: [2, 2.8] },
        });

        const pointerEvent = canvas.event("pointerdown", {
            clientX: 24,
            clientY: 25,
        });
        listeners.get("mousedown")({
            point: new Point(24, 25),
            mouseEvent: pointerEvent,
            proxiedMouseEvent: {},
            stopPropagation: vi.fn(),
        });
        canvas.dispatch("pointermove", { clientX: 34, clientY: 25 });
        canvas.dispatch("pointerup", { clientX: 34, clientY: 25 });

        expect(view.paramRuntime.getValue("brush").intervals.x).toEqual([
            3, 3.8,
        ]);
    } finally {
        controller.dispose();
        view.disposeSubtree();
    }
});
