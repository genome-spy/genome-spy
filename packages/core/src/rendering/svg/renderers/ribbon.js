import { visitRibbonInstances } from "../../immediate/marks/ribbon.js";
import { createSvgElement } from "../svgElement.js";
import { createSvgPaintEncoder } from "../svgAttributes.js";
import { formatSvgNumber } from "../svgNumber.js";

/**
 * @param {import("../../../marks/mark.js").default} mark
 * @param {import("../svgViewRenderingContext.js").SvgMarkRenderingOptions} options
 */
export function renderRibbonSvg(mark, options) {
    const { group, viewOpacity } = options;
    const encodeStyles = createSvgPaintEncoder(
        group,
        mark.encoders,
        viewOpacity
    );

    group.setAttribute("stroke-linejoin", "round");
    group.setAttribute("fill-rule", "evenodd");
    return visitRibbonInstances(
        mark,
        options,
        ({ left: a, right: b, curved }, datum) => {
            if (options.countOnly) return;
            const forward = curved
                ? `C${point(b[1])} ${point(b[2])} ${point(b[3])}`
                : "L" + point(b[3]);
            const back = curved
                ? `C${point(a[2])} ${point(a[1])} ${point(a[0])}`
                : "";
            group.appendChild(
                createSvgElement("path", {
                    d: `M${point(a[0])}L${point(b[0])}${forward}L${point(a[3])}${back}Z`,
                    ...encodeStyles(datum),
                })
            );
        }
    );
}

/** @param {[number,number]} p */
function point(p) {
    return formatSvgNumber(p[0]) + " " + formatSvgNumber(p[1]);
}
