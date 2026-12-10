import { measurePerformance } from "../debug/performanceProfiler.js";
import { createLayoutResult } from "../view/layout/layoutResult.js";
import Rectangle from "../view/layout/rectangle.js";

/** @typedef {{width: number, height: number}} CanvasSize */
/** @typedef {{layoutResult: import("../view/layout/layoutResult.js").default, canvasSize: CanvasSize, devicePixelRatio: number}} SettledCanvasLayout */

/**
 * Arrange against the canvas size applied by the previous pass. Only the
 * settled pass can be published because arrangement can resize the canvas.
 * @param {import("../view/view.js").default} viewRoot
 * @param {{
 *     invalidateSize: () => boolean,
 *     getLogicalCanvasSize: () => CanvasSize,
 *     getDevicePixelRatio: (size: CanvasSize) => number,
 * }} surface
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
    const prepareMotion = viewRoot.context.layoutMotion?.beginLayout();
    surface.invalidateSize();
    for (let pass = 0; pass < 5; pass++) {
        const canvasSize = surface.getLogicalCanvasSize();
        const { width, height } = canvasSize;
        if (isNaN(width) || isNaN(height)) {
            onInvalidSize?.(canvasSize);
            return;
        }

        const devicePixelRatio = surface.getDevicePixelRatio(canvasSize);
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
        if (!surface.invalidateSize()) {
            const settled = { layoutResult, canvasSize, devicePixelRatio };
            prepareMotion?.(settled);
            return settled;
        }
    }
    throw new Error("Layout did not settle: canvas size kept changing.");
}
