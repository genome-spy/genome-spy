import {
    getRasterExportLayout,
    RasterizationUnavailableError,
} from "../rasterization.js";
import { setRasterImageFromCanvas } from "../svg/raster/rasterImage.js";
import { TRANSPARENT_GPU_COLOR, toGpuColor } from "./webGpuColor.js";

/**
 * @param {import("./webGpuSurface.js").default} surface
 * @param {import("../renderingBackend.js").RasterExportOptions} options
 */
export async function exportRaster(surface, options) {
    const mimeType = options.mimeType ?? "image/png";
    if (mimeType != "image/png") {
        throw new Error(`Unsupported raster export MIME type: ${mimeType}`);
    }

    const liveSize = surface.getLogicalCanvasSize();
    const logicalWidth = options.logicalWidth ?? liveSize.width;
    const logicalHeight = options.logicalHeight ?? liveSize.height;
    const pixelRatio = options.pixelRatio ?? surface.getDevicePixelRatio();
    const target = createExportTarget(
        surface,
        logicalWidth,
        logicalHeight,
        pixelRatio
    );
    try {
        const restoreLayout = options.beginExportLayout?.();
        try {
            const layoutResult = getRasterExportLayout({
                viewRoot: options.viewRoot,
                logicalWidth,
                logicalHeight,
                pixelRatio,
            });
            surface.renderLayoutToTarget(
                layoutResult,
                target,
                toGpuColor(options.clearColor)
            );
        } finally {
            restoreLayout?.();
        }
        await target.handle.onSubmittedWorkDone();
        return canvasToBlob(target.canvas, mimeType);
    } finally {
        target.handle.destroy();
    }
}

/**
 * @param {import("./webGpuSurface.js").default} surface
 * @param {import("../renderingBackend.js").SvgRunRasterizationOptions} options
 */
export async function rasterizeSvgRuns(surface, options) {
    const target = createExportTarget(
        surface,
        options.logicalWidth,
        options.logicalHeight,
        options.pixelRatio
    );
    try {
        const cropContext = document.createElement("canvas").getContext("2d");
        if (!cropContext) {
            throw new RasterizationUnavailableError(
                "Unable to initialize a WebGPU SVG crop context."
            );
        }
        const layoutResult = getRasterExportLayout(options);

        for (const run of options.runs) {
            surface.renderLayoutToTarget(
                layoutResult,
                target,
                TRANSPARENT_GPU_COLOR,
                {
                    markPredicate: (mark) => run.marks.has(mark),
                    applyViewOpacity: false,
                    pixelOffset: 0,
                }
            );
            // Reading a WebGPU canvas synchronizes writes to its drawing
            // buffer. Copy this run before reusing the target or its marks.
            setRasterImageFromCanvas(
                run,
                target.canvas,
                cropContext,
                options.pixelRatio
            );
        }
    } finally {
        target.handle.destroy();
    }
}

/**
 * @param {import("./webGpuSurface.js").default} surface
 * @param {number} width
 * @param {number} height
 * @param {number} pixelRatio
 */
function createExportTarget(surface, width, height, pixelRatio) {
    try {
        return surface.createExportTarget(width, height, pixelRatio);
    } catch (error) {
        throw new RasterizationUnavailableError(
            "Unable to initialize a detached WebGPU export target.",
            { cause: error }
        );
    }
}

/** @param {HTMLCanvasElement} canvas @param {"image/png"} mimeType */
function canvasToBlob(canvas, mimeType) {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) {
                resolve(blob);
            } else {
                reject(new Error("WebGPU could not encode the raster export."));
            }
        }, mimeType);
    });
}
