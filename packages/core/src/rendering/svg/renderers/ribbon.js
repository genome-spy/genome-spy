import { visitRibbonInstances } from "../../immediate/marks/ribbon.js";
import { createSvgElement } from "../svgElement.js";
import { toPaintString } from "../../immediate/markEncoding.js";
import { createSvgAttributeEncoder } from "../svgAttributes.js";
import { formatSvgNumber } from "../svgNumber.js";

/**
 * @param {import("../../../marks/mark.js").default} baseMark
 * @param {import("../svgViewRenderingContext.js").SvgMarkRenderingOptions} options
 */
export function renderRibbonSvg(baseMark, options) {
    const mark = /** @type {import("../../../marks/ribbon.js").default} */ (
        baseMark
    );
    const { coords, data, group, viewOpacity, visibleBounds } = options;
    const encoders =
        /** @type {Record<string, import("../../../types/encoder.js").Encoder>} */ (
            mark.encoders
        );
    const encodeStyles = createSvgAttributeEncoder(group, {
        fill: { encoder: encoders.fill, transform: toPaintString },
        "fill-opacity": {
            encoder: encoders.fillOpacity,
            transform: (value) => +value * viewOpacity,
        },
        stroke: { encoder: encoders.stroke, transform: toPaintString },
        "stroke-opacity": {
            encoder: encoders.strokeOpacity,
            transform: (value) => +value * viewOpacity,
        },
        "stroke-width": {
            encoder: encoders.strokeWidth,
            transform: (value) => formatSvgNumber(+value),
        },
    });

    group.setAttribute("stroke-linejoin", "round");
    group.setAttribute("fill-rule", "evenodd");
    return visitRibbonInstances(
        mark,
        { coords, data, visibleBounds, viewOpacity },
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
