import { pointStrokeAlign } from "../../../marks/point.js";
import clamp from "../../../utils/clamp.js";
import { isMarkClamped } from "../../../marks/markUtils.js";
import { intersectsBounds, isOutsideBounds } from "../bounds.js";
import { createMarkRowReader } from "../markData.js";
import {
    encodeNumber,
    encodeString,
    prepareRangeProjection,
    resolveMarkProperty,
} from "../markEncoding.js";

/**
 * @typedef {object} PointProjectionOptions
 * @prop {import("../../../view/layout/rectangle.js").default} coords
 * @prop {import("../bounds.js").RenderBounds} visibleBounds
 * @prop {import("../bounds.js").RenderBounds} anchorCullBounds
 * @prop {(visit: (datum: object) => void) => void} [forEachCandidate] Visits a filtered subset of the input rows.
 */

/**
 * @typedef {object} PointInstance
 * @prop {object} datum
 * @prop {string} shape
 * @prop {number} x
 * @prop {number} y
 * @prop {number} radius Nominal radius before insetting the stroke path.
 * @prop {number} geometryRadius
 * @prop {number} boundsRadius
 * @prop {number} angle
 * @prop {number} strokeWidth
 * @prop {boolean} lineShape
 */

/**
 * @param {import("../../../marks/point.js").default} mark
 */
export function resolvePointProperties(mark) {
    const align = pointStrokeAlign(
        resolveMarkProperty(mark, mark.strokeAlignSource)
    );
    return {
        inwardStroke: align === 0,
        outsideStroke: align === 2,
        lineInwardStroke:
            mark.properties.strokeAlign == null
                ? align === 0
                : !!resolveMarkProperty(mark, mark.properties.inwardStroke),
    };
}

/**
 * Visits visible point instances using one mutable record. The visitor must
 * consume each record synchronously and must not retain it.
 *
 * @param {import("../../../marks/point.js").default} mark
 * @param {ReturnType<typeof resolvePointProperties>} properties
 * @param {PointProjectionOptions & import("../markData.js").MarkRows} options
 * @param {(instance: PointInstance) => void} [visitor] Omit to count instances.
 * @returns {number}
 */
export function visitPointInstances(mark, properties, options, visitor) {
    const readRow = createMarkRowReader(options);
    const firstDatum = readRow();
    if (firstDatum === undefined) return 0;

    const { coords, visibleBounds, anchorCullBounds, forEachCandidate } =
        options;
    const encoders =
        /** @type {Record<string, import("../../../types/encoder.js").Encoder>} */ (
            mark.encoders
        );
    const projectXRange = prepareRangeProjection(
        coords,
        encoders,
        "x",
        firstDatum
    );
    const projectYRange = prepareRangeProjection(
        coords,
        encoders,
        "y",
        firstDatum
    );
    const xRange = /** @type {[number, number]} */ ([0, 0]);
    const yRange = /** @type {[number, number]} */ ([0, 0]);
    const semanticThreshold = mark.getSemanticThreshold();
    const selectedSemanticThreshold = mark.getSemanticThreshold("selected");
    /** @type {PointInstance} */
    const instance = {
        datum: {},
        shape: "circle",
        x: 0,
        y: 0,
        radius: 0,
        geometryRadius: 0,
        boundsRadius: 0,
        angle: 0,
        strokeWidth: 0,
        lineShape: false,
    };
    const clampX = isMarkClamped(mark, "x");
    const clampY = isMarkClamped(mark, "y");
    let instanceCount = 0;
    const visit = (/** @type {object} */ datum) => {
        const score = encodeNumber(encoders.semanticScore, datum);
        if (
            score < semanticThreshold &&
            (score < selectedSemanticThreshold ||
                !mark.isPreservedBySelection(datum))
        ) {
            return;
        }

        projectXRange(datum, xRange);
        projectYRange(datum, yRange);
        let x = xRange[0] + encodeNumber(encoders.dx, datum);
        let y = yRange[0] - encodeNumber(encoders.dy, datum);
        if (clampX) x = clamp(x, coords.x, coords.x2);
        if (clampY) y = clamp(y, coords.y, coords.y2);
        if (isOutsideBounds(anchorCullBounds, x, y)) {
            return;
        }
        const radius = Math.sqrt(encodeNumber(encoders.size, datum)) / 2;
        const shape = encodeString(encoders.shape, datum);
        const strokeWidth = encodeNumber(encoders.strokeWidth, datum);
        const lineShape = shape == "x" || shape == "+";
        const inward = lineShape
            ? properties.lineInwardStroke
            : properties.inwardStroke;
        if (inward && radius <= 0) return;
        const adjustedStrokeWidth =
            inward && !lineShape ? Math.min(strokeWidth, radius) : strokeWidth;
        const geometryRadius =
            inward && !lineShape ? radius - adjustedStrokeWidth / 2 : radius;
        const strokePadding = inward
            ? 0
            : properties.outsideStroke && !lineShape
              ? Math.max(0, strokeWidth) *
                (shape === "circle"
                    ? 1
                    : shape.startsWith("triangle-")
                      ? 2
                      : Math.SQRT2)
              : strokeWidth / 2;
        const conservativeRadius = radius * Math.SQRT2 + strokePadding;
        if (
            !intersectsBounds(
                visibleBounds,
                x - conservativeRadius,
                y - conservativeRadius,
                x + conservativeRadius,
                y + conservativeRadius
            )
        ) {
            return;
        }

        if (visitor) {
            instance.datum = datum;
            instance.shape = shape;
            instance.x = x;
            instance.y = y;
            instance.radius = radius;
            instance.geometryRadius = geometryRadius;
            instance.boundsRadius = conservativeRadius;
            instance.angle = encodeNumber(encoders.angle, datum);
            instance.strokeWidth = adjustedStrokeWidth;
            instance.lineShape = lineShape;
            visitor(instance);
        }
        instanceCount++;
    };

    if (forEachCandidate) {
        forEachCandidate(visit);
    } else {
        for (let datum = firstDatum; datum !== undefined; datum = readRow()) {
            visit(datum);
        }
    }
    return instanceCount;
}
