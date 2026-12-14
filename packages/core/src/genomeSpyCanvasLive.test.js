// @vitest-environment jsdom

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
    createPointerEvent,
    installPointerCapture,
} from "../testFixtures/pointerCanvas.js";

vi.mock("./styles/genome-spy.css.js", () => ({ default: "" }));
// Real scoped CSS resolution is covered by testDefaultThemeStyles.mjs.
vi.mock("./genomeSpy/defaultThemeStyle.js", () => ({
    createDefaultThemeStyle: () => {},
}));

import "./rendering/registerCanvas.js";
import "./rendering/registerSvg.js";
import "./rendering/registerWebGL.js";
import GenomeSpy from "./genomeSpyBase.js";
import { createEmbed } from "./embedFactory.js";
import { intervalSelection } from "./selection/index.js";
import { startPointerDrag } from "./utils/pointerDrag.js";

const embed = createEmbed(/** @type {any} */ (GenomeSpy));

/** @type {ReturnType<typeof createContext>[]} */
let contexts;
/** @type {string[]} */
let contextTypes;
/** @type {FrameRequestCallback[]} */
let animationFrames;

beforeEach(() => {
    contexts = [];
    contextTypes = [];
    animationFrames = [];
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            disconnect() {}
        }
    );
    vi.stubGlobal(
        "matchMedia",
        vi.fn(() => ({
            addEventListener: /** @returns {void} */ () => undefined,
            removeEventListener: /** @returns {void} */ () => undefined,
        }))
    );
    vi.stubGlobal(
        "requestAnimationFrame",
        vi.fn((callback) => {
            animationFrames.push(callback);
            return animationFrames.length;
        })
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
        function (type) {
            contextTypes.push(type);
            if (String(type) != "2d") {
                throw new Error("Unexpected GPU context request: " + type);
            }
            const context = createContext(this);
            contexts.push(context);
            return /** @type {any} */ (context);
        }
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
        function (callback, type) {
            callback(new Blob(["png"], { type: type ?? "image/png" }));
        }
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
        "data:image/png;base64,canvas2d"
    );
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

/** @param {string} view @returns {import("./view/viewUtilTypes.js").ViewSelector} */
const track = (view) => ({ scope: [], view });

test("materialized motion resizes nested groups and reverses from the painted bounds", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, 0, 240, 100)
    );
    const style = document.createElement("style");
    style.textContent = ".canvas-wrapper { padding: 0; border: 0 solid; }";
    document.head.append(style);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const api = await embed(
        container,
        {
            padding: 0,
            spacing: 0,
            data: { values: [{}] },
            hconcat: [
                {
                    name: "sidebar",
                    spacing: 0,
                    hconcat: [
                        {
                            name: "group",
                            spacing: 0,
                            hconcat: [
                                {
                                    name: "hide",
                                    width: 40,
                                    height: 40,
                                    mark: "rect",
                                },
                                {
                                    name: "keep",
                                    width: 40,
                                    height: 40,
                                    mark: "rect",
                                },
                            ],
                        },
                    ],
                },
                { name: "data", width: "container", height: 40, mark: "rect" },
            ],
        },
        { renderer: "canvas" }
    );
    try {
        const visibility = api.views.get(track("hide")).visibility;
        /** @param {string} name */
        const bounds = (name) => api.views.getLayoutBounds(track(name));
        const root = /** @type {import("./view/view.js").default} */ (
            api.debug.getViewRoot()
        );
        runAnimationFrame(0);
        const initial = bounds("data");
        const arrange = vi.spyOn(root, "arrange");

        await visibility.setOverride(false);
        runAnimationFrame(16);
        expect(bounds("hide")).toBeUndefined();
        expect(bounds("data")).toEqual(initial);
        runAnimationFrame(126);
        const displayed = bounds("data");
        expect(displayed.x).toBeCloseTo(45);
        expect(displayed.x + displayed.width).toBe(initial.x + initial.width);
        expect(bounds("group").width).toBeCloseTo(displayed.x);
        expect(bounds("sidebar").width).toBeCloseTo(displayed.x);
        expect(bounds("keep").x).toBeCloseTo(5);
        expect(arrange).toHaveBeenCalledOnce();

        await visibility.setOverride(false);
        runAnimationFrame(142);
        const continued = bounds("data");
        expect(continued.x).toBeLessThan(displayed.x);

        await visibility.setOverride(true);
        runAnimationFrame(158);
        expect(bounds("data")).toEqual(continued);
        runAnimationFrame(378);
        expect(bounds("data")).toEqual(initial);
    } finally {
        api.finalize();
        container.remove();
        style.remove();
    }
});

test("content-height visibility changes grow before motion and shrink after it", async () => {
    /** @type {ResizeObserverCallback} */
    let reportPixels;
    vi.stubGlobal(
        "ResizeObserver",
        class {
            /** @param {ResizeObserverCallback} callback */
            constructor(callback) {
                this.callback = callback;
            }
            /** @param {Element} _element @param {ResizeObserverOptions} [options] */
            observe(_element, options) {
                if (options?.box === "device-pixel-content-box") {
                    reportPixels = this.callback;
                }
            }
            disconnect() {}
        }
    );
    const container = document.createElement("div");
    document.body.appendChild(container);
    const api = await embed(
        container,
        {
            padding: 0,
            spacing: 0,
            data: { values: [{}] },
            vconcat: ["top", "middle", "bottom"].map((name) => ({
                name,
                width: name === "bottom" ? 120 : 100,
                height: 40,
                mark: "rect",
            })),
        },
        { renderer: "canvas" }
    );
    try {
        const canvas = container.querySelector("canvas");
        const { visibility } = api.views.get(track("middle"));
        const bottomY = () => api.views.getLayoutBounds(track("bottom")).y;
        const height = () => api.getLogicalCanvasSize().height;
        runAnimationFrame(0);

        await visibility.setOverride(false);
        runAnimationFrame(16);
        expect(height()).toBe(120);
        expect(bottomY()).toBe(80);
        runAnimationFrame(126);
        expect(bottomY()).toBeCloseTo(45);

        await api.imageExport.raster({ pixelRatio: 1 });
        expect(contexts.at(-1).canvas.height).toBe(80);
        expect(canvas.height).toBe(120);
        expect(bottomY()).toBeCloseTo(45);

        await visibility.setOverride(true);
        runAnimationFrame(142);
        expect(bottomY()).toBeCloseTo(45);
        runAnimationFrame(362);
        expect(bottomY()).toBe(80);
        expect(height()).toBe(120);

        await visibility.setOverride(false);
        runAnimationFrame(378);
        runAnimationFrame(598);
        expect(bottomY()).toBe(40);
        expect(canvas.height).toBe(80);

        await visibility.setOverride(true);
        runAnimationFrame(614);
        expect(bottomY()).toBe(40);
        expect(canvas.height).toBe(120);

        // The observer can correct backing pixel rounding after canvas growth.
        reportPixels(
            [
                {
                    target: canvas,
                    contentRect: new DOMRect(0, 0, 120, 120),
                    borderBoxSize: [],
                    contentBoxSize: [],
                    devicePixelContentBoxSize: [
                        { inlineSize: 120, blockSize: 121 },
                    ],
                },
            ],
            /** @type {ResizeObserver} */ ({})
        );
        runAnimationFrame(724);
        expect(bottomY()).toBeCloseTo(75, 0);
        runAnimationFrame(834);
        expect(bottomY()).toBeCloseTo(80, 0);

        // A width change settles immediately and releases the height reservation.
        await api.views.get(track("bottom")).visibility.setOverride(false);
        runAnimationFrame(850);
        expect(api.getLogicalCanvasSize()).toEqual({ width: 100, height: 80 });
    } finally {
        api.finalize();
        container.remove();
    }
});

