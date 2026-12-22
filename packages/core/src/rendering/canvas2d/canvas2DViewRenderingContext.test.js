// @vitest-environment jsdom

import { afterEach, describe, expect, test, vi } from "vitest";
import { materializeRows } from "../../data/columnar/block.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import { defaultThemeColor } from "../../config/defaultThemeColors.js";
import { createSinglePointSelection } from "../../selection/selection.js";
import Rectangle from "../../view/layout/rectangle.js";
import { startPerformanceProfiler } from "../../debug/performanceProfiler.js";
import Canvas2DViewRenderingContext from "./canvas2DViewRenderingContext.js";
import { createSvg } from "../svg/index.js";
import NativeTextMetricsProvider from "../nativeTextMetrics.js";
import { renderMarkCanvas } from "./renderers/index.js";

afterEach(() => {
    const globalObject = /** @type {Record<symbol, unknown>} */ (globalThis);
    delete globalObject[Symbol.for("genome-spy.performance-profiler")];
});

function createRecordingContext() {
    /**
     * @type {{
     *     arcs: [number, number, number][],
     *     roundRects: [number, number, number, number, number[]][],
     *     rects: [number, number, number, number][],
     *     fillRects: [number, number, number, number][],
     *     fills: [number, string][],
     *     strokes: [number, string][],
     *     shadows: {color: string, blur: number, offsetX: number, offsetY: number, opacity: number}[],
     *     moves: [number, number][],
     *     lines: [number, number][],
     *     beziers: [number, number, number, number, number, number][],
     *     translates: [number, number][],
     *     rotations: number[],
     *     fillTexts: [string, number, number, number | undefined][],
     *     textColors: string[],
     *     fonts: string[],
     *     scales: [number, number][],
     *     drawImages: number[],
     *     drawImageRects: number[][],
     *     closes: number,
     *     saves: number
     * }}
     */
    const calls = {
        arcs: [],
        roundRects: [],
        rects: [],
        fillRects: [],
        fills: [],
        strokes: [],
        shadows: [],
        moves: [],
        lines: [],
        beziers: [],
        translates: [],
        rotations: [],
        fillTexts: [],
        textColors: [],
        fonts: [],
        scales: [],
        drawImages: [],
        drawImageRects: [],
        closes: 0,
        saves: 0,
    };
    /** @type {Record<string, unknown>[]} */
    const states = [];
    const context = /** @type {any} */ ({
        canvas: { width: 200, height: 100 },
        fillStyle: "#000000",
        strokeStyle: "#000000",
        globalAlpha: 1,
        shadowColor: "rgba(0, 0, 0, 0)",
        shadowBlur: 0,
        shadowOffsetX: 0,
        shadowOffsetY: 0,
        lineWidth: 1,
        lineCap: "butt",
        lineJoin: "miter",
        lineDashOffset: 0,
        textAlign: "start",
        textBaseline: "alphabetic",
        resetTransform: vi.fn(),
        clearRect: vi.fn(),
        setTransform: vi.fn(),
        save: () => {
            calls.saves++;
            states.push(
                Object.fromEntries(
                    [
                        "fillStyle",
                        "globalAlpha",
                        "shadowColor",
                        "shadowBlur",
                        "shadowOffsetX",
                        "shadowOffsetY",
                    ].map((key) => [key, context[key]])
                )
            );
        },
        restore: vi.fn(() => Object.assign(context, states.pop())),
        beginPath: vi.fn(),
        rect: (
            /** @type {number} */ x,
            /** @type {number} */ y,
            /** @type {number} */ width,
            /** @type {number} */ height
        ) => calls.rects.push([x, y, width, height]),
        clip: vi.fn(),
        moveTo: (/** @type {number} */ x, /** @type {number} */ y) =>
            calls.moves.push([x, y]),
        lineTo: (/** @type {number} */ x, /** @type {number} */ y) =>
            calls.lines.push([x, y]),
        bezierCurveTo: (
            /** @type {number} */ x1,
            /** @type {number} */ y1,
            /** @type {number} */ x2,
            /** @type {number} */ y2,
            /** @type {number} */ x3,
            /** @type {number} */ y3
        ) => calls.beziers.push([x1, y1, x2, y2, x3, y3]),
        closePath: () => calls.closes++,
        setLineDash: vi.fn(),
        fillRect: (
            /** @type {number} */ x,
            /** @type {number} */ y,
            /** @type {number} */ width,
            /** @type {number} */ height
        ) => calls.fillRects.push([x, y, width, height]),
        strokeRect: vi.fn(),
        translate: (/** @type {number} */ x, /** @type {number} */ y) =>
            calls.translates.push([x, y]),
        rotate: (/** @type {number} */ angle) => calls.rotations.push(angle),
        scale: (/** @type {number} */ x, /** @type {number} */ y) =>
            calls.scales.push([x, y]),
        drawImage:
            /** @type {(source: unknown, ...destination: number[]) => void} */ (
                (_source, ...destination) => {
                    calls.drawImages.push(context.globalAlpha);
                    calls.drawImageRects.push(destination);
                }
            ),
        measureText: vi.fn(() => ({
            width: 0.5,
            actualBoundingBoxLeft: 0,
            actualBoundingBoxRight: 0.5,
            actualBoundingBoxAscent: 0.79,
            actualBoundingBoxDescent: 0.21,
        })),
        fillText: (
            /** @type {string} */ text,
            /** @type {number} */ x,
            /** @type {number} */ y,
            /** @type {number | undefined} */ maxWidth
        ) => {
            calls.fillTexts.push([text, x, y, maxWidth]);
            calls.textColors.push(context.fillStyle);
        },
        arc: (
            /** @type {number} */ x,
            /** @type {number} */ y,
            /** @type {number} */ radius
        ) => calls.arcs.push([x, y, radius]),
        roundRect: (
            /** @type {number} */ x,
            /** @type {number} */ y,
            /** @type {number} */ width,
            /** @type {number} */ height,
            /** @type {number[]} */ radii
        ) => calls.roundRects.push([x, y, width, height, Array.from(radii)]),
        fill: vi.fn(() => {
            calls.fills.push([context.globalAlpha, "" + context.fillStyle]);
            if (context.shadowColor !== "rgba(0, 0, 0, 0)") {
                calls.shadows.push({
                    color: context.shadowColor,
                    blur: context.shadowBlur,
                    offsetX: context.shadowOffsetX,
                    offsetY: context.shadowOffsetY,
                    opacity: context.globalAlpha,
                });
            }
        }),
        stroke: vi.fn(() =>
            calls.strokes.push([context.globalAlpha, "" + context.strokeStyle])
        ),
    });
    let font = "";
    Object.defineProperty(context, "font", {
        get: () => font,
        set: (value) => {
            font = value;
            calls.fonts.push(value);
        },
    });
    return { calls, context };
}

/** @param {import("../../spec/mark.js").MarkProps["clip"]} [clip] */
function createOpacityGroup(clip = true) {
    return {
        onBeforeRender: vi.fn(),
        getOpacity: () => 0.5,
        mark: { properties: { clip } },
        visit(/** @type {(view: any) => void} */ visitor) {
            visitor(this);
        },
    };
}

