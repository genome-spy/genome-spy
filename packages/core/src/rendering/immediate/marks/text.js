import {
    textLines,
    extraHeight,
    firstLineOffset,
    measureWidth,
} from "../../../fonts/textMetrics.js";
import { measureLogoInkBounds } from "../../nativeTextMetrics.js";
import { createMarkRowReader } from "../markData.js";
import { getTextLineHeight, isMarkClamped } from "../../../marks/markUtils.js";
import { format } from "d3-format";
import { isString } from "vega-util";
import { intersectsBounds, isOutsideBounds } from "../bounds.js";
import linearstep from "../../../utils/linearstep.js";
import {
    encodeNumber,
    prepareRangeProjection,
    resolveMarkProperty,
} from "../markEncoding.js";

/** @param {import("../../../marks/text.js").default} mark */
export function resolveTextProperties(mark) {
    const props = mark.properties;
    return {
        lineHeight: getTextLineHeight(mark),
        align: resolveMarkProperty(mark, props.align),
        baseline: resolveMarkProperty(mark, props.baseline),
        logoLetters: resolveMarkProperty(mark, props.logoLetters),
        paddingX: resolveMarkProperty(mark, props.paddingX),
        paddingY: resolveMarkProperty(mark, props.paddingY),
        flushX: resolveMarkProperty(mark, props.flushX),
        flushY: resolveMarkProperty(mark, props.flushY),
        squeeze: resolveMarkProperty(mark, props.squeeze),
        dx: resolveMarkProperty(mark, props.dx),
        dy: resolveMarkProperty(mark, props.dy),
    };
}

/**
 * @typedef {object} TextInstance
 * @prop {object} datum
 * @prop {string} text
 * @prop {string[] | undefined} lines
 * @prop {number} firstLineY
 * @prop {number} x
 * @prop {number} y
 * @prop {number} size
 * @prop {number} width
 * @prop {number} angle
 * @prop {number} dx
 * @prop {number} dy
 * @prop {number} fadeOpacity
 * @prop {number} scale
 * @prop {{scaleX: number, scaleY: number, originX: number, originY: number} | undefined} logoTransform
 * @prop {boolean} multiCharacterLogo
 * @prop {number[]} boundsQuad
 */

/**
 * Visits visible text instances using one mutable record. The visitor must
 * consume each record synchronously and must not retain it.
 *
 * @param {import("../../../marks/text.js").default} mark
 * @param {ReturnType<typeof resolveTextProperties>} properties
 * @param {import("../markData.js").MarkRows & {coords: import("../../../view/layout/rectangle.js").default, visibleBounds: import("../bounds.js").RenderBounds, anchorCullBounds: import("../bounds.js").RenderBounds, textMetrics?: import("../../../fonts/textMetrics.js").TextMetricsProvider}} options
 * @param {(instance: TextInstance) => void} visitor
 */