test.each([
    { layoutTransitions: false, reducedMotion: false },
    { layoutTransitions: true, reducedMotion: true },
])(
    "settles layout immediately with layoutTransitions=$layoutTransitions and reduced motion=$reducedMotion",
    async ({ layoutTransitions, reducedMotion }) => {
        vi.stubGlobal("matchMedia", (/** @type {string} */ query) => ({
            matches:
                reducedMotion && query === "(prefers-reduced-motion: reduce)",
            addEventListener() {},
            removeEventListener() {},
        }));

        const container = document.createElement("div");
        document.body.appendChild(container);
        const api = await embed(
            container,
            {
                padding: 0,
                spacing: 0,
                data: { values: [{}] },
                vconcat: ["hide", "keep"].map((name) => ({
                    name,
                    width: 120,
                    height: 40,
                    mark: "rect",
                })),
            },
            { renderer: "canvas", layoutTransitions }
        );
        try {
            runAnimationFrame(0);
            expect(api.getLogicalCanvasSize().height).toBe(80);

            await api.views.get(track("hide")).visibility.setOverride(false);
            runAnimationFrame(16);
            expect(api.getLogicalCanvasSize().height).toBe(40);
            expect(api.views.getLayoutBounds(track("keep")).y).toBe(0);
        } finally {
            api.finalize();
            container.remove();
        }
    }
);

test("reordered drawing remains clipped to a scroll viewport during interruption", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const api = await embed(
        container,
        {
            padding: 0,
            spacing: 0,
            data: { values: [{}] },
            hconcat: [
                {
                    name: "tracks",
                    viewportHeight: 60,
                    spacing: 0,
                    vconcat: ["top", "middle", "bottom"].map((name) => ({
                        name,
                        width: 80,
                        height: 40,
                        mark: { type: "rect", clip: true },
                    })),
                },
                { width: 40, height: 60, mark: "rect" },
            ],
        },
        { renderer: "canvas" }
    );
    try {
        runAnimationFrame(0);
        const initial = api.views.getLayoutBounds(track("top"));
        const ctx = contexts[0];
        await api.views.move(track("top"), { index: 2 });
        runAnimationFrame(16);
        ctx.rect.mockClear();
        runAnimationFrame(71);
        const clip = ctx.rect.mock.calls.find((args) => {
            const [, y, , height] = /** @type {number[]} */ (args);
            return y > 45 && y < 50 && Math.abs(y + height - 60) < 1;
        });
        const [x, y, width, height] = /** @type {number[]} */ (clip);
        expect(api.views.getLayoutBounds(track("top"))).toEqual({
            x,
            y,
            width,
            height,
        });
        await api.views.move(track("top"), { index: 0 });
        ctx.rect.mockClear();
        runAnimationFrame(103);
        expect(ctx.rect.mock.calls).toContainEqual(clip);
        runAnimationFrame(323);
        expect(api.views.getLayoutBounds(track("top"))).toEqual(initial);
    } finally {
        api.finalize();
        container.remove();
    }
});

test("layout subscribers follow a fixed-size reorder through the final frame", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const api = await embed(
        container,
        {
            padding: 0,
            spacing: 0,
            data: { values: [{}] },
            vconcat: ["top", "middle", "bottom"].map((name) => ({
                name,
                width: 100,
                height: 40,
                mark: "rect",
            })),
        },
        { renderer: "canvas" }
    );
    try {
        runAnimationFrame(0);
        const bottom = api.views.get(track("bottom"));
        const bounds = vi.fn(() => api.views.getLayoutBounds(bottom).y);
        const unsubscribe = api.views.subscribeToLayout(bounds);
        await api.views.move(bottom, { index: 0 });
        runAnimationFrame(16);
        runAnimationFrame(126);
        runAnimationFrame(236);

        expect(bounds.mock.results.map(({ value }) => value)).toEqual([
            80, 10, 0,
        ]);
        unsubscribe();
        await api.views.move(bottom, { index: 2 });
        runAnimationFrame(252);
        expect(bounds).toHaveBeenCalledTimes(3);
    } finally {
        api.finalize();
        container.remove();
    }
});

test("reorder pauses new canvas gestures while preserving releases", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const api = await embed(
        container,
        {
            padding: 0,
            spacing: 0,
            data: { values: [{}] },
            vconcat: ["top", "middle", "bottom"].map((name) => ({
                name,
                width: 100,
                height: 40,
                mark: "rect",
            })),
        },
        { renderer: "canvas" }
    );
    try {
        const canvas = container.querySelector("canvas");
        installPointerCapture(canvas);
        vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(100);
        vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(120);
        const root = /** @type {import("./view/view.js").default} */ (
            api.debug.getViewRoot()
        );
        const wheel = vi.fn();
        const press = vi.fn();
        const release = vi.fn();
        const click = vi.fn();
        for (const view of root
            .getDescendants()
            .filter((view) => view.name === "top" || view.name === "middle")) {
            view.addInteractionListener("wheel", () => wheel(view.name));
            view.addInteractionListener("mousedown", (event) => {
                press(view.name);
                if (view.name === "middle") {
                    startPointerDrag(event.mouseEvent, {
                        onMove: () => {},
                        onRelease: release,
                    });
                }
            });
        }
        root.addInteractionListener("click", click, true);
        const point = { clientX: 50, clientY: 60 };
        const dispatchWheel = () =>
            canvas.dispatchEvent(
                new WheelEvent("wheel", {
                    ...point,
                    deltaY: 12,
                    cancelable: true,
                })
            );
        runAnimationFrame(0);
        dispatchWheel();
        expect(wheel).toHaveBeenLastCalledWith("middle");
        wheel.mockClear();
        canvas.dispatchEvent(createPointerEvent("pointerdown", point));
        expect(canvas.hasPointerCapture(1)).toBe(true);
        press.mockClear();

        await api.views.move(track("bottom"), { index: 0 });
        runAnimationFrame(16);
        expect(api.views.getLayoutBounds(track("middle")).y).toBe(40);
        dispatchWheel();
        canvas.dispatchEvent(createPointerEvent("pointerup", point));
        canvas.dispatchEvent(createPointerEvent("pointerdown", point));
        canvas.dispatchEvent(
            createPointerEvent("pointerdown", {
                ...point,
                pointerType: "touch",
            })
        );
        expect(wheel).not.toHaveBeenCalled();
        expect(press).not.toHaveBeenCalled();
        expect(release).toHaveBeenCalledOnce();
        expect(canvas.hasPointerCapture(1)).toBe(false);

        runAnimationFrame(236);
        canvas.dispatchEvent(new MouseEvent("click", { ...point, detail: 1 }));
        expect(click).not.toHaveBeenCalled();
        dispatchWheel();
        canvas.dispatchEvent(createPointerEvent("pointerdown", point));
        canvas.dispatchEvent(new MouseEvent("click", { ...point, detail: 1 }));
        expect(click).toHaveBeenCalledOnce();
        expect(wheel).toHaveBeenLastCalledWith("top");
        expect(press).toHaveBeenLastCalledWith("top");
    } finally {
        api.finalize();
        container.remove();
    }
});

