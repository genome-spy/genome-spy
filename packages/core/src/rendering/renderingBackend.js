import { warnOnce } from "../utils/warning.js";
import { renderingModules } from "./renderingModuleRegistry.js";

/** @typedef {import("./canvasLayout.js").SettledCanvasLayout} SettledCanvasLayout */
/** @typedef {import("../view/layout/layoutResult.js").default} LayoutResult */
/** @typedef {{logicalWidth: number, logicalHeight: number}} ExportViewport */
/** @typedef {ExportViewport & {acceptLayout?: (layout: LayoutResult) => boolean}} ExportLayoutRequest */
/** @typedef {(request: ExportLayoutRequest) => {layoutResult?: LayoutResult, restore?: () => void}} BeginExportLayout */

/**
 * @typedef {object} RenderingSurface
 * @property {HTMLCanvasElement} canvas
 * @property {(minimumHeight?: number) => boolean} invalidateSize
 * @property {() => import("./canvasSizeHelper.js").CanvasSize} getLogicalCanvasSize
 * @property {() => number} getDevicePixelRatio
 * @property {() => void} finalize
 */

/**
 * @typedef {object} RenderingCoordinator
 * @property {() => void} computeLayout
 * @property {() => void} [invalidatePicking]
 * @property {() => void} renderAll
 * @property {() => void} [renderPickingFramebuffer]
 * @property {() => HTMLCanvasElement | undefined} [createPickingBufferVisualization]
 */

/**
 * @typedef {object} RasterExportOptions
 * @property {import("../view/view.js").default} viewRoot
 * @property {number} [logicalWidth]
 * @property {number} [logicalHeight]
 * @property {number} [pixelRatio]
 * @property {string | null} [clearColor]
 * @property {"image/png"} [mimeType]
 * @property {BeginExportLayout} [beginExportLayout] Saves screen state before a synchronous export layout.
 */

/**
 * Rasterize paints without view opacity; the enclosing SVG groups own it.
 *
 * @typedef {object} SvgRunRasterizationOptions
 * @property {import("./svg/svgViewRenderingContext.js").SvgRasterRun[]} runs
 * @property {import("../view/view.js").default} viewRoot
 * @property {import("../view/layout/layoutResult.js").default} [layoutResult]
 * @property {import("../fonts/textMetrics.js").TextMetricsProvider} textMetrics
 * @property {number} logicalWidth
 * @property {number} logicalHeight
 * @property {number} pixelRatio
 * @property {BeginExportLayout} [beginExportLayout] Saves screen state if a fallback needs a temporary layout.
 */

/**
 * @typedef {object} RenderingBackend
 * @property {RenderingSurface} surface
 * @property {import("../fonts/textMetrics.js").TextMetricsProvider} textMetrics
 * @property {undefined} [glHelper] Legacy field retained for the unchanged WebGPU adapter.
 * @property {(mark: import("../marks/mark.js").default) => import("../types/viewContext.js").MarkRenderingDebugState} [getMarkRenderingDebugState]
 * @property {(options: {viewRoot: import("../view/view.js").default, getBackground: () => string | undefined, broadcast: (type: import("../genomeSpy.js").BroadcastEventType, payload?: any) => void, onLayoutComputed: (layout: SettledCanvasLayout) => void}) => RenderingCoordinator} createRenderCoordinator
 * @property {(x: number, y: number) => number | null | Promise<number | null>} [readPickingId]
 * @property {(layout: import("../view/layout/layoutResult.js").default) => import("../genomeSpy/interactionController.js").ResolveCellIndex} [createCellIndexResolver]
 * @property {(options: RasterExportOptions & {devicePixelRatio?: number}) => string} exportCanvas
 * @property {(options: RasterExportOptions) => Promise<Blob>} [exportRaster]
 * @property {(options: SvgRunRasterizationOptions) => void | Promise<void>} [rasterizeSvgRuns]
 */

/**
 * @typedef {object} RenderingBackendOptions
 * @property {"auto" | "webgl" | "canvas" | "webgpu"} renderer
 * @property {HTMLElement} container
 * @property {() => { width: number | undefined, height: number | undefined }} sizeSource
 * @property {WebGLPowerPreference} powerPreference
 * @property {() => void} onCanvasResize
 * @property {() => void} [onRenderInvalidated]
 * @property {(error: Error) => void} [onError]
 * @property {import("../types/embedApi.js").FontCatalogEntry[]} [fontCatalog]
 */

/**
 * @param {RenderingBackendOptions} options
 * @returns {Promise<RenderingBackend>}
 */
export async function createRenderingBackend(options) {
    if (options.renderer == "canvas") {
        if (!renderingModules.canvasBackend) {
            throw rendererNotRegisteredError("canvas");
        }
        return renderingModules.canvasBackend(options);
    } else if (options.renderer == "webgpu") {
        if (renderingModules.webgpuBackend) {
            return renderingModules.webgpuBackend(options);
        } else if (import.meta.env.DEV) {
            return createWebGpuBackend(options);
        }
        throw new Error(
            "The experimental WebGPU renderer is only available in development and the playground preview."
        );
    } else if (options.renderer != "auto" && options.renderer != "webgl") {
        throw new Error("Unknown renderer: " + options.renderer);
    }

    const webGlFactory = renderingModules.webglBackend;
    const canvasFactory = renderingModules.canvasBackend;
    if (!webGlFactory) {
        if (options.renderer == "webgl") {
            throw rendererNotRegisteredError("webgl");
        } else if (canvasFactory) {
            return canvasFactory(options);
        }
        throw new Error(
            'No rendering backend is registered. Import "@genome-spy/core/rendering/webgl.js" or "@genome-spy/core/rendering/canvas.js" when using "@genome-spy/core/minimal".'
        );
    }

    try {
        return await webGlFactory(options);
    } catch (error) {
        if (options.renderer == "webgl") {
            throw error;
        } else if (!canvasFactory) {
            throw new Error(
                'WebGL2 initialization failed and the Canvas2D fallback is not registered. Import "@genome-spy/core/rendering/canvas.js" when using "@genome-spy/core/minimal".',
                { cause: error }
            );
        }

        const backend = await canvasFactory(options);
        warnOnce(
            "WebGL2 is unavailable. Using the Canvas2D compatibility renderer."
        );
        return backend;
    }
}

/**
 * @param {RenderingBackendOptions} options
 * @returns {Promise<RenderingBackend>}
 */
async function createWebGpuBackend(options) {
    const modulePath = "./webgpu/index.js";
    const { createWebGpuRenderingBackend } = await import(
        /* @vite-ignore */ modulePath
    );
    return createWebGpuRenderingBackend(options);
}

/** @param {"canvas" | "webgl"} renderer */
function rendererNotRegisteredError(renderer) {
    return new Error(
        `The "${renderer}" rendering backend is not registered. Import "@genome-spy/core/rendering/${renderer}.js" when using "@genome-spy/core/minimal".`
    );
}
