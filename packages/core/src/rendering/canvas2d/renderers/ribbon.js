import { visitRibbonInstances } from "../../immediate/marks/ribbon.js";

/** @param {import("../../../marks/mark.js").default} mark
 * @param {import("./index.js").CanvasMarkRenderingOptions} options */
export function renderRibbonCanvas(mark, options) {
    const ctx = options.context;
    ctx.lineJoin = "round";
    return visitRibbonInstances(
        mark,
        options,
        ({
            left: a,
            right: b,
            curved,
            fill,
            stroke,
            fillOpacity,
            strokeOpacity,
            strokeWidth,
        }) => {
            ctx.beginPath();
            ctx.moveTo(...a[0]);
            ctx.lineTo(...b[0]);
            if (curved) ctx.bezierCurveTo(...b[1], ...b[2], ...b[3]);
            else ctx.lineTo(...b[3]);
            ctx.lineTo(...a[3]);
            if (curved) ctx.bezierCurveTo(...a[2], ...a[1], ...a[0]);
            ctx.closePath();
            if (fillOpacity > 0) {
                ctx.globalAlpha = fillOpacity;
                ctx.fillStyle = fill;
                ctx.fill("evenodd");
            }
            if (strokeOpacity > 0) {
                ctx.globalAlpha = strokeOpacity;
                ctx.strokeStyle = stroke;
                ctx.lineWidth = strokeWidth;
                ctx.stroke();
            }
        }
    );
}
