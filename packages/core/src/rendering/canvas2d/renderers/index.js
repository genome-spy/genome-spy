import { renderRibbonCanvas } from "./ribbon.js";
import RasterMark from "../../../marks/raster.js";
import { renderArrowCanvas } from "./arrow.js";
import { renderLinkCanvas } from "./link.js";
import { renderPointCanvas } from "./point.js";
import { renderRasterCanvas } from "./raster.js";
import { renderRectCanvas } from "./rect.js";
import { renderRuleCanvas } from "./rule.js";
import { renderTextCanvas } from "./text.js";

/**
 * @typedef {object} CanvasMarkRenderingOptions
 * @prop {CanvasRenderingContext2D} context
 * @prop {number} devicePixelRatio
 * @prop {import("../../../view/layout/rectangle.js").default} coords
 * @prop {import("../../immediate/markData.js").IndexedData} data
 * @prop {import("../../immediate/bounds.js").RenderBounds} visibleBounds
 * @prop {import("../../immediate/bounds.js").RenderBounds} anchorCullBounds
 * @prop {number} viewOpacity
 * @prop {import("../../../fonts/textMetrics.js").TextMetricsProvider} [textMetrics]
 * @prop {(message: string) => void} warn
 * @prop {boolean} [secondOrderPass]
 * @prop {number} [start]
 * @prop {number} [end]
 */

/**
 * @param {import("../../../marks/mark.js").default} mark
 * @param {CanvasMarkRenderingOptions} options
 */
export function renderMarkCanvas(mark, options) {
    if ((options.start ?? 0) === (options.end ?? options.data.length)) {
        return 0;
    }

    if (mark.getType() === "ribbon") return renderRibbonCanvas(mark, options);
    if (mark.getType() == "arrow") {
        return renderArrowCanvas(mark, options);
    } else if (mark.getType() == "link") {
        return renderLinkCanvas(mark, options);
    } else if (mark instanceof RasterMark) {
        return renderRasterCanvas(mark, options);
    } else if (mark.getType() == "rect") {
        return renderRectCanvas(mark, options);
    } else if (mark.getType() == "point") {
        return renderPointCanvas(mark, options);
    } else if (mark.getType() == "rule" || mark.getType() == "tick") {
        return renderRuleCanvas(mark, options);
    } else if (mark.getType() == "text") {
        return renderTextCanvas(mark, options);
    } else {
        options.warn(
            `Canvas2D rendering is not implemented for mark type "${mark.getType()}".`
        );
        return 0;
    }
}
