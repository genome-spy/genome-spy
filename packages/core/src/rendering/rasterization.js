import { createLayoutResult } from "../view/layout/layoutResult.js";
import Rectangle from "../view/layout/rectangle.js";
import { renderingModules } from "./renderingModuleRegistry.js";

/**
 * Borrows a compatible settled layout, or restores the screen as soon as the
 * temporary export draw returns. Encoding and readback can outlive the draw.
 * @template T
 * @param {import("./renderingBackend.js").BeginExportLayout | undefined} begin
 * @param {(layout?: import("../view/layout/layoutResult.js").default) => T} draw
 * @param {import("./renderingBackend.js").ExportLayoutRequest} [request]
 * @returns {T}
 */
function withExportLayout(begin, draw, request) {
    const scope = begin?.(request);
    try {
        return draw(scope?.layoutResult);
    } finally {
        scope?.restore?.();
    }
}

/**
 * Arranges temporary exports in logical pixels. The renderer applies the
 * output scale to the completed layout.
 * @param {Pick<import("./renderingBackend.js").SvgRunRasterizationOptions, "viewRoot" | "layoutResult" | "logicalWidth" | "logicalHeight"> & {pixelRatio?: number}} options
 */
export function getRasterExportLayout({
    viewRoot,
    layoutResult,
    logicalWidth,
    logicalHeight,
}) {
    return (
        layoutResult ??
        createLayoutResult(
            viewRoot,
            Rectangle.create(0, 0, logicalWidth, logicalHeight),
            { renderingOptions: { firstFacet: true } }
        )
    );
}

/**
 * @template T
 * @param {Pick<import("./renderingBackend.js").RasterExportOptions, "beginExportLayout" | "viewRoot"> & import("./renderingBackend.js").ExportLayoutRequest} options
 * @param {(layout: import("../view/layout/layoutResult.js").default) => T} draw
 */
export function drawExportLayout(options, draw) {
    return withExportLayout(
        options.beginExportLayout,
        (layoutResult) =>
            draw(getRasterExportLayout({ ...options, layoutResult })),
        options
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
