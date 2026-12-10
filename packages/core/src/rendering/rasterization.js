import { createLayoutResult } from "../view/layout/layoutResult.js";
import Rectangle from "../view/layout/rectangle.js";
import { renderingModules } from "./renderingModuleRegistry.js";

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
 * Borrows a compatible settled layout or restores the screen after drawing.
 * Encoding can outlive the synchronous draw.
 * @template T
 * @param {Pick<import("./renderingBackend.js").RasterExportOptions, "beginExportLayout" | "viewRoot"> & import("./renderingBackend.js").ExportLayoutRequest} options
 * @param {(layout: import("../view/layout/layoutResult.js").default) => T} draw
 */
export function drawExportLayout(options, draw) {
    const scope = options.beginExportLayout?.(options);
    try {
        return draw(
            getRasterExportLayout({
                ...options,
                layoutResult: scope?.layoutResult,
            })
        );
    } finally {
        scope?.restore?.();
    }
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {string} mimeType
 * @param {string} errorMessage
 * @returns {Promise<Blob>}
 */
export function encodeCanvas(canvas, mimeType, errorMessage) {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error(errorMessage));
        }, mimeType);
    });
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
    if (!options.beginExportLayout) return rasterizeSvgRuns(options);

    // Reestablish the export dimensions for encoders after the async import.
    // The rasterizer still draws the presentation captured for the SVG.
    return drawExportLayout(
        { ...options, acceptLayout: () => false },
        (layout) =>
            rasterizeSvgRuns({
                ...options,
                layoutResult: options.layoutResult ?? layout,
            })
    );
}

/** @param {unknown} cause */
function unavailableRasterExportError(cause) {
    return new RasterizationUnavailableError(
        'Raster export is unsupported because no raster rendering backend is available. Import "@genome-spy/core/rendering/canvas.js" to enable the Canvas2D fallback.',
        { cause }
    );
}
