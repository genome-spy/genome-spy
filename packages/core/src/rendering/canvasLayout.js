import { measurePerformance } from "../debug/performanceProfiler.js";
import { createLayoutResult } from "../view/layout/layoutResult.js";
import Rectangle from "../view/layout/rectangle.js";

/** @typedef {import("./canvasSizeHelper.js").CanvasSize} CanvasSize */
/**
 * @typedef {{
 *     layoutResult: import("../view/layout/layoutResult.js").default,
 *     canvasSize: CanvasSize,
 *     devicePixelRatio: number,
 *     screenDpr: number,
 * }} SettledCanvasLayout
 */

/**
 * Arrange at the content height while the drawable canvas may reserve extra
 * space for motion. Publish only after both sizes settle.
 * @param {import("../view/view.js").default} viewRoot
 * @param {Omit<import("./renderingBackend.js").RenderingSurface, "canvas" | "finalize">} surface
 * @param {{
 *     renderingOptions?: import("../types/rendering.js").RenderingOptions,
 *     profile?: boolean,
 *     onInvalidSize?: (size: CanvasSize) => void,
 * }} [options]
 * @returns {SettledCanvasLayout | undefined}
 */
export function settleCanvasLayout(
    viewRoot,
    surface,
    {
        renderingOptions = { firstFacet: true },
        profile = false,
        onInvalidSize,
    } = {}
) {
    const motion = viewRoot.context.layoutMotion;
    const minimumHeight = motion?.minimumCanvasHeight ?? 0;
    let prepareMotion = motion?.beginLayout();
    surface.invalidateSize(minimumHeight);
    for (let pass = 0; pass < 5; pass++) {
        const canvasSize = surface.getLogicalCanvasSize();
        const { width, contentHeight } = canvasSize;
        const height = contentHeight ?? canvasSize.height;
        if (isNaN(width) || isNaN(height)) {
            onInvalidSize?.(canvasSize);
            return;
        }

        const devicePixelRatio = surface.getDevicePixelRatio();
        const arrange = () =>
            createLayoutResult(
                viewRoot,
                Rectangle.create(0, 0, width, height),
                {
                    devicePixelRatio,
                    renderingOptions,
                }
            );
        const layoutResult = profile
            ? measurePerformance("layout", arrange)
            : arrange();
        if (
            surface.invalidateSize() ||
            surface.getLogicalCanvasSize().contentHeight !== contentHeight
        ) {
            continue;
        }

        const settled = {
            layoutResult,
            canvasSize,
            devicePixelRatio,
            screenDpr: globalThis.devicePixelRatio ?? 1,
        };
        prepareMotion?.(settled);
        if (!motion?.active && canvasSize.height > height) {
            prepareMotion = undefined;
            surface.invalidateSize(0);
            continue;
        }
        return settled;
    }
    throw new Error("Layout did not settle: canvas size kept changing.");
}
