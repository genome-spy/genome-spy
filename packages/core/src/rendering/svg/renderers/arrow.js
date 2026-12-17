import {
    resolveArrowProperties,
    visitArrowInstances,
} from "../../immediate/marks/arrow.js";
import { createSvgElement } from "../svgElement.js";
import { createSvgPaintEncoder } from "../svgAttributes.js";
import { formatSvgNumber } from "../svgNumber.js";

/**
 * @param {import("../../../marks/mark.js").default} baseMark
 * @param {import("../svgViewRenderingContext.js").SvgMarkRenderingOptions} options
 */
export function renderArrowSvg(baseMark, options) {
    const mark = /** @type {import("../../../marks/arrow.js").default} */ (
        baseMark
    );
    const { coords, data, group, viewOpacity, visibleBounds } = options;
    const encodeStyles = createSvgPaintEncoder(
        group,
        mark.encoders,
        viewOpacity
    );
    group.setAttribute("stroke-linejoin", "miter");
    const properties = resolveArrowProperties(mark);

    return visitArrowInstances(
        mark,
        properties,
        {
            coords,
            data,
            visibleBounds,
            viewOpacity,
            countOnly: options.countOnly,
        },
        (instance) => {
            if (options.countOnly) {
                return;
            }
            if (instance.headShapeFallback) {
                options.warn(
                    `SVG export rendered unsupported arrow headShape "${properties.headShape}" as a triangle.`
                );
            }
            group.appendChild(
                createSvgElement("path", {
                    d: instance.boundaryLoops.map(polygon).join(" "),
                    ...encodeStyles(instance.datum),
                })
            );
        }
    );
}

/** @param {{x: number, y: number}[]} points */
function polygon(points) {
    return `M ${points.map(point).join(" L ")} Z`;
}

/** @param {{x: number, y: number}} value */
function point(value) {
    return `${formatSvgNumber(value.x)} ${formatSvgNumber(value.y)}`;
}
