import { expect, test, vi } from "vitest";
import PointerCanvas from "../../../testFixtures/pointerCanvas.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import Point from "../layout/point.js";
import Rectangle from "../layout/rectangle.js";
import { IntervalSelectionController } from "./intervalSelectionController.js";

/** @param {import("../../spec/view.js").UnitSpec["encoding"]} encoding */
async function setupBrush(encoding) {
    const encodings = /** @type {("x" | "y")[]} */ (Object.keys(encoding));
    const { view, context } = await createHeadlessEngine({
        params: [{ name: "brush", value: { type: "interval", intervals: {} } }],
        data: {
            values: [
                { x: 0, y: 0 },
                { x: 19, y: 19 },
            ],
        },
        mark: "point",
        encoding,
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
        { type: "interval", encodings, on: { type: "mousedown" } },
        view.paramRuntime,
        false
    );
    const canvas = new PointerCanvas();
    const state = view.paramRuntime.getIntervalSelectionState("brush");
    return {
        view,
        controller,
        clear: () => state.clear(),
        /** @param {import("../../types/selectionTypes.js").IntervalSelection["intervals"]} intervals */
        set(intervals) {
            view.paramRuntime.setValue("brush", {
                type: "interval",
                intervals,
            });
        },
        /** @param {[number, number]} start @param {[number, number]} end */
        drag(start, end) {
            listeners.get("mousedown")({
                point: new Point(...start),
                mouseEvent: canvas.event("pointerdown", {
                    clientX: start[0],
                    clientY: start[1],
                }),
                proxiedMouseEvent: {},
                stopPropagation: vi.fn(),
            });
            canvas.dispatch("pointermove", {
                clientX: end[0],
                clientY: end[1],
            });
            canvas.dispatch("pointerup", { clientX: end[0], clientY: end[1] });
            return view.paramRuntime.getValue("brush").intervals;
        },
        dispose() {
            controller.dispose();
            view.disposeSubtree();
        },
    };
}

/**
 * @param {"x" | "y"} field
 * @param {import("../../spec/scale.js").Scale} [scale]
 * @param {"quantitative" | "index"} [type]
 * @returns {import("../../spec/view.js").UnitSpec["encoding"]["x"]}
 */
function position(field, scale = {}, type = "quantitative") {
    return {
        field,
        type,
        axis: null,
        scale: { domain: [0, 10], zoom: false, ...scale },
    };
}

test("brushes stay defined over gaps and use their visible bounds for translation", async () => {
    const brush = await setupBrush({
        x: position(
            "x",
            { domain: [0, 19], gapPositions: [10], gapWidth: 6 },
            "index"
        ),
    });
    try {
        for (const [a, b] of [
            [48, 52],
            [52, 48],
        ]) {
            brush.clear();
            expect(brush.drag([a, 50], [b, 50]).x).toEqual([10, 10]);
            expect(brush.controller.contains(new Point(50, 50))).toBe(false);
        }
        brush.clear();
        expect(brush.drag([20, 50], [50, 50]).x).toEqual([4, 10]);
        brush.clear();
        expect(brush.drag([50, 50], [20, 50]).x).toEqual([4, 10]);

        brush.set({ x: [0, 10] });
        expect(brush.controller.contains(new Point(45, 50))).toBe(true);
        expect(brush.controller.contains(new Point(50, 50))).toBe(false);
        expect(brush.drag([20, 50], [26, 50]).x).toEqual([1, 10]);
    } finally {
        brush.dispose();
    }
});

test("resizing either edge preserves the pointer offset and the other bounds", async () => {
    const brush = await setupBrush({ x: position("x"), y: position("y") });
    try {
        brush.set({ x: [2, 6], y: [0, 3] });
        expect(brush.drag([22, 85], [42, 85])).toEqual({
            x: [4, 6],
            y: [0, 3],
        });
        expect(brush.drag([58, 85], [78, 85])).toEqual({
            x: [4, 8],
            y: [0, 3],
        });
    } finally {
        brush.dispose();
    }
});

test("resizing preserves the opposite endpoint outside a clamped viewport", async () => {
    const brush = await setupBrush({
        x: position("x", { zoom: true, clamp: true }),
    });
    try {
        await brush.view.getScaleResolution("x").zoomTo([0, 5], 0);
        brush.set({ x: [2, 6] });
        expect(brush.drag([40, 50], [80, 50]).x).toEqual([4, 6]);
    } finally {
        brush.dispose();
    }
});

test.each(
    /** @type {const} */ ([
        ["x", [20, 50], [70, 50], [5, 6]],
        ["y", [50, 46], [50, 80], [2, 3]],
    ])
)(
    "resizing a %s index brush keeps at least one snapped unit",
    async (channel, start, end, expected) => {
        const brush = await setupBrush({
            [channel]: position(channel, {}, "index"),
        });
        try {
            brush.set({ [channel]: [2, 6] });
            expect(brush.drag([...start], [...end])[channel]).toEqual(expected);
        } finally {
            brush.dispose();
        }
    }
);

test.each(
    /** @type {const} */ ([
        ["x", [42, 50], [52, 50], [2, 5]],
        ["y", [50, 22], [50, 32], [expect.closeTo(3), 6]],
    ])
)(
    "resizing the screen-leading edge follows the reversed %s scale",
    async (channel, start, end, expected) => {
        const brush = await setupBrush({
            [channel]: position(channel, { reverse: true }),
        });
        try {
            brush.set({ [channel]: [2, 6] });
            expect(brush.drag([...start], [...end])[channel]).toEqual(expected);
        } finally {
            brush.dispose();
        }
    }
);

test("dragging the center of a narrow brush translates it", async () => {
    const brush = await setupBrush({ x: position("x") });
    try {
        brush.set({ x: [2, 2.8] });
        expect(brush.drag([24, 50], [34, 50]).x).toEqual([3, 3.8]);
    } finally {
        brush.dispose();
    }
});