export function visitTextInstances(mark, properties, options, visitor) {
    const { coords, visibleBounds, anchorCullBounds } = options;
    const readRow = createMarkRowReader(options);
    const firstDatum = readRow();
    const { align, baseline } = properties;
    const encoders =
        /** @type {Record<string, import("../../../types/encoder.js").Encoder>} */ (
            mark.encoders
        );
    if (firstDatum === undefined) {
        return 0;
    }
    const metrics = options.textMetrics ?? mark.unitView.context.textMetrics;
    const font = metrics.requestFont(mark.properties);
    const constantSize = encoders.size.constant
        ? encodeNumber(encoders.size, firstDatum)
        : 0;
    const constantAngle = encoders.angle.constant
        ? encodeNumber(encoders.angle, firstDatum)
        : 0;
    const projectXRange = prepareRangeProjection(
        coords,
        encoders,
        "x",
        firstDatum,
        isMarkClamped(mark, "x")
    );
    const projectYRange = prepareRangeProjection(
        coords,
        encoders,
        "y",
        firstDatum,
        isMarkClamped(mark, "y")
    );
    const channelDef = mark.encoding.text;
    const numberFormat =
        "format" in channelDef
            ? format(channelDef.format)
            : (/** @type {any} */ value) => value;
    const xRange = /** @type {[number, number]} */ ([0, 0]);
    const yRange = /** @type {[number, number]} */ ([0, 0]);
    const rotatedSize = { width: 0, height: 0 };
    const rangeAlign = { x: 0, y: 0 };
    const rangePosition = { position: 0, scale: 0 };
    const logoTransform = { scaleX: 0, scaleY: 0, originX: 0, originY: 0 };
    const boundsQuad = Array(8).fill(0);
    /** @type {TextInstance} */
    const instance = {
        datum: {},
        text: "",
        lines: undefined,
        firstLineY: 0,
        x: 0,
        y: 0,
        size: 0,
        width: 0,
        angle: 0,
        dx: properties.dx,
        dy: properties.dy,
        fadeOpacity: 1,
        scale: 1,
        logoTransform: undefined,
        multiCharacterLogo: false,
        boundsQuad,
    };
    const hasX2 = !!encoders.x2;
    const hasY2 = !!encoders.y2;
    const clampXRange = hasX2 && isMarkClamped(mark, "x");
    const clampYRange = hasY2 && isMarkClamped(mark, "y");
    let instanceCount = 0;

    for (let datum = firstDatum; datum !== undefined; datum = readRow()) {
        const value = numberFormat(encoders.text(datum));
        const text = isString(value) ? value : value === null ? "" : "" + value;
        if (!text) {
            continue;
        }
        const lines = textLines(text, properties.logoLetters);
        projectXRange(datum, xRange);
        projectYRange(datum, yRange);
        if (
            (clampXRange && xRange[0] === xRange[1]) ||
            (clampYRange && yRange[0] === yRange[1])
        ) {
            continue;
        }
        let [x, x2] = xRange;
        let [y, y2] = yRange;
        const size = encoders.size.constant
            ? constantSize
            : encodeNumber(encoders.size, datum);
        const angle = encoders.angle.constant
            ? constantAngle
            : encodeNumber(encoders.angle, datum);

        if (properties.logoLetters) {
            let width = size;
            let height = size;
            if (hasX2) {
                width = x2 - x;
                x = (x + x2) / 2;
            }
            if (hasY2) {
                height = y - y2;
                y = (y + y2) / 2;
            }
            setTextBoundsQuad(
                boundsQuad,
                x,
                y,
                Math.abs(width),
                Math.abs(height),
                "center",
                "middle",
                angle,
                properties.dx,
                properties.dy
            );
            if (
                !width ||
                !height ||
                isOutsideBounds(anchorCullBounds, x, y) ||
                !textQuadIntersectsVisibleBounds(visibleBounds, boundsQuad)
            ) {
                continue;
            }
            const inkBounds = measureLogoInkBounds(font, text);
            if (!inkBounds) {
                continue;
            }
            instanceCount++;
            instance.datum = datum;
            instance.text = text;
            instance.x = x;
            instance.y = y;
            instance.size = 100;
            instance.width = inkBounds.xMax - inkBounds.xMin;
            instance.angle = angle;
            instance.fadeOpacity = 1;
            instance.scale = 1;
            logoTransform.scaleX = width / instance.width;
            logoTransform.scaleY = height / (inkBounds.yMax - inkBounds.yMin);
            logoTransform.originX = (inkBounds.xMin + inkBounds.xMax) / 2;
            logoTransform.originY = (inkBounds.yMin + inkBounds.yMax) / 2;
            instance.logoTransform = logoTransform;
            instance.multiCharacterLogo = text.length > 1;
            visitor(instance);
            continue;
        }

        const measuredWidth = measureWidth(font, lines ?? text, size);
        const span = extraHeight(lines, size, properties.lineHeight);
        getRotatedSize(measuredWidth, size + span, angle, rotatedSize);
        if (hasX2 || hasY2) {
            fixRangeAlign(align, baseline, angle, rangeAlign);
        } else {
            rangeAlign.x = alignmentValues[align];
            rangeAlign.y = baselineValues[baseline];
        }
        let scale = 1;
        if (hasX2) {
            positionInsideRange(
                Math.min(x, x2),
                Math.max(x, x2),
                rotatedSize.width,
                properties.paddingX,
                rangeAlign.x,
                properties.flushX,
                coords.x,
                coords.x2,
                rangePosition
            );
            x = rangePosition.position;
            scale *= rangePosition.scale;
        }
        if (hasY2) {
            positionInsideRange(
                Math.min(y, y2),
                Math.max(y, y2),
                rotatedSize.height * scale,
                properties.paddingY,
                rangeAlign.y,
                properties.flushY,
                coords.y,
                coords.y2,
                rangePosition
            );
            y = rangePosition.position;
            scale *= rangePosition.scale;
        }
        if (isOutsideBounds(anchorCullBounds, x, y)) {
            continue;
        }
        let fadeOpacity = 1;
        if (scale < 1) {
            if (!properties.squeeze || scale < 3 / size) {
                continue;
            }
            fadeOpacity = linearstep(3 / size, 6 / size, scale);
        }
        const scaledSize = (size + span) * scale;
        const scaledWidth = measuredWidth * scale;
        setTextBoundsQuad(
            boundsQuad,
            x,
            y,
            scaledWidth,
            scaledSize,
            align,
            baseline,
            angle,
            properties.dx,
            properties.dy
        );
        if (!textQuadIntersectsVisibleBounds(visibleBounds, boundsQuad)) {
            continue;
        }
        instanceCount++;
        instance.datum = datum;
        instance.text = text;
        instance.x = x;
        instance.y = y;
        instance.lines = lines;
        instance.firstLineY = firstLineOffset(baseline, span);
        instance.size = size;
        instance.width = scaledWidth;
        instance.angle = angle;
        instance.fadeOpacity = fadeOpacity;
        instance.scale = scale;
        instance.logoTransform = undefined;
        instance.multiCharacterLogo = false;
        visitor(instance);
    }
    return instanceCount;
}

