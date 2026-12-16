import { visitRibbonInstances } from "../../immediate/marks/ribbon.js";

/** @param {import("../../../marks/mark.js").default} mark
 * @param {import("./index.js").CanvasMarkRenderingOptions} options */
export function renderRibbonCanvas(mark, options) {
    const ctx = options.context;
    ctx.lineJoin = "round";
    return visitRibbonInstances(mark, options, (ribbon) => {
        const { left: a, right: b, curved } = ribbon;
        ctx.beginPath();
        ctx.moveTo(...a[0]);
        ctx.lineTo(...b[0]);
        if (curved) ctx.bezierCurveTo(...b[1], ...b[2], ...b[3]);
        else ctx.lineTo(...b[3]);
        ctx.lineTo(...a[3]);
        if (curved) ctx.bezierCurveTo(...a[2], ...a[1], ...a[0]);
        ctx.closePath();
        if (ribbon.fillOpacity > 0) {
            ctx.globalAlpha = ribbon.fillOpacity;
            ctx.fillStyle = ribbon.fill;
            ctx.fill("evenodd");
        }
        if (ribbon.strokeOpacity > 0) {
            ctx.globalAlpha = ribbon.strokeOpacity;
            ctx.strokeStyle = ribbon.stroke;
            ctx.lineWidth = ribbon.strokeWidth;
            ctx.stroke();
        }
    });
}