test("immediate exports use the updated canvas dimensions", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const genomeSpy = new GenomeSpy(
        container,
        {
            params: [{ name: "trackWidth", value: 100 }],
            data: { values: [{}] },
            padding: 0,
            width: { expr: "trackWidth" },
            height: 20,
            mark: "rect",
        },
        { renderer: "canvas" }
    );
    try {
        expect(await genomeSpy.launch()).toBe(true);
        expect(genomeSpy.getLogicalCanvasSize().width).toBe(100);
        const width = genomeSpy.getParam("trackWidth");
        const arrange = vi.spyOn(genomeSpy.viewRoot, "arrange");

        width.setValue(120);
        const { blob } = await genomeSpy.exportSvg();
        const text = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.readAsText(blob);
        });
        expect(text).toContain('viewBox="0 0 120 20"');
        expect(arrange).toHaveBeenCalledOnce();

        arrange.mockClear();
        width.setValue(140);
        await genomeSpy.exportRaster({ pixelRatio: 1 });
        expect(contexts.at(-1).canvas.width).toBe(140);
        expect(arrange).toHaveBeenCalledOnce();
    } finally {
        genomeSpy.destroy();
        container.remove();
    }
});

test("picking observes a scroll offset before the next animation frame", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const api = await embed(
        container,
        {
            padding: 0,
            vconcat: [
                {
                    spacing: 0,
                    viewportHeight: 80,
                    vconcat: ["top", "bottom"].map((id) => ({
                        data: { values: [{ id }] },
                        width: 120,
                        height: 80,
                        mark: { type: "rect", tooltip: { handler: "default" } },
                    })),
                },
            ],
        },
        { renderer: "canvas" }
    );
    try {
        flushAnimationFrames(1);
        const bar =
            /** @type {import("./view/gridView/scrollbar.js").default} */ (
                /** @type {import("./view/view.js").default} */ (
                    api.debug.getViewRoot()
                )
                    .getDescendants()
                    .find((view) => view.name === "scrollbar-vertical")
            );
        const canvas = container.querySelector("canvas");
        vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(120);
        vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(80);
        const marks = api.views.root().marks;
        const point = { x: 30, y: 30 };
        expect(await marks.pick(point)).toMatchObject({
            status: "hit",
            hit: { datum: { id: "top" } },
        });

        bar.setViewportOffset(80);
        expect(await marks.pick(point)).toMatchObject({
            status: "hit",
            hit: { datum: { id: "bottom" } },
        });
    } finally {
        api.finalize();
        container.remove();
    }
});

test("replays matching export layouts after a scroll", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const api = await embed(
        container,
        {
            padding: 0,
            vconcat: [
                {
                    spacing: 0,
                    viewportHeight: 80,
                    vconcat: ["top", "bottom"].map((id) => ({
                        data: { values: [{ id }] },
                        width: 120,
                        height: 80,
                        mark: "rect",
                        encoding: {
                            fill: { value: id === "top" ? "red" : "blue" },
                        },
                    })),
                },
            ],
        },
        { renderer: "canvas" }
    );
    try {
        flushAnimationFrames(1);
        const root = /** @type {import("./view/view.js").default} */ (
            api.debug.getViewRoot()
        );
        const bar =
            /** @type {import("./view/gridView/scrollbar.js").default} */ (
                root
                    .getDescendants()
                    .find((view) => view.name === "scrollbar-vertical")
            );
        bar.setViewportOffset(80);
        const arrange = vi.spyOn(root, "arrange");
        await api.imageExport.raster({ pixelRatio: 1 });
        expect(contexts.at(-1).fillRect).toHaveBeenCalled();
        const { blob } = await api.imageExport.svg();
        const contents = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.readAsText(blob);
        });
        const template = document.createElement("template");
        template.innerHTML = String(contents);
        const top = template.content.querySelector('g[fill="red"]');
        const bottom = template.content.querySelector('g[fill="blue"]');
        expect(top.getAttribute("clip-path")).toBeTruthy();
        expect(
            Number(bottom.querySelector("rect").getAttribute("y"))
        ).toBeCloseTo(0, 0);
        expect(Number(top.querySelector("rect").getAttribute("y"))).toBeCloseTo(
            -80,
            0
        );
        await api.imageExport.analyzeSvg();
        expect(api.exportCanvas()).toBe("data:image/png;base64,canvas2d");
        expect(arrange).not.toHaveBeenCalled();

        await api.imageExport.raster({ pixelRatio: 2 });
        expect(contexts.at(-1).canvas.width).toBe(240);
        expect(contexts.at(-1).canvas.height).toBe(160);
        expect(arrange).not.toHaveBeenCalled();

        await api.imageExport.raster({ logicalWidth: 140, pixelRatio: 2 });
        expect(contexts.at(-1).canvas.width).toBe(280);
        expect(arrange).toHaveBeenCalledTimes(2);
        expect(api.getLogicalCanvasSize().width).toBe(120);
        expect(bar.viewportOffset).toBe(80);
    } finally {
        api.finalize();
        container.remove();
    }
});

test("restores interactive scroll geometry before raster encoding completes", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const genomeSpy = new GenomeSpy(
        container,
        {
            padding: 0,
            data: { values: [{}] },
            vconcat: [
                {
                    name: "scroll",
                    width: 120,
                    height: 300,
                    viewportHeight: { px: 80, anchor: "end" },
                    mark: "rect",
                },
            ],
        },
        { renderer: "canvas" }
    );
    /** @type {BlobCallback | undefined} */
    let finishEncoding;
    try {
        expect(await genomeSpy.launch()).toBe(true);
        const bar =
            /** @type {import("./view/gridView/scrollbar.js").default} */ (
                genomeSpy.viewRoot
                    .getDescendants()
                    .find((view) => view.name === "scrollbar-vertical")
            );
        const track = bar.dataParent;
        bar.setViewportOffset(120);
        const previous = track.layoutCoords.snapshot();
        const canvasSize = genomeSpy.getLogicalCanvasSize();
        const rootBounds = genomeSpy.viewRoot.layoutCoords.snapshot();
        vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementationOnce(
            function (callback) {
                finishEncoding = callback;
            }
        );
        const exported = genomeSpy.exportRaster({
            logicalWidth: 240,
            logicalHeight: 160,
            pixelRatio: 1.25,
        });
        await vi.waitFor(() => expect(finishEncoding).toBeTypeOf("function"));

        expect(genomeSpy.getLogicalCanvasSize()).toEqual(canvasSize);
        expect(track.layoutCoords.snapshot()).toEqual(previous);
        expect(genomeSpy.viewRoot.layoutCoords.snapshot()).toEqual(rootBounds);
        expect(bar.viewportOffset).toBe(120);

        bar.setViewportOffset(150);
        expect(track.layoutCoords.snapshot().y).toBe(previous.y - 30);
        finishEncoding(new Blob(["png"], { type: "image/png" }));
        await exported;
        expect(bar.viewportOffset).toBe(150);
    } finally {
        genomeSpy.destroy();
        container.remove();
    }
});