function render(
    /** @type {import("../../view/view.js").default} */ view,
    /** @type {CanvasRenderingContext2D} */ context,
    /** @type {import("./canvasXIndexManager.js").default} */ xIndexManager = undefined,
    /** @type {import("../../fonts/textMetrics.js").TextMetricsProvider | undefined} */ textMetrics = undefined
) {
    view.arrange(
        new Canvas2DViewRenderingContext(
            { picking: false },
            {
                context,
                width: 100,
                height: 100,
                devicePixelRatio: 2,
                background: null,
                paint: true,
                xIndexManager,
                textMetrics,
            }
        ),
        Rectangle.create(0, 0, 100, 100),
        { firstFacet: true }
    );
}

describe("Canvas2DViewRenderingContext", () => {
    test("Canvas2D and immediate SVG export use the settled reactive size mapping", async () => {
        const { view } = await createHeadlessEngine({
            params: [
                { name: "low", value: 0 },
                { name: "high", value: 200 },
            ],
            scales: {
                size: {
                    type: "linear",
                    domain: [0, 10],
                    range: [{ expr: "low" }, { expr: "high" }],
                },
            },
            data: { values: [{ value: 5 }] },
            mark: { type: "point", strokeWidth: 0 },
            encoding: {
                fill: { value: "black" },
                x: { value: 0.5 },
                y: { value: 0.5 },
                size: {
                    field: "value",
                    type: "quantitative",
                    legend: null,
                },
            },
        });
        view.paramRuntime.runInTransaction(() => {
            view.paramRuntime.setValue("low", 200);
            view.paramRuntime.setValue("high", 600);
        });
        view.paramRuntime.flushNow();

        const recording = createRecordingContext();
        render(view, recording.context);
        const { svg, warnings } = createSvg({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
        });
        const radius = +svg
            .querySelector('[data-mark-type="point"] circle')
            .getAttribute("r");
        expect(radius).toBe(10);
        expect(recording.calls.arcs).toContainEqual([50, 50, radius]);
        expect(warnings).toEqual([]);
        view.getScaleResolution("size").attachViewLevelScaleProps(view, {
            type: "linear",
            domain: [0, 10],
            range: [800, 1000],
        });
        render(view, recording.context);
        const replacement = createSvg({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
        });
        expect(
            +replacement.svg
                .querySelector('[data-mark-type="point"] circle')
                .getAttribute("r")
        ).toBe(15);
        expect(recording.calls.arcs).toContainEqual([50, 50, 15]);
        view.disposeSubtree();
    });

    test("applies local view opacity once after overlapping child draws", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: "point",
            encoding: {
                x: { value: 0.5 },
                y: { value: 0.5 },
                size: { value: 100 },
                fill: { value: "black" },
            },
        });
        const unitView =
            /** @type {import("../../view/unitView.js").default} */ (view);
        const main = createRecordingContext();
        const offscreen = createRecordingContext();
        offscreen.context.canvas.getContext = () => offscreen.context;
        const originalCreateElement = document.createElement.bind(document);
        const createElement = vi
            .spyOn(document, "createElement")
            .mockImplementation((tagName, options) => {
                if (tagName === "canvas") {
                    return /** @type {any} */ (offscreen.context.canvas);
                }
                return originalCreateElement(tagName, options);
            });
        const context = new Canvas2DViewRenderingContext(
            { picking: false },
            {
                context: main.context,
                width: 100,
                height: 100,
                devicePixelRatio: 1,
                background: null,
                paint: true,
            }
        );
        const groupView = createOpacityGroup();

        try {
            context.pushView(
                /** @type {any} */ (groupView),
                Rectangle.create(0, 0, 100, 100)
            );
            context.renderMark(unitView.mark, {});
            context.renderMark(unitView.mark, {});
            context.popView(/** @type {any} */ (groupView));
        } finally {
            createElement.mockRestore();
        }

        expect(offscreen.calls.fills.map(([opacity]) => opacity)).toEqual([
            1, 1,
        ]);
        expect(main.calls.drawImages).toEqual([0.5]);
    });

    test("clears and resets a reused opacity layer before painting", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: "point",
            encoding: {
                x: { value: 0.5 },
                y: { value: 0.5 },
                size: { value: 100 },
                fill: { value: "black" },
            },
        });
        const unitView =
            /** @type {import("../../view/unitView.js").default} */ (view);
        const main = createRecordingContext();
        const offscreen = createRecordingContext();
        offscreen.context.canvas.getContext = () => offscreen.context;
        /** @type {CanvasRenderingContext2D[]} */
        const opacityLayers = [];
        const originalCreateElement = document.createElement.bind(document);
        const createElement = vi
            .spyOn(document, "createElement")
            .mockImplementation((tagName, options) => {
                if (tagName === "canvas") {
                    return /** @type {any} */ (offscreen.context.canvas);
                }
                return originalCreateElement(tagName, options);
            });
        const groupView = createOpacityGroup();

        try {
            for (let i = 0; i < 2; i++) {
                const context = new Canvas2DViewRenderingContext(
                    { picking: false },
                    {
                        context: main.context,
                        width: 100,
                        height: 100,
                        devicePixelRatio: 1,
                        background: null,
                        paint: true,
                        opacityLayers,
                    }
                );
                context.pushView(
                    /** @type {any} */ (groupView),
                    Rectangle.create(0, 0, 100, 100)
                );
                context.renderMark(unitView.mark, {});
                context.popView(/** @type {any} */ (groupView));
            }

            expect(createElement).toHaveBeenCalledOnce();
            expect(opacityLayers).toHaveLength(1);
            expect(offscreen.calls.fills).toHaveLength(2);
            expect(offscreen.context.clearRect).toHaveBeenCalledWith(
                0,
                0,
                100,
                100
            );
            expect(
                offscreen.context.clearRect.mock.invocationCallOrder[0]
            ).toBeLessThan(offscreen.context.fill.mock.invocationCallOrder[1]);
            expect(offscreen.context.globalAlpha).toBe(1);
            expect(offscreen.context.globalCompositeOperation).toBe(
                "source-over"
            );
        } finally {
            createElement.mockRestore();
        }
    });

    test("reuses nested opacity layers while bounding retained depth", () => {
        const main = createRecordingContext();
        /** @type {CanvasRenderingContext2D[]} */
        const opacityLayers = [];
        /** @type {ReturnType<typeof createRecordingContext>[]} */
        const offscreens = [];
        const originalCreateElement = document.createElement.bind(document);
        const createElement = vi
            .spyOn(document, "createElement")
            .mockImplementation((tagName, options) => {
                if (tagName === "canvas") {
                    const offscreen = createRecordingContext();
                    offscreen.context.canvas.getContext = () =>
                        offscreen.context;
                    offscreens.push(offscreen);
                    return /** @type {any} */ (offscreen.context.canvas);
                }
                return originalCreateElement(tagName, options);
            });
        const groupView = createOpacityGroup();

        const paint = () => {
            const context = new Canvas2DViewRenderingContext(
                { picking: false },
                {
                    context: main.context,
                    width: 100,
                    height: 100,
                    devicePixelRatio: 1,
                    background: null,
                    paint: true,
                    opacityLayers,
                }
            );
            for (let i = 0; i < 9; i++) {
                context.pushView(
                    /** @type {any} */ (groupView),
                    Rectangle.create(0, 0, 100, 100)
                );
            }
            for (let i = 0; i < 9; i++) {
                context.popView(/** @type {any} */ (groupView));
            }
        };

        try {
            paint();
            paint();

            expect(opacityLayers).toHaveLength(8);
            expect(createElement).toHaveBeenCalledTimes(10);
            expect(offscreens[7].calls.drawImages).toEqual([0.5, 0.5]);
            expect(main.calls.drawImages).toEqual([0.5, 0.5]);
        } finally {
            createElement.mockRestore();
        }
    });

    test.each(
        /** @type {const} */ ([
            {
                name: "xy clipping",
                clip: true,
                height: 21,
                translationY: -10,
                drawRect: [10, 5, 20.5, 10.5],
            },
            {
                name: "x-only clipping",
                clip: "x",
                height: 100,
                translationY: 0,
                drawRect: [10, 0, 20.5, 50],
            },
        ])
    )(
        "bounds an opacity layer using $name",
        ({ clip, height, translationY, drawRect }) => {
            const main = createRecordingContext();
            main.context.canvas.width = 200;
            main.context.canvas.height = 100;
            const offscreen = createRecordingContext();
            offscreen.context.canvas.getContext = () => offscreen.context;
            const originalCreateElement = document.createElement.bind(document);
            const createElement = vi
                .spyOn(document, "createElement")
                .mockImplementation((tagName, options) => {
                    if (tagName === "canvas") {
                        return /** @type {any} */ (offscreen.context.canvas);
                    }
                    return originalCreateElement(tagName, options);
                });
            const context = new Canvas2DViewRenderingContext(
                { picking: false },
                {
                    context: main.context,
                    width: 100,
                    height: 50,
                    devicePixelRatio: 2,
                    background: null,
                    paint: true,
                }
            );
            const groupView = createOpacityGroup(clip);

            try {
                context.pushView(
                    /** @type {any} */ (groupView),
                    Rectangle.create(10.25, 5.25, 20, 10)
                );
                context.popView(/** @type {any} */ (groupView));
            } finally {
                createElement.mockRestore();
            }

            expect(offscreen.context.canvas.width).toBe(41);
            expect(offscreen.context.canvas.height).toBe(height);
            expect(offscreen.context.setTransform).toHaveBeenLastCalledWith(
                2,
                0,
                0,
                2,
                -20,
                expect.closeTo(translationY)
            );
            expect(main.calls.drawImageRects).toEqual([drawRect]);
        }
    );

    test("passes nonzero indexed source-row bounds through text and path visitors", async () => {
        const { view } = await createHeadlessEngine({
            data: {
                values: [
                    { x: 0.1, x2: 0.2, label: "first" },
                    { x: 0.5, x2: 0.7, label: "middle" },
                    { x: 0.9, x2: 1, label: "last" },
                ],
            },
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 1] },
                },
                y: { value: 0.5 },
                size: { value: 4 },
                color: { value: "black" },
            },
            layer: [
                { mark: "text", encoding: { text: { field: "label" } } },
                {
                    mark: { type: "link", linkShape: "line" },
                    encoding: { x2: { field: "x2" }, y2: { value: 0.5 } },
                },
                {
                    mark: "arrow",
                    encoding: {
                        x2: { field: "x2" },
                        y2: { value: 0.5 },
                        fill: { value: "black" },
                    },
                },
            ],
        });
        const recording = createRecordingContext();
        const xIndexManager = /** @type {any} */ ({
            prepare: vi.fn(() => true),
            query: vi.fn((_data, target) => {
                target[0] = 1;
                target[1] = 2;
                return true;
            }),
        });

        try {
            render(view, recording.context, xIndexManager);

            expect(xIndexManager.prepare).toHaveBeenCalledTimes(3);
            expect(xIndexManager.query).toHaveBeenCalledTimes(3);
            expect(recording.calls.fillTexts.map(([text]) => text)).toEqual([
                "middle",
            ]);
            expect(recording.calls.beziers).toHaveLength(1);
            expect(recording.calls.beziers[0].slice(-2)).toEqual([70, 50]);
            expect(recording.calls.moves).toContainEqual([70, 50]);
            expect(recording.context.fill).toHaveBeenCalledOnce();
        } finally {
            view.disposeSubtree();
        }
    });

    test("skips marks rejected by the selective-render predicate", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: "rect",
            encoding: {
                x: { value: 0.1 },
                x2: { value: 0.9 },
                y: { value: 0.1 },
                y2: { value: 0.9 },
                fill: { value: "black" },
            },
        });
        const recording = createRecordingContext();
        const markPredicate = vi.fn(() => false);

        view.arrange(
            new Canvas2DViewRenderingContext(
                { picking: false },
                {
                    context: recording.context,
                    width: 100,
                    height: 100,
                    devicePixelRatio: 1,
                    background: null,
                    paint: true,
                    markPredicate,
                }
            ),
            Rectangle.create(0, 0, 100, 100),
            { firstFacet: true }
        );

        const unitView =
            /** @type {import("../../view/unitView.js").default} */ (view);
        expect(markPredicate).toHaveBeenCalledWith(unitView.mark);
        expect(recording.calls.fillRects).toEqual([]);
    });

    test("draws selected rows across blocks without decoding unencoded fields", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{ label: "initial" }] },
            mark: "text",
            encoding: {
                color: { value: "black" },
                text: { field: "label" },
                x: { value: 0.5 },
                y: { value: 0.5 },
            },
        });
        // The extra column represents a large payload such as a read sequence.
        const unused = [0, 0, 0];
        const decode = vi.fn(() => 1);
        Object.defineProperty(unused, 1, { get: decode });
        const blocks = [
            {
                length: 3,
                columns: { label: ["A", "B", "C"], unused },
                selection: Uint32Array.of(2, 1),
            },
            { length: 0, columns: {} },
            {
                length: 3,
                columns: { label: ["D", "E", "F"], unused },
                selection: Uint32Array.of(1, 0),
            },
        ];
        const unit = /** @type {import("../../view/unitView.js").default} */ (
            view
        );
        const facet = {
            length: 4,
            blocks,
            [Symbol.iterator]: () => materializeRows(blocks),
        };
        vi.spyOn(unit.getDataReadout(), "getFacetRows").mockReturnValue(facet);
        const recording = createRecordingContext();
        try {
            render(view, recording.context);
            expect(recording.calls.fillTexts.map(([text]) => text)).toEqual([
                "C",
                "B",
                "E",
                "D",
            ]);
            expect(decode).not.toHaveBeenCalled();
        } finally {
            view.disposeSubtree();
        }
    });

    test("reprojects rectangles from the current scale domain", async () => {
        const { view } = await createHeadlessEngine({
            data: {
                values: [
                    { x: 0, x2: 1 },
                    { x: 1, x2: 2 },
                ],
            },
            mark: "rect",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 2] },
                },
                x2: { field: "x2" },
                y: { value: 0 },
                y2: { value: 1 },
                fill: { value: "black" },
            },
        });
        const first = createRecordingContext();
        render(view, first.context);

        expect(first.context.setTransform).toHaveBeenCalledWith(
            2,
            0,
            0,
            2,
            0,
            0
        );
        expect(first.calls.fillRects).toHaveLength(2);
        expect(first.calls.fillRects[0][2]).toBeCloseTo(50.2);

        view.getScaleResolution("x").getScale().domain([0, 1]);
        const zoomed = createRecordingContext();
        render(view, zoomed.context);

        expect(zoomed.calls.fillRects[0][2]).toBeCloseTo(100.2);
        expect(zoomed.calls.fillRects[1][0]).toBeCloseTo(99.9);
    });

    test("repaints conditional encodings when a selection changes", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{ value: 1 }, { value: 2 }] },
            params: [
                { name: "selected", select: { type: "point", toggle: false } },
                { name: "palette", value: { foreground: "black" } },
            ],
            mark: "point",
            encoding: {
                x: { value: 0.5 },
                y: { value: 0.5 },
                size: {
                    value: 100,
                    condition: {
                        param: "selected",
                        empty: false,
                        value: 400,
                    },
                },
                fill: {
                    value: { expr: "palette.foreground" },
                    condition: {
                        param: "selected",
                        empty: false,
                        value: "red",
                    },
                },
            },
        });
        const requestRender = vi.spyOn(view.context.animator, "requestRender");
        view.paramRuntime.setValue(
            "selected",
            createSinglePointSelection(null)
        );
        const initial = createRecordingContext();
        render(view, initial.context);
        expect(initial.calls.arcs).toEqual([
            [50, 50, 5],
            [50, 50, 5],
        ]);
        expect(initial.calls.fills).toEqual([
            [1, "black"],
            [1, "black"],
        ]);

        const unitView =
            /** @type {import("../../view/unitView.js").default} */ (view);
        const datum = Array.from(
            unitView.getDataReadout().getFacetRows(undefined)
        )[0];
        view.paramRuntime.setValue(
            "selected",
            createSinglePointSelection(datum)
        );

        expect(requestRender).toHaveBeenCalledOnce();
        const selected = createRecordingContext();
        render(view, selected.context);
        expect(selected.calls.arcs).toEqual([
            [50, 50, 10],
            [50, 50, 5],
        ]);
        expect(selected.calls.fills).toEqual([
            [1, "red"],
            [1, "black"],
        ]);
    });

    test("draws an active order partition after its unselected partition", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{ x: 0.25 }, { x: 0.75 }] },
            params: [
                { name: "picked", select: { type: "point", toggle: false } },
                { name: "palette", value: { foreground: "black" } },
            ],
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 1] },
                },
                y: { value: 0.5 },
                size: { value: 100 },
                fill: { value: { expr: "palette.foreground" } },
                order: {
                    condition: { param: "picked", value: 1 },
                    value: 0,
                },
            },
        });
        const unitView =
            /** @type {import("../../view/unitView.js").default} */ (view);
        const datum = Array.from(
            unitView.getDataReadout().getFacetRows(undefined)
        )[0];
        const fill = Object.assign(
            vi.fn(unitView.mark.encoders.fill),
            unitView.mark.encoders.fill
        );
        unitView.mark.encoders.fill = fill;
        const order = unitView.mark.getOrder();
        const predicate = vi.spyOn(order, "predicate");
        const requestRender = vi.spyOn(view.context.animator, "requestRender");
        const initial = createRecordingContext();
        render(view, initial.context);
        expect(initial.calls.arcs.map(([x]) => x)).toEqual([25, 75]);
        expect(predicate).not.toHaveBeenCalled();
        expect(fill).toHaveBeenCalledOnce();

        requestRender.mockClear();
        view.paramRuntime.setValue("picked", createSinglePointSelection(datum));
        expect(requestRender).toHaveBeenCalled();
        const recording = createRecordingContext();

        render(view, recording.context);

        expect(recording.calls.arcs.map(([x]) => x)).toEqual([75, 25]);
        expect(predicate).toHaveBeenCalledTimes(2);
        expect(fill).toHaveBeenCalledTimes(3);
    });

    test("uses color alpha for point fills and line-only fallback in Canvas and SVG", async () => {
        const { view } = await createHeadlessEngine({
            params: [{ name: "paint", value: "rgba(255, 0, 0, 0.5)" }],
            data: {
                values: [
                    { x: 0.2, shape: "circle", stroke: "transparent" },
                    { x: 0.4, shape: "circle", stroke: "rgba(0, 0, 255, 0.5)" },
                    { x: 0.6, shape: "x", stroke: "transparent" },
                    { x: 0.8, shape: "+", stroke: "#0000ff00" },
                ],
            },
            mark: {
                type: "point",
                inwardStroke: true,
                size: 400,
                strokeWidth: 4,
                fill: { expr: "paint" },
                fillOpacity: 0.5,
                strokeOpacity: 0.5,
            },
            encoding: {
                x: { field: "x", type: "quantitative", scale: null },
                y: { value: 0.5 },
                shape: { field: "shape", type: "nominal", scale: null },
                stroke: { field: "stroke", type: "nominal", scale: null },
            },
        });
        const recording = createRecordingContext();
        render(view, recording.context);
        expect(recording.calls.arcs).toEqual([
            [20, 50, 10],
            [40, 50, 10],
            [40, 50, 8],
        ]);
        // Native CSS paint supplies color alpha; globalAlpha supplies paint opacity once.
        expect(recording.calls.fills).toEqual(
            Array(2).fill([0.5, "rgba(255, 0, 0, 0.5)"])
        );
        expect(recording.calls.strokes).toEqual([
            [0.5, "rgba(0, 0, 255, 0.5)"],
            [0.5, "rgba(255, 0, 0, 0.5)"],
            [0.5, "rgba(255, 0, 0, 0.5)"],
        ]);
        expect(recording.context.lineWidth).toBe(4);

        const { svg } = createSvg({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
        });
        const group = svg.querySelector('[data-mark-type="point"]');
        const circles = Array.from(group.querySelectorAll("circle"));
        expect(circles.map((circle) => circle.getAttribute("r"))).toEqual([
            "10",
            "10",
            "8",
        ]);
        const lines = Array.from(group.querySelectorAll("path"));
        expect(lines.map((line) => line.getAttribute("stroke"))).toEqual(
            Array(2).fill("rgba(255, 0, 0, 0.5)")
        );
        expect(lines.map((line) => line.getAttribute("stroke-width"))).toEqual([
            "4",
            "4",
        ]);
        expect(
            lines.map((line) => line.getAttribute("stroke-opacity"))
        ).toEqual(["0.5", "0.5"]);

        view.paramRuntime.setValue("paint", "transparent");
        const repainted = createRecordingContext();
        render(view, repainted.context);
        expect(repainted.calls.fills).toEqual([]);
        expect(repainted.calls.strokes).toEqual([
            [0.5, "rgba(0, 0, 255, 0.5)"],
        ]);
        view.disposeSubtree();
    });

    test("preserves inward point fills without per-datum save scopes", async () => {
        const { view } = await createHeadlessEngine({
            data: {
                values: [0, 0.5, 1].map((strokeOpacity, index) => ({
                    x: (index + 1) / 4,
                    strokeOpacity,
                })),
            },
            mark: {
                type: "point",
                inwardStroke: true,
                fillOpacity: 0.75,
                stroke: "blue",
                strokeWidth: 4,
            },
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 1] },
                },
                y: { value: 0.5 },
                size: { value: 400 },
                fill: { value: "black" },
                strokeOpacity: {
                    field: "strokeOpacity",
                    type: "quantitative",
                    scale: null,
                },
            },
        });
        const recording = createRecordingContext();

        render(view, recording.context);

        expect(recording.calls.arcs).toEqual([
            [25, 50, 10],
            [50, 50, 10],
            [50, 50, 8],
            [75, 50, 8],
        ]);
        expect(recording.calls.saves).toBe(1);
        expect(recording.calls.fills).toEqual(Array(3).fill([0.75, "black"]));
        expect(recording.calls.strokes).toEqual([
            [0.5, "blue"],
            [1, "blue"],
        ]);
    });

    test("draws and rotates every point shape", async () => {
        const shapes = [
            "circle",
            "square",
            "cross",
            "diamond",
            "triangle-up",
            "triangle-right",
            "triangle-down",
            "triangle-left",
            "tick-up",
            "tick-right",
            "tick-down",
            "tick-left",
            "x",
            "+",
        ];
        const { view } = await createHeadlessEngine({
            data: {
                values: shapes.map((shape, index) => ({
                    shape,
                    x: (index + 1) / (shapes.length + 1),
                })),
            },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative", scale: null },
                y: { value: 0.5 },
                shape: { field: "shape", type: "nominal", scale: null },
                angle: { value: 15 },
                size: { value: 400 },
                fill: { value: "#123456" },
                stroke: { value: "#654321" },
                strokeWidth: { value: 2 },
            },
        });
        const recording = createRecordingContext();
        recording.context.lineCap = "round";
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        try {
            render(view, recording.context);

            expect(recording.calls.arcs).toHaveLength(1);
            expect(recording.calls.rects).toHaveLength(1);
            expect(recording.calls.moves).toHaveLength(14);
            expect(recording.calls.lines).toHaveLength(38);
            expect(recording.calls.closes).toBe(10);
            expect(recording.calls.rotations).toEqual(
                Array(13).fill(Math.PI / 12)
            );
            expect(recording.calls.saves).toBe(14);
            expect(recording.context.restore).toHaveBeenCalledTimes(14);
            expect(recording.calls.translates).toHaveLength(13);
            expect(recording.calls.translates[0][0]).toBeCloseTo(200 / 15);
            expect(recording.calls.translates[0][1]).toBe(50);
            expect(recording.context.fill).toHaveBeenCalledTimes(12);
            expect(recording.context.stroke).toHaveBeenCalledTimes(14);
            expect(recording.context.lineCap).toBe("butt");
            expect(warn).not.toHaveBeenCalledWith(
                expect.stringContaining("unsupported point")
            );
        } finally {
            warn.mockRestore();
        }
    });

    test("uses fill as the stroke of line-only point shapes", async () => {
        const { view } = await createHeadlessEngine({
            data: {
                values: [
                    { shape: "x", x: 0.25 },
                    { shape: "+", x: 0.75 },
                ],
            },
            mark: {
                type: "point",
                fill: "#123456",
                stroke: null,
                strokeWidth: 4,
            },
            encoding: {
                x: { field: "x", type: "quantitative", scale: null },
                y: { value: 0.5 },
                shape: { field: "shape", type: "nominal", scale: null },
                size: { value: 400 },
            },
        });
        const recording = createRecordingContext();
        recording.context.lineCap = "round";

        render(view, recording.context);

        expect(recording.context.fill).not.toHaveBeenCalled();
        expect(recording.context.stroke).toHaveBeenCalledTimes(2);
        expect(recording.context.strokeStyle).toBe("#123456");
        expect(recording.context.lineWidth).toBe(4);
        expect(recording.context.lineCap).toBe("butt");
        expect(recording.calls.moves).toHaveLength(4);
        expect(recording.calls.lines).toHaveLength(4);
    });

    test("projects repeated sample facets into their assigned rows", async () => {
        const { view } = await createHeadlessEngine({
            params: [{ name: "palette", value: { foreground: "black" } }],
            data: { values: [{}] },
            mark: "point",
            encoding: {
                x: { value: 0.5 },
                y: { value: 0.5 },
                size: { value: 100 },
                fill: { value: { expr: "palette.foreground" } },
            },
        });
        const recording = createRecordingContext();
        const unitView =
            /** @type {import("../../view/unitView.js").default} */ (view);
        const fill = Object.assign(
            vi.fn(unitView.mark.encoders.fill),
            unitView.mark.encoders.fill
        );
        unitView.mark.encoders.fill = fill;
        const getEffectiveOpacity = vi.spyOn(unitView, "getEffectiveOpacity");
        const context = new Canvas2DViewRenderingContext(
            { picking: false },
            {
                context: recording.context,
                width: 100,
                height: 100,
                devicePixelRatio: 1,
                background: null,
                paint: true,
            }
        );

        for (const locSize of [
            { location: 20, size: 40 },
            { location: 60, size: 20 },
        ]) {
            view.paramRuntime.setValue("palette", {
                foreground: locSize.location == 20 ? "black" : "white",
            });
            await view.paramRuntime.whenPropagated();
            view.arrange(context, Rectangle.create(0, 0, 100, 100), {
                sampleFacetRenderingOptions: {
                    locSize,
                    pixelToUnit: 0.01,
                },
                clip: {
                    rect: Rectangle.create(0, 10, 100, 80),
                    clipX: true,
                    clipY: true,
                },
            });
        }

        expect(recording.calls.arcs).toEqual([
            [50, 40, 5],
            [50, 70, 5],
        ]);
        expect(recording.context.clip).toHaveBeenCalledTimes(2);
        expect(getEffectiveOpacity).toHaveBeenCalledOnce();
        expect(fill).toHaveBeenCalledTimes(2);
        expect(recording.calls.fills).toEqual([
            [1, "black"],
            [1, "white"],
        ]);

        render(view, createRecordingContext().context);

        expect(getEffectiveOpacity).toHaveBeenCalledTimes(2);
        expect(fill).toHaveBeenCalledTimes(3);
    });

    test("culls only explicit offscreen sample facets before data traversal", async () => {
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
        const profiler = startPerformanceProfiler();
        const unitView =
            /** @type {import("../../view/unitView.js").default} */ (view);
        const encoders =
            /** @type {Record<string, import("../../types/encoder.js").Encoder>} */ (
                unitView.mark.encoders
            );
        const originalXEncoder = encoders.x;
        const xEncoder = Object.assign(
            vi.fn(originalXEncoder),
            originalXEncoder
        );
        encoders.x = xEncoder;
        const context = new Canvas2DViewRenderingContext(
            { picking: false },
            {
                context: createRecordingContext().context,
                width: 100,
                height: 100,
                devicePixelRatio: 1,
                background: null,
                paint: true,
            }
        );
        const coords = Rectangle.create(0, 0, 100, 100);

        view.arrange(context, coords, {
            sampleFacetRenderingOptions: {
                locSize: { location: 101, size: 20 },
                pixelToUnit: 0.01,
            },
        });
        expect(xEncoder).not.toHaveBeenCalled();

        view.arrange(context, coords, {
            sampleFacetRenderingOptions: {
                locSize: { location: 90, size: 20 },
                pixelToUnit: 0.01,
            },
        });
        expect(xEncoder).toHaveBeenCalledOnce();

        expect(profiler.snapshot().countTotals).toMatchObject({
            canvasSampleFacetOccurrences: 2,
            canvasCulledSampleFacetOccurrences: 1,
        });
    });

    test("subscribes offscreen conditional marks to selection changes", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{ value: 1 }] },
            params: [{ name: "selected", select: "point" }],
            mark: "point",
            encoding: {
                x: { value: 0.5 },
                y: { value: 0.5 },
                size: {
                    value: 100,
                    condition: {
                        param: "selected",
                        empty: false,
                        value: 400,
                    },
                },
                fill: { value: "black" },
            },
        });
        const requestRender = vi.spyOn(view.context.animator, "requestRender");
        view.paramRuntime.setValue(
            "selected",
            createSinglePointSelection(null)
        );
        const context = new Canvas2DViewRenderingContext(
            { picking: false },
            {
                context: createRecordingContext().context,
                width: 100,
                height: 100,
                devicePixelRatio: 1,
                background: null,
                paint: true,
            }
        );
        view.arrange(context, Rectangle.create(0, 0, 100, 100), {
            sampleFacetRenderingOptions: {
                locSize: { location: 101, size: 20 },
                pixelToUnit: 0.01,
            },
        });

        const unitView =
            /** @type {import("../../view/unitView.js").default} */ (view);
        const datum = Array.from(
            unitView.getDataReadout().getFacetRows(undefined)
        )[0];
        view.paramRuntime.setValue(
            "selected",
            createSinglePointSelection(datum)
        );

        expect(requestRender).toHaveBeenCalledOnce();
    });

    test("draws rounded rectangles while warning about unsupported hatches", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "rect",
                cornerRadius: 5,
                hatch: "diagonal",
            },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { value: 0.2 },
                y2: { value: 0.8 },
                fill: { value: "black" },
            },
        });
        const recording = createRecordingContext();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        try {
            render(view, recording.context);
            const warnings = warn.mock.calls.map(([message]) => "" + message);
            expect(recording.calls.fillRects).toHaveLength(0);
            expect(recording.calls.roundRects).toHaveLength(1);
            expect(recording.calls.roundRects[0].slice(0, 4)).toEqual([
                20,
                expect.closeTo(20),
                60,
                60,
            ]);
            expect(recording.calls.roundRects[0][4]).toEqual([5, 5, 5, 5]);
            expect(recording.context.fill).toHaveBeenCalledOnce();
            expect(warnings).toEqual(
                expect.arrayContaining([
                    expect.stringContaining("unsupported rect hatch"),
                ])
            );
            expect(warnings).not.toEqual(
                expect.arrayContaining([
                    expect.stringContaining("unsupported rect corner radius"),
                ])
            );
        } finally {
            warn.mockRestore();
        }
    });

    test("draws independent rect shadows and updates expression-backed properties", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}, {}] },
            params: [{ name: "shadowOpacity", value: 0.4 }],
            mark: {
                type: "rect",
                cornerRadiusTopLeft: 5,
                cornerRadiusBottomRight: 10,
                stroke: "blue",
                strokeWidth: 4,
                shadowColor: "#abcdef",
                shadowBlur: 10,
                shadowOffsetX: -3,
                shadowOffsetY: 4,
                shadowOpacity: { expr: "shadowOpacity" },
            },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { value: 0.2 },
                y2: { value: 0.8 },
                fill: { value: "red" },
                fillOpacity: { value: 0.25 },
            },
        });
        const recording = createRecordingContext();
        render(view, recording.context);

        // The helper renders at DPR 2. Shadows have their own opacity and a
        // stroke-expanded cutout, and must not leak into either foreground.
        expect(recording.calls.shadows).toEqual(
            Array(2).fill({
                color: "#abcdef",
                blur: 16,
                offsetX: -6,
                offsetY: 8,
                opacity: 0.4,
            })
        );
        expect(recording.calls.roundRects[0]).toEqual([
            18,
            expect.closeTo(18),
            64,
            64,
            [7, 2, 12, 2],
        ]);
        expect(recording.context.clip).toHaveBeenCalledWith("evenodd");
        expect(recording.calls.fills).toEqual([
            [0.4, "black"],
            [0.25, "red"],
            [0.4, "black"],
            [0.25, "red"],
        ]);
        expect(recording.context.shadowColor).toBe("rgba(0, 0, 0, 0)");

        const requestRender = vi.spyOn(view.context.animator, "requestRender");
        view.paramRuntime.setValue("shadowOpacity", 0);
        await view.paramRuntime.whenPropagated();
        expect(requestRender).toHaveBeenCalledOnce();
        const disabled = createRecordingContext();
        render(view, disabled.context);
        expect(disabled.calls.shadows).toHaveLength(0);
        expect(disabled.calls.fills).toEqual([
            [0.25, "red"],
            [0.25, "red"],
        ]);
    });

    test("evaluates constant rect encoders once per render", async () => {
        const { view } = await createHeadlessEngine({
            params: [{ name: "palette", value: { foreground: "black" } }],
            data: {
                values: [
                    { x: 0.1, x2: 0.4, fillOpacity: 0.25 },
                    { x: 0.6, x2: 0.9, fillOpacity: 0.75 },
                ],
            },
            mark: {
                type: "rect",
                cornerRadius: 1,
                stroke: { expr: "palette.foreground" },
            },
            encoding: {
                x: { field: "x", type: "quantitative", scale: null },
                x2: { field: "x2" },
                y: { value: 0.2 },
                y2: { value: 0.8 },
                fill: { value: { expr: "palette.foreground" } },
            },
        });
        const encoders =
            /** @type {Record<string, import("../../types/encoder.js").Encoder>} */ (
                /** @type {import("../../view/unitView.js").default} */ (view)
                    .mark.encoders
            );
        let strokeWidth = 1;
        const strokeWidthEncoder = Object.assign(
            vi.fn(() => strokeWidth),
            encoders.strokeWidth
        );
        const fillEncoder = Object.assign(vi.fn(encoders.fill), encoders.fill);
        const strokeEncoder = Object.assign(
            vi.fn(encoders.stroke),
            encoders.stroke
        );
        const strokeOpacityEncoder = Object.assign(
            vi.fn(encoders.strokeOpacity),
            encoders.strokeOpacity
        );
        const fillOpacityEncoder = Object.assign(
            vi.fn((datum) => datum.fillOpacity),
            encoders.fillOpacity,
            { constant: false }
        );
        encoders.strokeWidth = strokeWidthEncoder;
        encoders.fill = fillEncoder;
        encoders.stroke = strokeEncoder;
        encoders.strokeOpacity = strokeOpacityEncoder;
        encoders.fillOpacity = fillOpacityEncoder;

        const first = createRecordingContext();
        render(view, first.context);

        expect(strokeWidthEncoder).toHaveBeenCalledOnce();
        expect(fillEncoder).toHaveBeenCalledOnce();
        expect(strokeEncoder).toHaveBeenCalledOnce();
        expect(strokeOpacityEncoder).toHaveBeenCalledOnce();
        expect(fillOpacityEncoder).toHaveBeenCalledTimes(2);
        expect(first.calls.fills.map(([opacity]) => opacity)).toEqual([
            0.25, 0.75,
        ]);
        expect(first.context.lineWidth).toBe(1);

        view.paramRuntime.setValue("palette", { foreground: "white" });
        await view.paramRuntime.whenPropagated();
        strokeWidth = 3;
        const second = createRecordingContext();
        render(view, second.context);

        expect(strokeWidthEncoder).toHaveBeenCalledTimes(2);
        expect(fillEncoder).toHaveBeenCalledTimes(2);
        expect(strokeEncoder).toHaveBeenCalledTimes(2);
        expect(strokeOpacityEncoder).toHaveBeenCalledTimes(2);
        expect(fillOpacityEncoder).toHaveBeenCalledTimes(4);
        expect(second.context.lineWidth).toBe(3);
        expect(first.calls.fills.map(([, color]) => color)).toEqual([
            "black",
            "black",
        ]);
        expect(second.calls.fills.map(([, color]) => color)).toEqual([
            "white",
            "white",
        ]);
        expect(second.calls.strokes.map(([, color]) => color)).toEqual([
            "white",
            "white",
        ]);
    });

    test.each(["rule", "link", "point", "arrow"])(
        "snapshots partial palette colors once per %s draw and refreshes on repaint",
        async (type) => {
            const { view } = await createHeadlessEngine({
                params: [{ name: "defaultThemeColors", value: {} }],
                data: { values: [{ x: 0.2 }, { x: 0.3 }, { x: 0.4 }] },
                mark: {
                    type: /** @type {"rule" | "link" | "point" | "arrow"} */ (
                        type
                    ),
                    color: defaultThemeColor("foreground"),
                    fill: defaultThemeColor("foreground"),
                    stroke: defaultThemeColor("foreground"),
                    strokeWidth: 1,
                },
                encoding: {
                    x: { field: "x", type: "quantitative", scale: null },
                    x2: { value: 0.8 },
                    y: { value: 0.5 },
                    y2: { value: 0.5 },
                },
            });
            const mark =
                /** @type {import("../../view/unitView.js").default} */ (view)
                    .mark;
            const channels = type == "link" ? ["color"] : ["fill", "stroke"];
            const encoders =
                /** @type {Record<string, import("../../types/encoder.js").Encoder>} */ (
                    mark.encoders
                );
            const spies = channels.map((channel) => {
                const encoder = Object.assign(
                    vi.fn(encoders[channel]),
                    encoders[channel]
                );
                encoders[channel] = encoder;
                return encoder;
            });

            const initial = createRecordingContext();
            render(view, initial.context);
            for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
            const strokeCount = type === "rule" ? 6 : 3;
            expect(initial.calls.strokes.map(([, color]) => color)).toEqual(
                Array(strokeCount).fill("black")
            );

            view.paramRuntime.setValue("defaultThemeColors", {
                foreground: "white",
            });
            await view.paramRuntime.whenPropagated();
            const updated = createRecordingContext();
            render(view, updated.context);
            for (const spy of spies) expect(spy).toHaveBeenCalledTimes(2);
            expect(updated.calls.strokes.map(([, color]) => color)).toEqual(
                Array(strokeCount).fill("white")
            );
            if (type == "point" || type == "arrow") {
                expect(updated.calls.fills.map(([, color]) => color)).toEqual([
                    "white",
                    "white",
                    "white",
                ]);
            }

            const empty = createRecordingContext();
            // The painters can also receive an empty indexed or partitioned range.
            renderMarkCanvas(mark, {
                context: empty.context,
                coords: Rectangle.create(0, 0, 100, 100),
                data: [{}],
                start: 0,
                end: 0,
                devicePixelRatio: 1,
                visibleBounds: { x1: 0, y1: 0, x2: 100, y2: 100 },
                anchorCullBounds: { x1: 0, y1: 0, x2: 100, y2: 100 },
                viewOpacity: 1,
                warn: vi.fn(),
            });
            for (const spy of spies) expect(spy).toHaveBeenCalledTimes(2);
            expect(empty.calls.strokes).toEqual([]);
        }
    );

    test.each([
        "datum.color",
        "random() > 0.5 ? 'red' : 'blue'",
        "now() > 0 ? 'red' : 'blue'",
        "isString(palette.foreground) ? palette.foreground : 'red'",
        "palette.foreground || now()",
        'palette.foreground || "red" || random()',
    ])(
        "keeps data-dependent and nontrivial colors per instance: %s",
        async (expr) => {
            const { view } = await createHeadlessEngine({
                params: [{ name: "palette", value: { foreground: "black" } }],
                data: {
                    values: [
                        { color: "red" },
                        { color: "green" },
                        { color: "blue" },
                    ],
                },
                mark: "point",
                encoding: {
                    x: { value: 0.5 },
                    y: { value: 0.5 },
                    fill: { expr, type: "nominal", scale: null },
                },
            });
            const encoders =
                /** @type {Record<string, import("../../types/encoder.js").Encoder>} */ (
                    /** @type {import("../../view/unitView.js").default} */ (
                        view
                    ).mark.encoders
                );
            const fill = Object.assign(vi.fn(encoders.fill), encoders.fill);
            encoders.fill = fill;

            const recording = createRecordingContext();
            render(view, recording.context);

            expect(fill.constant).toBe(expr != "datum.color");
            expect(fill).toHaveBeenCalledTimes(3);
            if (expr == "datum.color") {
                expect(recording.calls.fills.map(([, color]) => color)).toEqual(
                    ["red", "green", "blue"]
                );
            }
        }
    );

    test("draws independently rounded and clamped rectangle corners", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "rect",
                cornerRadius: 2,
                cornerRadiusTopLeft: 50,
                cornerRadiusTopRight: 4,
                cornerRadiusBottomRight: 6,
                cornerRadiusBottomLeft: 8,
                stroke: "#654321",
                strokeWidth: 2,
                fillOpacity: 0.25,
                strokeOpacity: 0.75,
            },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.6 },
                y: { value: 0.2 },
                y2: { value: 0.4 },
                fill: { value: "#123456" },
            },
        });
        const recording = createRecordingContext();

        render(view, recording.context);

        expect(recording.calls.roundRects).toEqual([
            [20, 60, 40, 20, [10, 4, 6, 8]],
        ]);
        expect(recording.context.fill).toHaveBeenCalledOnce();
        expect(recording.context.stroke).toHaveBeenCalledOnce();
        expect(recording.calls.fills).toEqual([[0.25, "#123456"]]);
        expect(recording.calls.strokes).toEqual([[0.75, "#654321"]]);
        expect(recording.calls.fillRects).toHaveLength(0);
        expect(recording.context.strokeRect).not.toHaveBeenCalled();
    });

    test("clamps negative rectangle corner radii to zero", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "rect",
                cornerRadius: -5,
                cornerRadiusTopRight: 4,
            },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.6 },
                y: { value: 0.2 },
                y2: { value: 0.4 },
                fill: { value: "black" },
            },
        });
        const recording = createRecordingContext();

        render(view, recording.context);

        expect(recording.calls.roundRects).toEqual([
            [20, 60, 40, 20, [0, 4, 0, 0]],
        ]);
        expect(recording.context.fill).toHaveBeenCalledOnce();
    });

    test("records exact rule and link paths", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            layer: [
                {
                    mark: { type: "rule", strokeCap: "round" },
                    encoding: {
                        x: { value: 0.1 },
                        x2: { value: 0.9 },
                        y: { value: 0.25 },
                        y2: { value: 0.25 },
                        color: { value: "black" },
                        size: { value: 2 },
                    },
                },
                {
                    mark: {
                        type: "link",
                        linkShape: "diagonal",
                        orient: "vertical",
                    },
                    encoding: {
                        x: { value: 0.1 },
                        x2: { value: 0.9 },
                        y: { value: 0.2 },
                        y2: { value: 0.8 },
                        color: { value: "black" },
                        size: { value: 3 },
                    },
                },
            ],
        });
        const recording = createRecordingContext();

        render(view, recording.context);

        expect(recording.calls.moves).toEqual([
            [10, 75],
            [10, 80],
        ]);
        expect(recording.calls.lines).toEqual([[90, 75]]);
        expect(recording.calls.beziers).toEqual([[10, 50, 90, 50, 90, 20]]);
        expect(recording.context.setLineDash).toHaveBeenCalledWith([]);
    });

    test("records text rotation, alignment, and offset", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "text",
                align: "right",
                baseline: "top",
                dx: 3,
                dy: 4,
            },
            encoding: {
                x: { value: 0.5 },
                y: { value: 0.5 },
                text: { value: "T" },
                angle: { value: 90 },
                color: { value: "black" },
                size: { value: 12 },
            },
        });
        const recording = createRecordingContext();

        render(view, recording.context);

        expect(recording.calls.translates).toEqual([
            [50, 50],
            [3, 4],
        ]);
        expect(recording.calls.rotations).toEqual([Math.PI / 2]);
        expect(recording.calls.fillTexts[0].slice(0, 3)).toEqual(["T", 0, 0]);
        expect(recording.context.textAlign).toBe("right");
        expect(recording.context.textBaseline).toBe("top");
    });

    test("squeezes ranged text with a uniform transform", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{ label: "A fitted label" }] },
            mark: { type: "text", size: 20, paddingX: 2, squeeze: true },
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.4 },
                y: { value: 0.5 },
                text: { field: "label" },
                color: { value: "black" },
            },
        });
        const recording = createRecordingContext();
        /** @type {import("../../fonts/textMetrics.js").TextMetricsProvider} */
        const textMetrics = {
            requestFont: () => ({
                measureWidth: () => 100,
                getHeight: () => 20,
            }),
            waitUntilReady: async () => undefined,
        };

        render(view, recording.context, undefined, textMetrics);

        expect(recording.calls.translates).toEqual([
            [30, 50],
            [0, 0],
        ]);
        expect(recording.calls.scales[0][0]).toBeCloseTo(0.1731);
        expect(recording.calls.scales[0][1]).toBeCloseTo(0.1731);
        expect(recording.calls.fillTexts).toEqual([
            ["A fitted label", 0, 0, undefined],
        ]);
        expect(
            recording.calls.fonts.some((font) => font.includes("20px"))
        ).toBe(true);
    });

    test("uses the configured native font with portable fallbacks", async () => {
        const { view } = await createHeadlessEngine({
            data: {
                values: [
                    { x: 0.25, label: "A" },
                    { x: 0.75, label: "B" },
                ],
            },
            mark: {
                type: "text",
                font: "Open Sans",
                fontStyle: "italic",
                fontWeight: "bold",
            },
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { value: 0.5 },
                text: { field: "label" },
                color: { value: "black" },
                size: { value: 12 },
            },
        });
        const recording = createRecordingContext();

        render(view, recording.context);

        expect(recording.context.font).toBe(
            "italic 700 12px 'Open Sans', 'Lato', 'Avenir Next', 'Avenir', 'Segoe UI', 'Ubuntu', 'Noto Sans', 'Helvetica Neue', 'Helvetica', 'Arial', sans-serif"
        );
        expect(recording.calls.fonts).toEqual([recording.context.font]);
        expect(recording.calls.fillTexts).toHaveLength(2);
    });

    test("evaluates constant text encoders once per render", async () => {
        const { view } = await createHeadlessEngine({
            params: [
                { name: "palette", value: { foreground: "black" } },
                { name: "textColor", expr: "palette.foreground" },
            ],
            data: {
                values: [
                    { x: 0.25, label: "A", angle: 0 },
                    { x: 0.75, label: "B", angle: 30 },
                ],
            },
            mark: "text",
            encoding: {
                x: { field: "x", type: "quantitative", scale: null },
                y: { value: 0.5 },
                text: { field: "label" },
                color: { value: { expr: "textColor" } },
            },
        });
        const encoders =
            /** @type {Record<string, import("../../types/encoder.js").Encoder>} */ (
                /** @type {import("../../view/unitView.js").default} */ (view)
                    .mark.encoders
            );
        let size = 12;
        const sizeEncoder = Object.assign(
            vi.fn(() => size),
            encoders.size
        );
        const angleEncoder = Object.assign(
            vi.fn((datum) => datum.angle),
            encoders.angle,
            { constant: false }
        );
        const fillEncoder = Object.assign(vi.fn(encoders.fill), encoders.fill);
        encoders.fill = fillEncoder;
        encoders.size = sizeEncoder;
        encoders.angle = angleEncoder;

        const first = createRecordingContext();
        render(view, first.context);

        expect(sizeEncoder).toHaveBeenCalledOnce();
        expect(angleEncoder).toHaveBeenCalledTimes(2);
        expect(first.calls.fonts[0]).toContain("12px");

        view.paramRuntime.setValue("palette", { foreground: "white" });
        await view.paramRuntime.whenPropagated();
        size = 18;
        const second = createRecordingContext();
        render(view, second.context);

        expect(sizeEncoder).toHaveBeenCalledTimes(2);
        expect(angleEncoder).toHaveBeenCalledTimes(4);
        expect(second.calls.fonts[0]).toContain("18px");
        expect(fillEncoder).toHaveBeenCalledTimes(2);
        expect(first.calls.textColors).toEqual(["black", "black"]);
        expect(second.calls.textColors).toEqual(["white", "white"]);
    });

    test("records closed arrow boundaries beginning at its tip", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: "arrow",
            encoding: {
                x: { value: 0.1 },
                x2: { value: 0.9 },
                y: { value: 0.5 },
                y2: { value: 0.5 },
                fill: { value: "black" },
                size: { value: 6 },
            },
        });
        const recording = createRecordingContext();

        render(view, recording.context);

        expect(recording.calls.moves[0]).toEqual([90, 50]);
        expect(recording.calls.lines.length).toBeGreaterThanOrEqual(4);
        expect(recording.calls.closes).toBe(2);
        expect(recording.context.fill).toHaveBeenCalledTimes(1);
    });

    test("records both bidirectional arrowheads", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: {
                type: "arrow",
                direction: /** @type {any} */ ("both"),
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
        const recording = createRecordingContext();

        render(view, recording.context);

        expect(recording.calls.moves).toEqual([
            [80, 50],
            [20, 50],
            [80, 50],
        ]);
        expect(recording.calls.closes).toBe(3);
        expect(recording.context.fill).toHaveBeenCalledOnce();
    });

    test("normalizes reversed logo-letter cells by the measured glyph width", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            mark: { type: "text", logoLetters: true },
            encoding: {
                x: { value: 0.8 },
                x2: { value: 0.2 },
                y: { value: 0.2 },
                y2: { value: 0.8 },
                text: { value: "A" },
                color: { value: "black" },
                size: { value: 10 },
            },
        });
        const recording = createRecordingContext();
        const textMetrics = new NativeTextMetricsProvider(recording.context);

        render(view, recording.context, undefined, textMetrics);

        expect(recording.context.measureText).toHaveBeenCalledWith("A");
        expect(recording.calls.scales[0][0]).toBeCloseTo(-120);
        expect(recording.calls.scales[0][1]).toBeCloseTo(60);
        expect(recording.calls.translates.at(-1)?.[0]).toBeCloseTo(-0.25);
        expect(recording.calls.translates.at(-1)?.[1]).toBeCloseTo(0.29);
        expect(recording.calls.fillTexts).toEqual([["A", 0, 0, undefined]]);
        expect(recording.context.textBaseline).toBe("alphabetic");
    });
});

test("reactive padding updates Canvas and immediate SVG band geometry", async () => {
    const { view } = await createHeadlessEngine({
        params: [{ name: "gap", value: 0 }],
        data: { values: [{ x: "A" }, { x: "B" }] },
        mark: { type: "rect", minWidth: 0 },
        encoding: {
            fill: { value: "steelblue" },
            x: {
                field: "x",
                type: "nominal",
                scale: { padding: { expr: "gap" } },
            },
        },
    });
    try {
        view.paramRuntime.setValue("gap", 0.5);
        const recording = createRecordingContext();
        render(view, recording.context);
        const { svg, warnings } = createSvg({
            viewRoot: view,
            logicalWidth: 100,
            logicalHeight: 100,
            background: null,
        });
        const rect = svg.querySelector('[data-mark-type="rect"] rect');
        // Rect rendering expands each edge by 0.1 px for seam suppression.
        expect(+rect.getAttribute("width")).toBeCloseTo(20.2);
        expect(recording.calls.fillRects[0][2]).toBeCloseTo(20.2);
        expect(warnings).toEqual([]);
    } finally {
        view.disposeSubtree();
    }
});
