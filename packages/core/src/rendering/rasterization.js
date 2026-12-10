import { createLayoutResult } from "../view/layout/layoutResult.js";
import Rectangle from "../view/layout/rectangle.js";
import { renderingModules } from "./renderingModuleRegistry.js";

/**
 * Restores the screen as soon as the export draw returns, before any pending
 * encoding or readback finishes.
 * @template T
 * @param {(() => () => void) | undefined} begin
 * @param {() => T} draw
 * @returns {T}
 */
export function withExportLayout(begin, draw) {
    const restore = begin?.();
    try {
        return draw();
    } finally {
        restore?.();
    }
}

/**
 * @param {Pick<import("./renderingBackend.js").SvgRunRasterizationOptions, "viewRoot" | "layoutResult" | "logicalWidth" | "logicalHeight" | "pixelRatio">} options
 */
export function getRasterExportLayout({
    viewRoot,
    layoutResult,
    logicalWidth,
    logicalHeight,
    pixelRatio,
}) {
    if (layoutResult) return layoutResult;
    return createLayoutResult(
        viewRoot,
        Rectangle.create(0, 0, logicalWidth, logicalHeight),
        {
            devicePixelRatio: pixelRatio,
            renderingOptions: { firstFacet: true },
        }
    );
}

/**
 * Signals that a raster backend could not be initialized or does not support
 * the requested operation. Rendering errors must use their original type so
 * that they are not hidden by a fallback.
 */
export class RasterizationUnavailableError extends Error {
    /** @param {string} message @param {{cause?: unknown}} [options] */
    constructor(message, options) {
        super(message, options);
        this.name = "RasterizationUnavailableError";
    }
}

/**
 * Uses the selected backend's raster export when available, otherwise tries a
 * detached Canvas2D renderer. An unselected GPU renderer is never initialized.
 *
 * @param {import("./renderingBackend.js").RenderingBackend} backend
 * @param {import("./renderingBackend.js").RasterExportOptions} options
 * @returns {Promise<Blob>}
 */
export async function exportRasterUsingBackend(backend, options) {
    if (backend.exportRaster) {
        try {
            return await backend.exportRaster(options);
        } catch (error) {
            if (!(error instanceof RasterizationUnavailableError)) {
                throw error;
            }
        }
    }

    if (!renderingModules.canvasRasterExport) {
        throw unavailableRasterExportError();
    }

    let canvasModule;
    try {
        canvasModule = await renderingModules.canvasRasterExport();
    } catch (error) {
        throw unavailableRasterExportError(error);
    }

    try {
        return await canvasModule.exportRaster({
            ...options,
            liveSize: backend.surface.getLogicalCanvasSize(),
            liveDevicePixelRatio: backend.surface.getDevicePixelRatio(),
        });
    } catch (error) {
        if (error instanceof RasterizationUnavailableError) {
            throw unavailableRasterExportError(error);
        }
        throw error;
    }
}

/**
 * Uses the selected backend's selective rasterizer when available, otherwise
 * tries a detached Canvas2D renderer.
 *
 * @param {import("./renderingBackend.js").RenderingBackend} backend
 * @param {import("./renderingBackend.js").SvgRunRasterizationOptions} options
 */
export async function rasterizeSvgRunsUsingBackend(backend, options) {
    if (backend.rasterizeSvgRuns) {
        try {
            await backend.rasterizeSvgRuns(options);
            return;
        } catch (error) {
            if (!(error instanceof RasterizationUnavailableError)) {
                throw error;
            }
        }
    }

    if (!renderingModules.canvasSvgRasterizer) {
        throw new RasterizationUnavailableError(
            'No raster backend supports selective SVG rasterization. Import "@genome-spy/core/rendering/canvas.js" to enable the Canvas2D fallback.'
        );
    }

    let canvasModule;
    try {
        canvasModule = await renderingModules.canvasSvgRasterizer();
    } catch (error) {
        throw new RasterizationUnavailableError(
            "No raster backend supports selective SVG rasterization.",
            { cause: error }
        );
    }
    const rasterizeSvgRuns = canvasModule.createCanvas2DSvgRasterizer();
    return withExportLayout(options.beginExportLayout, () => {
        if (options.beginExportLayout && options.layoutResult) {
            // The async import returned after the live layout was restored.
            // Reestablish export dimensions for encoders while retaining the
            // captured presentation of the original request.
            getRasterExportLayout({ ...options, layoutResult: undefined });
        }
        return rasterizeSvgRuns(options);
    });
}

/** @param {unknown} cause */
function unavailableRasterExportError(cause) {
    return new RasterizationUnavailableError(
        'Raster export is unsupported because no raster rendering backend is available. Import "@genome-spy/core/rendering/canvas.js" to enable the Canvas2D fallback.',
        { cause }
    );
}