test("immediate draws rearrange step-sized content inside a fixed viewport", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const genomeSpy = new GenomeSpy(
        container,
        {
            params: [{ name: "gap", value: 0 }],
            data: { values: [{ x: 0 }, { x: 1 }] },
            padding: 0,
            vconcat: [
                {
                    name: "track",
                    width: { step: 10, for: "position" },
                    viewportWidth: 15,
                    height: 20,
                    mark: "rect",
                    encoding: {
                        x: {
                            field: "x",
                            type: "nominal",
                            axis: null,
                            scale: { zoom: true, padding: { expr: "gap" } },
                        },
                    },
                },
            ],
        },
        { renderer: "canvas" }
    );
    try {
        expect(await genomeSpy.launch()).toBe(true);
        flushAnimationFrames(1);
        const canvasSize = genomeSpy.getLogicalCanvasSize();
        const track = genomeSpy.viewRoot
            .getDescendants()
            .find((view) => view.name === "track");
        const scale = track.getScaleResolution("x");
        expect(canvasSize.width).toBe(15);
        expect(track.layoutCoords.width).toBeCloseTo(20);

        const renderImmediately = track.context.renderImmediately;
        const render = vi
            .spyOn(track.context, "renderImmediately")
            .mockImplementation(() => {
                renderImmediately();
                expect(track.layoutCoords.width).toBeCloseTo(25);
            });
        // The zoom draws synchronously after the transaction updates band spacing.
        const zoom = track.paramRuntime.runInTransaction(() => {
            genomeSpy.getParam("gap").setValue(0.5);
            return scale.zoomToViewport([0, 2], { renderImmediately: true });
        });
        expect(render).toHaveBeenCalledOnce();
        expect(genomeSpy.getLogicalCanvasSize()).toEqual(canvasSize);
        await zoom;
    } finally {
        genomeSpy.destroy();
        container.remove();
    }
});

test("canvas height settles for fractional width and device pixel ratio", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const style = document.createElement("style");
    style.textContent = ".canvas-wrapper { padding: 0; border: 0 solid; }";
    document.head.appendChild(style);
    let width = 801.25;
    /** @type {() => void} */
    let resizeHost;
    vi.stubGlobal("devicePixelRatio", 1.25);
    vi.stubGlobal(
        "ResizeObserver",
        class {
            /** @param {() => void} callback */
            constructor(callback) {
                this.callback = callback;
            }
            /** @param {Element} element */
            observe(element) {
                if (element === container) resizeHost = this.callback;
            }
            disconnect() {}
        }
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
        () => new DOMRect(0, 0, width, 0)
    );

    const api = await embed(
        container,
        {
            data: { values: [{}] },
            padding: 0,
            spacing: 20,
            vconcat: [
                {
                    spacing: 15,
                    hconcat: ["rna", "atac"].map((name) => ({
                        name,
                        mark: "point",
                        width: "container",
                        aspectRatio: 1,
                    })),
                },
                {
                    name: "counts",
                    mark: "rect",
                    width: "container",
                    height: 160,
                },
            ],
        },
        { renderer: "canvas" }
    );

    try {
        for (const hostWidth of [801.25, 551.5]) {
            const previousWidth = api.getLogicalCanvasSize().width;
            width = hostWidth;
            resizeHost();
            expect(api.getLogicalCanvasSize().width).toBe(previousWidth);
            flushAnimationFrames(1);

            const side = (width - 15) / 2;
            expect(
                api.views.getLayoutBounds({ scope: [], view: "rna" })
            ).toMatchObject({
                width: side,
                height: side,
            });
            expect(
                api.views.getLayoutBounds({ scope: [], view: "counts" })
            ).toMatchObject({
                y: side + 20,
                height: 160,
            });
            expect(container.querySelector("canvas").style.height).toBe(
                `${side + 20 + 160}px`
            );
        }
    } finally {
        api.finalize();
        style.remove();
        container.remove();
    }
});

test("restores saved visibility before layout and retains data and selection through later toggles", async () => {
    /** @type {import("./view/viewUtilTypes.js").ViewSelector} */
    const coverage = { scope: [], view: "coverage" };
    /** @type {import("./view/viewUtilTypes.js").ViewSelector} */
    const detail = { scope: [], view: "detail" };
    /** @type {import("./spec/root.js").RootSpec} */
    const spec = {
        width: 200,
        height: 100,
        data: { values: [{}] },
        params: [{ name: "showDetail", value: false }],
        vconcat: [
            {
                name: "coverage",
                data: {
                    url: "coverage.csv",
                    format: { parse: { x: "number" } },
                },
                mark: "point",
                encoding: {
                    x: { field: "x", type: "quantitative", axis: null },
                },
                params: [
                    {
                        name: "brush",
                        select: { type: "interval", encodings: ["x"] },
                    },
                ],
            },
            { name: "detail", visible: { expr: "showDetail" }, mark: "point" },
            { mark: "point" },
        ],
    };
    const fetch = vi.fn(async () => new Response("x\n2\n5\n"));
    vi.stubGlobal("fetch", fetch);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const first = await embed(container, structuredClone(spec), {
        renderer: "canvas",
    });
    const old = first.views.get(coverage).visibility;
    await old.setOverride(false);
    if (old.override === undefined) throw new Error("Expected a saved choice.");
    const saved = { ...coverage, visible: old.override };
    first.finalize();
    expect(() => old.override).toThrow(/finalized/);
    await expect(old.setOverride(true)).rejects.toThrow(/finalized/);
    expect(fetch).toHaveBeenCalledTimes(1);

    const api = await embed(container, structuredClone(spec), {
        renderer: "canvas",
        initialVisibilityOverrides: [
            saved,
            { ...detail, visible: true },
            { scope: [], view: "missing", visible: false },
        ],
    });
    try {
        const track = api.views.get(coverage);
        const { visibility } = track;
        expect(visibility.override).toBe(false);
        expect(api.views.getLayoutBounds(track)).toBeUndefined();
        const detailVisibility = api.views.get(detail).visibility;
        expect(detailVisibility.staticDefault).toBeUndefined();
        expect(detailVisibility.locallyVisible).toBe(false);
        await expect(detailVisibility.setOverride(true)).rejects.toThrow(
            /expression/
        );
        expect(fetch).toHaveBeenCalledTimes(1);

        const started = Promise.withResolvers();
        const ready = Promise.withResolvers();
        fetch.mockImplementationOnce(async () => {
            started.resolve();
            await ready.promise;
            return new Response("x\n2\n5\n");
        });
        const settled = vi.fn();
        const reveal = visibility.setOverride(undefined).then(settled);
        await started.promise;
        expect(settled).not.toHaveBeenCalled();
        ready.resolve();
        await reveal;
        expect(track.data.read({ scope: "all", limit: 3 }).rows).toHaveLength(
            2
        );
        const brush = intervalSelection({ x: [2, 4] });
        track.params.get("brush").setValue(brush);

        await visibility.setOverride(false);
        flushAnimationFrames(2);
        expect(api.views.getLayoutBounds(track)).toBeUndefined();
        await visibility.setOverride(true);
        flushAnimationFrames(2);
        expect(api.views.getLayoutBounds(track)).toBeDefined();
        expect(api.views.get(coverage).visibility).toBe(visibility);
        expect(track.params.get("brush").getValue()).toEqual(brush);
        expect(fetch).toHaveBeenCalledTimes(2);

        await visibility.setOverride(false);
        await api.views.remove(track);
        const replacement = await api.views.insert("root", {
            name: "coverage",
            mark: "point",
        });
        expect(replacement.visibility.locallyVisible).toBe(true);
        expect(replacement.visibility.override).toBeUndefined();
        expect(() => visibility.locallyVisible).toThrow(/removed view/);
    } finally {
        api.finalize();
        container.remove();
    }
});

