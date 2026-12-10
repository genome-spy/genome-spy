import BufferedViewRenderingContext from "./bufferedViewRenderingContext.js";
import CompositeViewRenderingContext from "../../view/renderingContext/compositeViewRenderingContext.js";
import { settleCanvasLayout } from "../canvasLayout.js";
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

    /** @type {import("../../view/layout/layoutResult.js").default | undefined} */
    #layout;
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
        if (!this.#viewRoot) {
            return;
        }

        this.#broadcast("layout");

        const pass = settleCanvasLayout(this.#viewRoot, this.#glHelper, {
            renderingOptions: {},
            profile: true,
            onInvalidSize: ({ width, height }) =>
                console.log(
                    `NaN in canvas size: ${width}x${height}. Skipping computeLayout().`
                ),
        });
        if (pass) {
            this.#collectLayout(pass);
            this.#layout = pass.layoutResult;
            this.#onLayoutComputed(pass.layoutResult);
            this.#broadcast("layoutComputed");
        }
    }

    /** @param {NonNullable<ReturnType<typeof settleCanvasLayout>>} pass */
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
        measurePerformance("render", () =>
            this.#layout?.present(() => this.#renderingContext.render())
        );
        this.#dirtyPickingBuffer = true;
        profiler?.endFrame();
    }

    invalidatePicking() {
        this.#dirtyPickingBuffer = true;
    }

    renderPickingFramebuffer() {
        if (!this.#dirtyPickingBuffer) {
            return;
        }

        const profiler = getPerformanceProfiler();
        profiler?.beginFrame("webgl", "picking");
        measurePerformance("picking", () =>
            this.#layout?.present(() => this.#pickingContext.render())
        );
        this.#dirtyPickingBuffer = false;
        profiler?.endFrame();
    }
}
