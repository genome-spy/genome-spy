import { LINE_ADVANCE } from "../../../fonts/textMetrics.js";
import {
    resolveTextProperties,
    visitTextInstances,
} from "../../immediate/marks/text.js";
import { createSvgElement } from "../svgElement.js";
import {
    encodeNumber,
    resolveMarkProperty,
    toPaintString,
} from "../../immediate/markEncoding.js";
import { createSvgAttributeEncoder } from "../svgAttributes.js";
import { formatSvgNumber, formatSvgUnitless } from "../svgNumber.js";
import {
    createNativeFontFamily,
    getNativeBaselineOffset,
    normalizeFontWeight,
} from "../../nativeText.js";

/**
 * @param {import("../../../marks/mark.js").default} baseMark
 * @param {import("../svgViewRenderingContext.js").SvgMarkRenderingOptions} options
 */
export function renderTextSvg(baseMark, options) {
    const mark = /** @type {import("../../../marks/text.js").default} */ (
        baseMark
    );
    const props = mark.properties;
    const properties = resolveTextProperties(mark);
    const { group, viewOpacity } = options;
    const encoders =
        /** @type {Record<string, import("../../../types/encoder.js").Encoder>} */ (
            mark.encoders
        );
    const encodeOpacity = Object.assign(
        (/** @type {object} */ datum) =>
            encodeNumber(encoders.opacity, datum) *
            encodeNumber(encoders.fillOpacity, datum) *
            viewOpacity,
        {
            constant:
                encoders.opacity.constant && encoders.fillOpacity.constant,
        }
    );
    const encodeStyles = createSvgAttributeEncoder(group, {
        fill: { encoder: encoders.fill, transform: toPaintString },
        "fill-opacity": {
            encoder: encodeOpacity,
        },
        "font-size": {
            encoder: encoders.size,
            transform: (value) => formatSvgNumber(+value),
        },
    });
    group.setAttribute("font-family", createNativeFontFamily(props.font));
    group.setAttribute("font-style", props.fontStyle ?? "normal");
    group.setAttribute(
        "font-weight",
        "" + normalizeFontWeight(props.fontWeight ?? "normal")
    );
    group.setAttribute("text-anchor", textAnchors[properties.align]);

    /** @param {"Top" | "Right" | "Bottom" | "Left"} side */
    const edgeFade = (side) => ({
        width: resolveMarkProperty(mark, props[`viewportEdgeFadeWidth${side}`]),
        distance: resolveMarkProperty(
            mark,
            props[`viewportEdgeFadeDistance${side}`]
        ),
    });

    const instanceCount = visitTextInstances(
        mark,
        properties,
        options,
        (instance) => {
            if (options.countOnly) {
                return;
            }
            const { logoTransform: logo, lines, size } = instance;
            if (instance.multiCharacterLogo) {
                options.warn(
                    "SVG export stretches multi-character logo text as a single glyph cell."
                );
            }
            const transforms = [
                `translate(${formatSvgNumber(instance.x)} ${formatSvgNumber(instance.y)})`,
            ];
            if (instance.angle) {
                transforms.push(`rotate(${formatSvgNumber(instance.angle)})`);
            }
            if (instance.dx || instance.dy) {
                transforms.push(
                    `translate(${formatSvgNumber(instance.dx)} ${formatSvgNumber(instance.dy)})`
                );
            }
            const attributes = encodeStyles(instance.datum);
            if (logo) {
                transforms.push(
                    `scale(${formatSvgNumber(logo.scaleX)} ${formatSvgNumber(logo.scaleY)})`,
                    `translate(${formatSvgNumber(-logo.originX)} ${formatSvgNumber(-logo.originY)})`
                );
                attributes["text-anchor"] = "start";
                attributes["font-size"] = size;
            } else if (instance.scale !== 1) {
                transforms.push(`scale(${formatSvgNumber(instance.scale)})`);
            }
            if (instance.fadeOpacity !== 1)
                attributes.opacity = formatSvgUnitless(instance.fadeOpacity);
            const baseline = logo
                ? 0
                : getNativeBaselineOffset(properties.baseline, size);
            if (!lines && !logo) attributes.dy = formatSvgNumber(baseline);

            const text = createSvgElement("text", {
                x: 0,
                y: 0,
                ...attributes,
                transform: transforms.join(" "),
            });
            if (lines) {
                text.setAttribute("aria-label", lines.join(" "));
                text.setAttribute("style", "white-space: pre");
                let y = instance.firstLineY + baseline;
                for (const line of lines) {
                    const span = createSvgElement("tspan", {
                        x: 0,
                        y: formatSvgNumber(y),
                    });
                    span.textContent = line;
                    text.appendChild(span);
                    y += size * LINE_ADVANCE;
                }
            } else text.textContent = instance.text;
            group.appendChild(text);
        }
    );

    if (!options.countOnly && group.childElementCount > 0) {
        const edgeFadeMaskUrl = options.getViewportEdgeFadeMaskUrl({
            top: edgeFade("Top"),
            right: edgeFade("Right"),
            bottom: edgeFade("Bottom"),
            left: edgeFade("Left"),
        });
        if (edgeFadeMaskUrl) {
            group.setAttribute("mask", edgeFadeMaskUrl);
        }
    }
    return instanceCount;
}

const textAnchors = { left: "start", center: "middle", right: "end" };
