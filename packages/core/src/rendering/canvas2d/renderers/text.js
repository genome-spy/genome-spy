import { LINE_ADVANCE } from "../../../fonts/textMetrics.js";
import {
    resolveTextProperties,
    visitTextInstances,
} from "../../immediate/marks/text.js";
import {
    encodeNumber,
    getDrawConstantPaint,
    resolveMarkProperty,
    toPaintString,
} from "../../immediate/markEncoding.js";
import {
    createNativeFontFamily,
    normalizeFontWeight,
} from "../../nativeText.js";
import { requestLogoInkBounds } from "../../nativeTextMetrics.js";

/**
 * @param {import("../../../marks/mark.js").default} baseMark
 * @param {import("./index.js").CanvasMarkRenderingOptions} options
 */
export function renderTextCanvas(baseMark, options) {
    const mark = /** @type {import("../../../marks/text.js").default} */ (
        baseMark
    );
    const props = mark.properties;
    const textMetrics =
        options.textMetrics ?? mark.unitView.context.textMetrics;
    const fontMeasurement = textMetrics.requestFont(props);
    const measureLogoInkBounds = requestLogoInkBounds(textMetrics, props);
    const properties = resolveTextProperties(mark);
    const context = options.context;
    const encoders =
        /** @type {Record<string, import("../../../types/encoder.js").Encoder>} */ (
            mark.encoders
        );
    const fontFamily = createNativeFontFamily(props.font);
    const fontPrefix = `${props.fontStyle ?? "normal"} ${normalizeFontWeight(props.fontWeight ?? "normal")} `;
    const textBaseline =
        properties.baseline == "baseline" ? "alphabetic" : properties.baseline;
    if (
        [
            props.viewportEdgeFadeWidthTop,
            props.viewportEdgeFadeWidthRight,
            props.viewportEdgeFadeWidthBottom,
            props.viewportEdgeFadeWidthLeft,
        ].some((property) => resolveMarkProperty(mark, property) > 0)
    ) {
        options.warn("Canvas2D ignored unsupported text viewport edge fading.");
    }
    const constantFill = getDrawConstantPaint(encoders.fill, options);
    /** @type {string | undefined} */
    let fillStyle;
    /** @type {number | undefined} */
    let fontSize;

    if (!properties.logoLetters) {
        context.textAlign = properties.align;
        context.textBaseline = textBaseline;
    }

    return visitTextInstances(
        mark,
        properties,
        { ...options, fontMeasurement, measureLogoInkBounds },
        (instance) => {
            if (instance.multiCharacterLogo) {
                options.warn(
                    "Canvas2D stretches multi-character logo text as a single glyph cell."
                );
            }
            const fill =
                constantFill ?? toPaintString(encoders.fill(instance.datum));
            const opacity =
                encodeNumber(encoders.opacity, instance.datum) *
                encodeNumber(encoders.fillOpacity, instance.datum) *
                options.viewOpacity *
                instance.fadeOpacity;
            if (fill == "none" || opacity <= 0) {
                return;
            }
            if (fillStyle != fill) {
                context.fillStyle = fill;
                fillStyle = fill;
            }
            context.globalAlpha = opacity;
            if (fontSize != instance.size) {
                context.font = `${fontPrefix}${instance.size}px ${fontFamily}`;
                fontSize = instance.size;
            }

            if (instance.logoTransform) {
                context.save();
                context.translate(instance.x, instance.y);
                context.rotate((instance.angle * Math.PI) / 180);
                context.translate(instance.dx, instance.dy);
                context.scale(
                    instance.logoTransform.scaleX,
                    instance.logoTransform.scaleY
                );
                context.translate(
                    -instance.logoTransform.originX,
                    -instance.logoTransform.originY
                );
                context.textAlign = "left";
                context.textBaseline = "alphabetic";
                context.fillText(instance.text, 0, 0);
                context.restore();
            } else {
                if (instance.lines || instance.angle || instance.scale != 1) {
                    context.save();
                    context.translate(instance.x, instance.y);
                    context.rotate((instance.angle * Math.PI) / 180);
                    context.translate(instance.dx, instance.dy);
                    context.scale(instance.scale, instance.scale);
                    if (instance.lines) {
                        let y = instance.firstLineY;
                        for (const line of instance.lines) {
                            context.fillText(line, 0, y);
                            y += instance.size * LINE_ADVANCE;
                        }
                    } else context.fillText(instance.text, 0, 0);
                    context.restore();
                } else {
                    context.fillText(
                        instance.text,
                        instance.x + instance.dx,
                        instance.y + instance.dy
                    );
                }
            }
        }
    );
}