test("keeps a shared data-loading error visible after launch", async () => {
    const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
    vi.stubGlobal(
        "fetch",
        vi.fn(
            async () =>
                new Response("", { status: 404, statusText: "Not Found" })
        )
    );
    const container = document.createElement("div");
    document.body.appendChild(container);
    const onError = vi.fn();
    const genomeSpy = new GenomeSpy(
        container,
        {
            width: 200,
            height: 100,
            // A root concat owns its shared data without an implicit wrapper.
            data: { url: "missing.csv" },
            vconcat: [{ mark: "point" }, { mark: "point" }],
        },
        { renderer: "canvas", onError }
    );

    try {
        expect(await genomeSpy.launch()).toBe(true);
        expect(onError).not.toHaveBeenCalled();
        expect(
            container.querySelector(".loading-indicators .error")?.textContent
        ).toContain("Could not load data: missing.csv. Reason: 404 Not Found");
        expect(consoleError).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                message:
                    "Could not load data: missing.csv. Reason: 404 Not Found",
            })
        );
    } finally {
        genomeSpy.destroy();
        container.remove();
    }
});

test("reports canonical source outcomes through the embed API until final disposal", async () => {
    const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
    const fetchData = vi.fn(
        async () => new Response("", { status: 404, statusText: "Not Found" })
    );
    vi.stubGlobal("fetch", fetchData);
    const container = document.createElement("div");
    const data = { url: "missing.csv" };
    const api = await embed(
        container,
        {
            vconcat: [
                { name: "first", width: 200, height: 100, data, mark: "point" },
                {
                    name: "second",
                    width: 200,
                    height: 100,
                    data: { ...data },
                    mark: "point",
                },
            ],
        },
        {
            renderer: "canvas",
            getSpecOrigin: (fragment) =>
                fragment === data ? "/vconcat/0/data" : undefined,
        }
    );

    try {
        const [entry] = api.dataLoading.getSnapshot();
        expect(api.dataLoading.getSnapshot()).toHaveLength(1);
        expect(entry).toMatchObject({
            status: "error",
            origin: "/vconcat/0/data",
            errorPhase: "request",
        });
        expect(fetchData).toHaveBeenCalledOnce();
        expect(consoleError).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                message:
                    "Could not load data: missing.csv. Reason: 404 Not Found",
            })
        );
        expect(
            container.querySelectorAll(".loading-indicators .error")
        ).toHaveLength(2);
        const changed = vi.fn();
        const unsubscribe = api.dataLoading.subscribe(changed);
        expect(changed).not.toHaveBeenCalled();

        // Removing the canonical source's original owner must preserve its live consumer.
        await api.views.remove(api.views.get({ scope: [], view: "first" }));
        expect(api.dataLoading.getSnapshot()).toEqual([entry]);
        expect(changed).not.toHaveBeenCalled();
        expect(
            container.querySelectorAll(".loading-indicators .error")
        ).toHaveLength(1);

        await api.views.remove(api.views.get({ scope: [], view: "second" }));
        expect(api.dataLoading.getSnapshot()).toEqual([]);
        expect(changed).toHaveBeenCalledExactlyOnceWith({
            type: "remove",
            sourceId: entry.sourceId,
        });
        unsubscribe();
    } finally {
        api.finalize();
    }
    expect(() => api.dataLoading.getSnapshot()).toThrow("finalized embed");
    expect(() => api.dataLoading.subscribe(() => {})).toThrow(
        "finalized embed"
    );
});