/**
 * @param {number[]} result
 * @param {number} x
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @param {keyof typeof alignmentValues} align
 * @param {keyof typeof baselineValues} baseline
 * @param {number} angleInDegrees
 * @param {number} dx
 * @param {number} dy
 */
export function setTextBoundsQuad(
    result,
    x,
    y,
    width,
    height,
    align,
    baseline,
    angleInDegrees,
    dx,
    dy
) {
    const x1 = x + dx - ((alignmentValues[align] + 1) / 2) * width;
    const y1 = y + dy - ((baselineValues[baseline] + 1) / 2) * height;
    const x2 = x1 + width;
    const y2 = y1 + height;
    const angle = (angleInDegrees * Math.PI) / 180;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    setRotatedPoint(result, 0, x, y, x1, y1, sin, cos);
    setRotatedPoint(result, 2, x, y, x2, y1, sin, cos);
    setRotatedPoint(result, 4, x, y, x2, y2, sin, cos);
    setRotatedPoint(result, 6, x, y, x1, y2, sin, cos);
    return result;
}

/**
 * @param {import("../bounds.js").RenderBounds} visibleBounds
 * @param {ArrayLike<number>} quad
 */
function textQuadIntersectsVisibleBounds(visibleBounds, quad) {
    return intersectsBounds(
        visibleBounds,
        Math.min(quad[0], quad[2], quad[4], quad[6]),
        Math.min(quad[1], quad[3], quad[5], quad[7]),
        Math.max(quad[0], quad[2], quad[4], quad[6]),
        Math.max(quad[1], quad[3], quad[5], quad[7]),
        1
    );
}

/**
 * @param {number[]} target
 * @param {number} offset
 * @param {number} originX
 * @param {number} originY
 * @param {number} x
 * @param {number} y
 * @param {number} sin
 * @param {number} cos
 */
function setRotatedPoint(target, offset, originX, originY, x, y, sin, cos) {
    target[offset] = originX + (x - originX) * cos - (y - originY) * sin;
    target[offset + 1] = originY + (x - originX) * sin + (y - originY) * cos;
}

/**
 * @param {number} width
 * @param {number} height
 * @param {number} angleInDegrees
 * @param {{width: number, height: number}} result
 */
function getRotatedSize(width, height, angleInDegrees, result) {
    const angle = (angleInDegrees * Math.PI) / 180;
    const sin = Math.abs(Math.sin(angle));
    const cos = Math.abs(Math.cos(angle));
    result.width = width * cos + height * sin;
    result.height = width * sin + height * cos;
}

/**
 * @param {number} start
 * @param {number} end
 * @param {number} contentSpan
 * @param {number} padding
 * @param {number} align
 * @param {boolean} flush
 * @param {number} viewportStart
 * @param {number} viewportEnd
 * @param {{position: number, scale: number}} result
 */
function positionInsideRange(
    start,
    end,
    contentSpan,
    padding,
    align,
    flush,
    viewportStart,
    viewportEnd,
    result
) {
    const span = end - start;
    const paddedSpan = contentSpan + 2 * padding;
    if (start > viewportEnd || end < viewportStart) {
        result.position = 0;
        result.scale = 0;
        return;
    }

    const extra = Math.max(0, span - paddedSpan);
    let position;
    if (align == 0) {
        let center = start + end;
        if (flush) {
            const startOver = Math.max(
                0,
                2 * viewportStart + paddedSpan - center
            );
            center += Math.min(startOver, extra);
            const endOver = Math.max(0, paddedSpan + center - 2 * viewportEnd);
            center -= Math.min(endOver, extra);
        }
        position = center / 2;
    } else if (align < 0) {
        let edge = start;
        if (flush) {
            edge += Math.min(Math.max(0, viewportStart - edge), extra);
        }
        position = edge + padding;
    } else {
        let edge = end;
        if (flush) {
            edge -= Math.min(Math.max(0, edge - viewportEnd), extra);
        }
        position = edge - padding;
    }

    result.position = position;
    result.scale = Math.max(0, Math.min(1, (span - padding) / paddedSpan));
}

/**
 * @param {keyof typeof alignmentValues} align
 * @param {keyof typeof baselineValues} baseline
 * @param {number} angle
 * @param {{x: number, y: number}} result
 */
function fixRangeAlign(align, baseline, angle, result) {
    const x = alignmentValues[align];
    const y = -baselineValues[baseline];
    const quadrantAngle = (((angle + 45) % 360) + 360) % 360;
    let rangeX;
    let rangeY;
    if (quadrantAngle < 90) {
        rangeX = x;
        rangeY = y;
    } else if (quadrantAngle < 180) {
        rangeX = y;
        rangeY = -x;
    } else if (quadrantAngle < 270) {
        rangeX = -x;
        rangeY = y;
    } else {
        rangeX = -y;
        rangeY = x;
    }
    result.x = rangeX;
    result.y = -rangeY;
}

const alignmentValues = { left: -1, center: 0, right: 1 };
const baselineValues = {
    top: -1,
    middle: 0,
    bottom: 1,
    alphabetic: 1,
    baseline: 1,
};
