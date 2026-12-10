import { settleCanvasLayout } from "../canvasLayout.js";
import {
    getPerformanceProfiler,
    measurePerformance,
} from "../../debug/performanceProfiler.js";
import WebGpuViewRenderingContext from "./webGpuViewRenderingContext.js";
import { toGpuColor } from "./webGpuColor.js";

/**
 * Publishes settled Core layouts and consumes them with retained WebGPU marks.
 */
export default class WebGpuRenderCoordinator {
    #dirtyPickingBuffer = true;

    /** @type {WebGpuViewRenderingContext | undefined} */
    #framePlan;

    /** @type {import("../../view/layout/layoutResult.js").default | undefined} */
    #layout;

    /**
     * @param {object} options
     * @param {import("../../view/view.js").default} options.viewRoot
     * @param {import("./webGpuSurface.js").default} options.surface
     * @param {() => string | undefined} options.getBackground
     * @param {(type: import("../../genomeSpy.js").BroadcastEventType, payload?: any) => void} options.broadcast
     * @param {(layout: import("../../view/layout/layoutResult.js").default) => void} options.onLayoutComputed
     */
    constructor(options) {
        this.viewRoot = options.viewRoot;
        this.surface = options.surface;
        this.getBackground = options.getBackground;
        this.broadcast = options.broadcast;
        this.onLayoutComputed = options.onLayoutComputed;
    }

    computeLayout() {
        this.broadcast("layout");
        const pass = settleCanvasLayout(this.viewRoot, this.surface, {
            profile: true,
        });
        if (pass) {
            this.#framePlan = this.#compileFramePlan(pass.layoutResult);
            this.#layout = pass.layoutResult;
            this.#dirtyPickingBuffer = true;
            this.onLayoutComputed(pass.layoutResult);
            this.broadcast("layoutComputed");
        }
    }

    renderAll() {
        const framePlan = this.#framePlan;
        if (!framePlan) {
            return;
        }

        const profiler = getPerformanceProfiler();
        profiler?.beginFrame("webgpu");
        const items = measurePerformance("markTranslation", () =>
            this.#layout.present(() => framePlan.render())
        );
        measurePerformance("surfaceRender", () =>
            this.surface.render(items, toGpuColor(this.getBackground()))
        );
        this.#dirtyPickingBuffer = true;
        profiler?.endFrame();
    }

    invalidatePicking() {
        this.#dirtyPickingBuffer = true;
    }

    renderPickingFramebuffer() {
        const framePlan = this.#framePlan;
        if (!framePlan || !this.#dirtyPickingBuffer) {
            return;
        }
        const profiler = getPerformanceProfiler();
        profiler?.beginFrame("webgpu", "picking");
        const draws = measurePerformance("markTranslation", () =>
            this.#layout.present(() => framePlan.renderPicking())
        );
        measurePerformance("surfaceRender", () =>
            this.surface.renderPicking(draws)
        );
        this.#dirtyPickingBuffer = false;
        profiler?.endFrame();
    }

    /**
     * @param {import("../../view/layout/layoutResult.js").default} layoutResult
     */
    #compileFramePlan(layoutResult) {
        const framePlan = new WebGpuViewRenderingContext({
            surface: this.surface,
        });
        measurePerformance("framePlanCompilation", () => {
            layoutResult.collectRenderCommands(framePlan);
            framePlan.finish();
        });
        return framePlan;
    }
}
