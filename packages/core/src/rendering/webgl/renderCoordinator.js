import BufferedViewRenderingContext from "./bufferedViewRenderingContext.js";
import CompositeViewRenderingContext from "../../view/renderingContext/compositeViewRenderingContext.js";
import { createLayoutResult } from "../../view/layout/layoutResult.js";
import Rectangle from "../../view/layout/rectangle.js";
import { settleCanvasLayout } from "../canvasSizeHelper.js";
import {
    getPerformanceProfiler,
    measurePerformance,
} from "../../debug/performanceProfiler.js";

export default class RenderCoordinator {
    /** @type {import("../../view/view.js").default} */
    #viewRoot;
    /** @type {import("./gl/webGLHelper.js").default} */
    #glHelper;
    /** @type {import("./rendererResources.js").default} */
    #markAdapter;
    /** @type {() => string | undefined} */
    #getBackground;
    /** @type {(type: import("../../genomeSpy.js").BroadcastEventType, payload?: any) => void} */
    #broadcast;
    /** @type {(layout: import("../../view/layout/layoutResult.js").default) => void} */
    #onLayoutComputed;
    /** @type {BufferedViewRenderingContext} */
    #renderingContext;
    /** @type {BufferedViewRenderingContext} */
    #pickingContext;
    /** @type {boolean} */
    #dirtyPickingBuffer;
    /**
     * @param {object} options
     * @param {import("../../view/view.js").default} options.viewRoot
     * @param {import("./gl/webGLHelper.js").default} options.glHelper
     * @param {import("./rendererResources.js").default} options.markAdapter
     * @param {() => string | undefined} options.getBackground
     * @param {(type: import("../../genomeSpy.js").BroadcastEventType, payload?: any) => void} options.broadcast
     * @param {(layout: import("../../view/layout/layoutResult.js").default) => void} options.onLayoutComputed
     */
    constructor({
        viewRoot,
        glHelper,
        markAdapter,
        getBackground,
        broadcast,
        onLayoutComputed,
    }) {
        this.#viewRoot = viewRoot;
        this.#glHelper = glHelper;
        this.#markAdapter = markAdapter;
        this.#getBackground = getBackground;
        this.#broadcast = broadcast;
        this.#onLayoutComputed = onLayoutComputed;

        /** @type {BufferedViewRenderingContext} */
        this.#renderingContext = undefined;
        /** @type {BufferedViewRenderingContext} */
        this.#pickingContext = undefined;

        /** Does picking buffer need to be rendered again */
        this.#dirtyPickingBuffer = false;
    }

    computeLayout() {
        const root = this.#viewRoot;
        if (!root) {
            return;
        }

        this.#broadcast("layout");

        const pass = settleCanvasLayout(this.#glHelper, () =>
            this.#computeLayoutPass()
        );
        if (pass) {
            this.#collectLayout(pass);
            this.#onLayoutComputed(pass.layoutResult);
            this.#broadcast("layoutComputed");
        }
    }

    #computeLayoutPass() {
        const root = this.#viewRoot;
        const canvasSize = this.#glHelper.getLogicalCanvasSize();

        if (isNaN(canvasSize.width) || isNaN(canvasSize.height)) {
            // TODO: Figure out what causes this
            console.log(
                `NaN in canvas size: ${canvasSize.width}x${canvasSize.height}. Skipping computeLayout().`
            );
            return;
        }

        const devicePixelRatio = this.#glHelper.getDevicePixelRatio(canvasSize);
        const layoutResult = measurePerformance("layout", () =>
            createLayoutResult(
                root,
                Rectangle.create(0, 0, canvasSize.width, canvasSize.height),
                { devicePixelRatio }
            )
        );

        return { layoutResult, canvasSize, devicePixelRatio };
    }

    /** @param {CompletedLayoutPass} pass */
    #collectLayout({ layoutResult, canvasSize, devicePixelRatio }) {
        const commonOptions = {
            webGLHelper: this.#glHelper,
            markAdapter: this.#markAdapter,
            canvasSize,
            devicePixelRatio,
        };

        const renderingContext = new BufferedViewRenderingContext(
            { picking: false },
            {
                ...commonOptions,
                clearColor: this.#getBackground(),
            }
        );
        const pickingContext = new BufferedViewRenderingContext(
            { picking: true },
            {
                ...commonOptions,
                framebufferInfo: this.#glHelper._pickingBufferInfo,
            }
        );

        measurePerformance("layoutReplay", () =>
            layoutResult.collectRenderCommands(
                new CompositeViewRenderingContext(
                    renderingContext,
                    pickingContext
                )
            )
        );
        renderingContext.finish();
        pickingContext.finish();
        this.#renderingContext = renderingContext;
        this.#pickingContext = pickingContext;
    }

    renderAll() {
        this.#renderingContext?.setClearColor(this.#getBackground());
        const profiler = getPerformanceProfiler();
        profiler?.beginFrame("webgl");
        measurePerformance("render", () => this.#renderingContext?.render());
        this.#dirtyPickingBuffer = true;
        profiler?.endFrame();
    }

    renderPickingFramebuffer() {
        if (!this.#dirtyPickingBuffer) {
            return;
        }

        const profiler = getPerformanceProfiler();
        profiler?.beginFrame("webgl", "picking");
        measurePerformance("picking", () => this.#pickingContext.render());
        this.#dirtyPickingBuffer = false;
        profiler?.endFrame();
    }
}

/**
 * @typedef {object} CompletedLayoutPass
 * @prop {import("../../view/layout/layoutResult.js").default} layoutResult
 * @prop {{width: number, height: number}} canvasSize
 * @prop {number} devicePixelRatio
 */