test("keeps main and lookup outcomes independent and replaces errors after a new load", async () => {
    const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url) =>
            url === "main.csv"
                ? new Response("key\n1")
                : new Response("", { status: 404, statusText: "Not Found" })
        )
    );
    const container = document.createElement("div");
    const api = await embed(
        container,
        {
            width: 200,
            height: 100,
            data: { url: "main.csv" },
            transform: [
                {
                    type: "lookup",
                    from: { url: "side.csv" },
                    key: "key",
                    fields: ["key"],
                    values: ["label"],
                },
            ],
            mark: "point",
        },
        { renderer: "canvas" }
    );

    try {
        expect(
            api.dataLoading
                .getSnapshot()
                .map((entry) => entry.status)
                .sort()
        ).toEqual(["complete", "error"]);
        expect(
            container.querySelector(".loading-indicators .error").textContent
        ).toContain("side.csv");
        expect(consoleError).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                message: "Could not load data: side.csv. Reason: 404 Not Found",
            })
        );
        const changed = vi.fn();
        api.dataLoading.subscribe(changed);
        const subscriberError = new Error("Host listener failed");
        const report = vi.fn();
        vi.stubGlobal("reportError", report);
        const stopFailing = api.dataLoading.subscribe((change) => {
            if (change.type === "update") change.entry.status = "error";
            throw subscriberError;
        });
        const root = /** @type {import("./view/view.js").default} */ (
            api.debug.getViewRoot()
        );
        const side = root.context.dataFlow.dataSources.find(
            (source) =>
                root.context.dataFlow.loadingStatusRegistry.getSource(source)
                    ?.status === "error"
        );
        vi.stubGlobal(
            "fetch",
            vi.fn(
                async (url) =>
                    new Response(
                        url === "main.csv" ? "key\n1" : "key,label\n1,A"
                    )
            )
        );
        await side.load();
        await vi.waitFor(() =>
            expect(
                api.dataLoading
                    .getSnapshot()
                    .every((entry) => entry.status === "complete")
            ).toBe(true)
        );
        stopFailing();
        expect(report).toHaveBeenCalledWith(subscriberError);
        const sideId =
            root.context.dataFlow.loadingStatusRegistry.getSource(
                side
            ).sourceId;
        const updates = changed.mock.calls
            .map(([change]) => change)
            .filter((change) => change.entry.sourceId === sideId);
        expect(
            updates.map(({ entry }) => entry.activity?.phase ?? entry.status)
        ).toEqual(["loading", "processing", "complete"]);
        expect(updates.at(-1).entry).not.toHaveProperty("message");
        expect(updates.at(-1).entry).not.toHaveProperty("errorPhase");
        expect(
            container.querySelector(".loading-indicators .error")
        ).toBeNull();

        // Public entries are detached from the source of truth and other listeners.
        const snapshot = api.dataLoading.getSnapshot();
        snapshot[0].status = "error";
        expect(
            api.dataLoading
                .getSnapshot()
                .every((entry) => entry.status === "complete")
        ).toBe(true);

        const { loadingStatusRegistry: registry, dataSources } =
            root.context.dataFlow;
        const main = dataSources.find((source) => source !== side);
        const label = () =>
            container
                .querySelector(".loading-indicators .loading span")
                .textContent.trim();
        registry.setSource(side, "loading");
        registry.setSourceActivity(side, { phase: "index" });
        expect(label()).toBe("Loading index...");
        registry.setSourceActivity(side, {
            phase: "download",
            bytes: { received: 46, total: 100 },
        });
        expect(label()).toBe("Loading (46%)");
        registry.setSource(main, "loading");
        registry.setSourceActivity(side, { phase: "index" });
        expect(label()).toBe("Loading...");
        registry.setSourceActivity(main, { phase: "index" });
        expect(label()).toBe("Loading index...");
        registry.setSourceActivity(side, { phase: "processing" });
        expect(label()).toBe("Loading...");
        registry.setSourceActivity(main, { phase: "processing" });
        expect(label()).toBe("Processing...");

        changed.mockClear();
        api.finalize();
        expect(changed).not.toHaveBeenCalled();
    } finally {
        api.finalize();
    }
});

test("deduplicates matching loading indicators within a layered panel", async () => {
    const container = document.createElement("div");
    const api = await embed(
        container,
        {
            data: { values: [{ x: 1 }] },
            width: 160,
            height: 50,
            vconcat: [
                {
                    layer: [
                        { mark: "point" },
                        { mark: "point", data: { values: [{ x: 2 }] } },
                    ],
                },
                { mark: "point" },
            ],
        },
        { renderer: "canvas" }
    );

    try {
        const { context } = /** @type {import("./view/view.js").default} */ (
            api.debug.getViewRoot()
        );
        const {
            loadingStatusRegistry: registry,
            dataSources: [shared, layerOnly],
        } = context.dataFlow;
        const labels = () =>
            Array.from(
                container.querySelectorAll(".loading-indicators .loading"),
                (indicator) => indicator.textContent.trim()
            );

        registry.setSource(shared, "loading");
        registry.setSource(layerOnly, "loading");
        expect(labels()).toEqual(["Loading...", "Loading..."]);

        registry.setSourceActivity(layerOnly, {
            phase: "download",
            bytes: { received: 46, total: 100 },
        });
        expect(labels()).toEqual(["Loading...", "Loading (46%)", "Loading..."]);

        registry.setSourceActivity(shared, {
            phase: "download",
            bytes: { received: 93, total: 200 },
        });
        expect(labels()).toEqual(["Loading (46%)", "Loading (46%)"]);
        registry.setSource(shared, "complete");
        expect(labels()).toEqual(["Loading (46%)"]);
    } finally {
        api.finalize();
    }
});

test("overlapping processing indicators wait for the newest label to paint", async () => {
    const container = document.body.appendChild(document.createElement("div"));
    const api = await embed(
        container,
        {
            vconcat: [1, 2].map((x) => ({
                data: { values: [{ x }] },
                mark: "point",
            })),
        },
        { renderer: "canvas" }
    );
    try {
        vi.useFakeTimers({
            toFake: [
                "requestAnimationFrame",
                "cancelAnimationFrame",
                "setTimeout",
                "clearTimeout",
            ],
        });
        const { context } = /** @type {import("./view/view.js").default} */ (
            api.debug.getViewRoot()
        );
        const {
            loadingStatusRegistry: registry,
            dataSources: [first, second],
        } = context.dataFlow;
        const signal = new AbortController().signal;
        registry.setSource(first, "loading");
        registry.setSourceActivity(first, { phase: "processing" });
        vi.advanceTimersToNextFrame();

        registry.setSource(second, "loading");
        registry.setSourceActivity(second, { phase: "processing" });
        const painted = vi.fn();
        const handoff = context
            .waitForDataProcessingPaint(signal)
            .then(painted);
        vi.advanceTimersToNextFrame();
        await vi.advanceTimersByTimeAsync(0);
        expect(painted).not.toHaveBeenCalled();

        vi.advanceTimersToNextFrame();
        await handoff;
        expect(painted).toHaveBeenCalledOnce();
    } finally {
        api.finalize();
        container.remove();
        vi.useRealTimers();
    }
});

test.each([
    {
        phase: "formula evaluation",
        transform: [{ type: "formula", expr: "datum.missing", as: "value" }],
        path: ["expr"],
    },
    {
        phase: "aggregation",
        transform: [{ type: "aggregate", fields: ["missing"], ops: ["sum"] }],
        path: ["fields", 0],
    },
])(
    "reports $phase failures as processing errors",
    async ({ transform, path }) => {
        const data = { url: "valid.csv" };
        const side = { url: "side.csv" };
        vi.stubGlobal(
            "fetch",
            vi.fn(
                async (url) =>
                    new Response(
                        url === side.url ? "value,label\n1,A" : "value\n1"
                    )
            )
        );
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        const container = document.createElement("div");
        const onError = vi.fn();
        const api = await embed(
            container,
            {
                width: 200,
                height: 100,
                data,
                transform: [
                    {
                        type: "lookup",
                        from: side,
                        key: "value",
                        fields: ["value"],
                        values: ["label"],
                    },
                    .../** @type {import("./spec/transform.js").TransformParams[]} */ (
                        transform
                    ),
                ],
                mark: "point",
            },
            {
                renderer: "canvas",
                onError,
                getSpecOrigin: (fragment) => {
                    if (fragment === data) return "/data";
                    if (fragment === side) return "/transform/0/from";
                    if (fragment === transform[0]) return "/transform/1";
                },
            }
        );
        try {
            expect(api.dataLoading.getSnapshot()).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({
                        origin: "/data",
                        status: "error",
                        errorPhase: "processing",
                        errorLocation: { origin: "/transform/1", path },
                    }),
                    expect.objectContaining({
                        origin: "/transform/0/from",
                        status: "complete",
                    }),
                ])
            );
            expect(onError).not.toHaveBeenCalled();
            expect(container.querySelector(".message-box")).toBeNull();
            expect(
                container.querySelector(".loading-indicators .error")
                    .textContent
            ).toContain('Specification: "/transform/1"');
            expect(consoleError).toHaveBeenCalledExactlyOnceWith(
                expect.stringContaining('Specification: "/transform/1"'),
                expect.any(Error)
            );
            const root = /** @type {import("./view/view.js").default} */ (
                api.debug.getViewRoot()
            );
            const source = root.context.dataFlow.dataSources.find(
                (source) => source.origin === "/data"
            );
            const outcomes = vi.fn();
            api.dataLoading.subscribe(outcomes);
            await source.load();
            expect(
                outcomes.mock.calls.map(
                    ([{ entry }]) => entry.activity?.phase ?? entry.status
                )
            ).toEqual(["loading", "processing", "error"]);
            expect(consoleError).toHaveBeenCalledTimes(2);
        } finally {
            api.finalize();
        }
    }
);

test("launches, updates expressions, and repaints interactions without a GPU context", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const genomeSpy = new GenomeSpy(
        container,
        {
            width: 200,
            height: 100,
            padding: 0,
            params: [{ name: "offset", value: 0 }],
            data: {
                values: [
                    { x: 0.25, x2: 0.45 },
                    { x: 0.55, x2: 0.75 },
                ],
            },
            layer: [
                {
                    mark: "rect",
                    encoding: {
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: {
                                domain: [0, 1],
                                name: "canvas-x",
                                zoom: { extent: "unbounded" },
                            },
                            axis: null,
                        },
                        x2: { field: "x2" },
                        y: { value: 0.1 },
                        y2: { value: 0.4 },
                        fill: { value: "#123456" },
                    },
                },
                {
                    mark: {
                        type: "point",
                        xOffset: { expr: "offset" },
                    },
                    encoding: {
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: {
                                domain: [0, 1],
                                zoom: { extent: "unbounded" },
                            },
                            axis: null,
                        },
                        y: { value: 0.7 },
                        size: { value: 100 },
                        fill: { value: "#abcdef" },
                    },
                },
                {
                    mark: "rule",
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                        x2: { field: "x2" },
                        y: { value: 0.45 },
                        y2: { value: 0.55 },
                        color: { value: "#334455" },
                        size: { value: 2 },
                    },
                },
                {
                    mark: { type: "link", linkShape: "diagonal" },
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                        x2: { field: "x2" },
                        y: { value: 0.2 },
                        y2: { value: 0.8 },
                        color: { value: "#556677" },
                        size: { value: 2 },
                    },
                },
                {
                    mark: "text",
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                        y: { value: 0.9 },
                        text: { value: "A" },
                        color: { value: "#112233" },
                        size: { value: 12 },
                    },
                },
                {
                    mark: "arrow",
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                        x2: { field: "x2" },
                        y: { value: 0.6 },
                        y2: { value: 0.6 },
                        fill: { value: "#778899" },
                        size: { value: 4 },
                    },
                },
            ],
        },
        { renderer: "canvas" }
    );

    expect(await genomeSpy.launch()).toBe(true);
    genomeSpy.renderAll();

    expect(contextTypes).toEqual(["2d", "2d"]);
    expect(contexts).toHaveLength(2);
    expect(contexts[0].fillRect).toHaveBeenCalled();
    expect(contexts[0].arc).toHaveBeenCalledTimes(2);
    expect(contexts[0].bezierCurveTo).toHaveBeenCalledTimes(2);
    expect(contexts[0].fillText).toHaveBeenCalledTimes(2);
    expect(contexts[0].closePath).toHaveBeenCalled();
    expect(container.querySelectorAll("canvas")).toHaveLength(1);

    expect(() => genomeSpy.getParam("offset").setValue(5)).not.toThrow();
    flushAnimationFrames(2);

    const canvas = container.querySelector("canvas");
    if (!canvas) {
        throw new Error("Canvas surface was not created.");
    }
    installPointerCapture(canvas);
    vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(200);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(100);
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
        /** @type {DOMRect} */ (
            /** @type {unknown} */ ({
                left: 0,
                top: 0,
                width: 200,
                height: 100,
            })
        )
    );
    const xScale = genomeSpy.getNamedScaleResolutions().get("canvas-x");
    if (!xScale) {
        throw new Error("Named Canvas scale was not created.");
    }
    const initialDomain = xScale.getDomain().slice();
    const initialPaints = contexts[0].fillRect.mock.calls.length;

    canvas.dispatchEvent(
        new WheelEvent("wheel", {
            clientX: 100,
            clientY: 50,
            deltaY: 60,
            cancelable: true,
        })
    );
    flushAnimationFrames(4);

    expect(xScale.getDomain()).not.toEqual(initialDomain);
    expect(contexts[0].fillRect.mock.calls.length).toBeGreaterThan(
        initialPaints
    );

    const wheelDomain = xScale.getDomain().slice();
    const wheelPaints = contexts[0].fillRect.mock.calls.length;
    canvas.dispatchEvent(
        createPointerEvent("pointerdown", {
            button: 0,
            buttons: 1,
            clientX: 100,
            clientY: 50,
            bubbles: true,
        })
    );
    canvas.dispatchEvent(
        createPointerEvent("pointermove", {
            button: -1,
            buttons: 1,
            clientX: 120,
            clientY: 50,
            bubbles: true,
        })
    );
    canvas.dispatchEvent(
        createPointerEvent("pointerup", {
            button: 0,
            buttons: 0,
            clientX: 120,
            clientY: 50,
            bubbles: true,
        })
    );
    flushAnimationFrames(2);

    expect(xScale.getDomain()).not.toEqual(wheelDomain);
    expect(contexts[0].fillRect.mock.calls.length).toBeGreaterThan(wheelPaints);

    genomeSpy.destroy();
});

test("falls back automatically, picks data, updates live state, and exports", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const genomeSpy = new GenomeSpy(container, {
        width: 80,
        height: 40,
        padding: 0,
        params: [{ name: "showDetail", value: false }],
        datasets: { values: [{ x: 0.2, x2: 0.4 }] },
        layer: [
            {
                name: "dynamic",
                data: { name: "values" },
                mark: { type: "rect", tooltip: false },
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { domain: [0, 1] },
                        axis: null,
                    },
                    x2: { field: "x2" },
                    y: { value: 0.1 },
                    y2: { value: 0.4 },
                    fill: { value: "#123456" },
                },
            },
            {
                name: "initially-hidden",
                visible: { expr: "showDetail" },
                data: { values: [{}] },
                mark: "rect",
                encoding: {
                    x: { value: 0.5 },
                    x2: { value: 0.8 },
                    y: { value: 0.6 },
                    y2: { value: 0.9 },
                    fill: { value: "#abcdef" },
                },
            },
        ],
    });
    genomeSpy.viewVisibilityPredicate = () => true; // Expressions own their visibility.

    expect(await genomeSpy.launch()).toBe(true);
    genomeSpy.renderAll();

    expect(contextTypes).toContain("webgl2");
    expect(contextTypes.filter((type) => type == "2d")).toHaveLength(2);
    expect(container.querySelectorAll("canvas")).toHaveLength(1);
    expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("Canvas2D compatibility renderer")
    );

    const canvas = container.querySelector("canvas");
    if (!canvas) {
        throw new Error("Canvas surface was not created.");
    }
    installPointerCapture(canvas);
    vi.spyOn(canvas, "clientWidth", "get").mockReturnValue(80);
    vi.spyOn(canvas, "clientHeight", "get").mockReturnValue(40);
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(
        /** @type {DOMRect} */ (
            /** @type {unknown} */ ({
                left: 0,
                top: 0,
                width: 80,
                height: 40,
            })
        )
    );
    const click = vi.fn();
    genomeSpy.addEventListener("click", click);

    canvas.dispatchEvent(
        createPointerEvent("pointermove", {
            button: -1,
            buttons: 0,
            clientX: 20,
            clientY: 30,
            bubbles: true,
        })
    );
    flushAnimationFrames(2);
    expect(() => {
        canvas.dispatchEvent(
            createPointerEvent("pointerdown", {
                button: 0,
                buttons: 1,
                clientX: 20,
                clientY: 30,
                bubbles: true,
            })
        );
        canvas.dispatchEvent(
            createPointerEvent("pointerup", {
                button: 0,
                buttons: 0,
                clientX: 20,
                clientY: 30,
                bubbles: true,
            })
        );
        canvas.dispatchEvent(
            new MouseEvent("click", {
                clientX: 20,
                clientY: 30,
                bubbles: true,
            })
        );
    }).not.toThrow();
    expect(click).toHaveBeenCalledWith(
        expect.objectContaining({
            type: "click",
            viewPath: expect.arrayContaining(["dynamic"]),
            datum: expect.objectContaining({ x: 0.2, x2: 0.4 }),
        })
    );
    expect(contextTypes.filter((type) => type == "2d")).toHaveLength(2);

    contexts[0].fillRect.mockClear();
    genomeSpy.updateNamedData("values", [
        { x: 0.1, x2: 0.2 },
        { x: 0.7, x2: 0.9 },
    ]);
    flushAnimationFrames(2);
    expect(contexts[0].fillRect.mock.calls).toContainEqual([
        expect.closeTo(7.9),
        expect.closeTo(23.9),
        expect.closeTo(8.2),
        expect.closeTo(12.2),
    ]);
    expect(contexts[0].fillRect.mock.calls).toContainEqual([
        expect.closeTo(55.9),
        expect.closeTo(23.9),
        expect.closeTo(16.2),
        expect.closeTo(12.2),
    ]);
    expect(contexts[0].fillRect.mock.calls).not.toContainEqual([
        expect.closeTo(15.9),
        expect.closeTo(23.9),
        expect.closeTo(16.2),
        expect.closeTo(12.2),
    ]);

    contexts[0].fillRect.mockClear();
    const detail = genomeSpy.viewRoot
        .getDescendants()
        .find((view) => view.name === "initially-hidden");
    expect(detail.getDataReadout()).toBeUndefined();
    const toggle = genomeSpy.getParam("showDetail");
    toggle.setValue(true);
    await vi.waitFor(() =>
        expect(detail.getDataReadout()?.isPublicationReady()).toBe(true)
    );
    flushAnimationFrames(2);
    expect(contexts[0].fillRect.mock.calls).toContainEqual([
        expect.closeTo(39.9),
        expect.closeTo(3.9),
        expect.closeTo(24.2),
        expect.closeTo(12.2),
    ]);

    const detailPoint = { x: 50, y: 8 };
    expect(await genomeSpy.pick(detailPoint, detail)).toMatchObject({
        status: "hit",
    });

    const { blob } = await genomeSpy.exportRaster({
        logicalWidth: 40,
        logicalHeight: 20,
        pixelRatio: 2,
        background: null,
    });
    expect(blob.type).toBe("image/png");
    expect(contextTypes.filter((type) => type == "2d")).toHaveLength(3);
    expect(contexts[2].canvas.width).toBe(80);
    expect(contexts[2].canvas.height).toBe(40);
    expect(genomeSpy.exportCanvas()).toBe("data:image/png;base64,canvas2d");
    expect(contextTypes.filter((type) => type == "2d")).toHaveLength(4);

    const gpuContextRequests = contextTypes.filter(
        (type) => type != "2d"
    ).length;
    const svgResult = await genomeSpy.exportSvg({
        logicalWidth: 40,
        logicalHeight: 20,
        background: null,
        rasterization: { maxVectorInstances: 0, pixelRatio: 2 },
    });
    expect(svgResult.blob.type).toBe("image/svg+xml");
    expect(svgResult.warnings).toEqual([]);
    expect(svgResult.rasterized).toEqual([
        {
            targets: [{ markType: "rect", instanceCount: 1 }],
            reason: "instance-threshold",
            maxVectorInstances: 0,
            pixelRatio: 2,
        },
    ]);
    expect(contexts[4].canvas.width).toBe(80);
    expect(contexts[4].canvas.height).toBe(40);
    expect(contexts[5].drawImage).toHaveBeenCalledOnce();
    expect(contextTypes.filter((type) => type != "2d")).toHaveLength(
        gpuContextRequests
    );

    toggle.setValue(false);
    await genomeSpy.viewRoot.paramRuntime.whenPropagated();
    flushAnimationFrames(2);
    expect(await genomeSpy.pick(detailPoint)).toEqual({ status: "empty" });
    expect(detail.coords).toBeUndefined();
    expect(detail.getDataReadout().getItemCount()).toBe(1);
    genomeSpy.destroy();
    warn.mockRestore();
});

/** @param {number} count */
function flushAnimationFrames(count) {
    const start = performance.now();
    for (let i = 0; i < count; i++) {
        runAnimationFrame(start + (i + 1) * 16);
    }
}

/** @param {number} timestamp */
function runAnimationFrame(timestamp) {
    for (const callback of animationFrames.splice(0)) callback(timestamp);
}

/** @param {HTMLCanvasElement} canvas */
function createContext(canvas) {
    return {
        canvas,
        fillStyle: "#000000",
        strokeStyle: "#000000",
        globalAlpha: 1,
        globalCompositeOperation: "source-over",
        lineWidth: 1,
        lineCap: "butt",
        lineJoin: "miter",
        lineDashOffset: 0,
        font: "",
        textAlign: "start",
        textBaseline: "alphabetic",
        resetTransform: vi.fn(),
        clearRect: vi.fn(),
        setTransform: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: vi.fn(),
        rect: vi.fn(),
        roundRect: vi.fn(),
        clip: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        bezierCurveTo: vi.fn(),
        closePath: vi.fn(),
        setLineDash: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        scale: vi.fn(),
        measureText: vi.fn(() => ({ width: 1 })),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        fillText: vi.fn(),
        drawImage: vi.fn(),
    };
}
