import { labelSpan } from "../../../fonts/textMetrics.js";
import { getScalePositionAdjustment } from "./scalePosition.js";
import {
    boundsOverlap,
    removeOverlappingAxisLabels,
} from "./axisLabelOverlap.js";

/** @typedef {import("../../../spec/transform.js").AxisLabelLayoutParams} AxisLabelLayoutParams */
/** @typedef {import("./scalePosition.js").LayoutScale} VegaScale */
/** @typedef {import("../../../spec/channel.js").Scalar} Scalar */
/**
 * @template Row
 * @typedef {{
 *   value: (row: Row) => Scalar,
 *   label: (row: Row) => unknown,
 *   explicit: (row: Row) => unknown,
 *   zoomExtent: (row: Row) => unknown,
 *   chromLabel: (row: Row) => string,
 *   labelWidth: (row: Row) => number,
 *   chromLabelWidth?: (row: Row) => number,
 *   setOffset: (row: Row, offset: number) => void,
 *   offset: (row: Row) => number,
 *   setVisible: (row: Row, visible: boolean) => void,
 * }} AxisLabelAccess
 */

/** @param {AxisLabelLayoutParams} params */
export function validateAxisLabelLayout(params) {
    if (
        (params.labelOverlap ||
            params.labelFlush !== false ||
            params.labelFlushZoomExtent) &&
        !isAxisAligned(params.labelAngle)
    ) {
        throw new Error(
            "Axis label layout requires an axis-aligned label angle."
        );
    }
}

/**
 * Compute visibility and offsets using the current scale and viewport.
 * @template Row
 * @param {AxisLabelLayoutParams} params
 * @param {VegaScale} scale
 * @param {number} axisLength
 * @param {Iterable<Row>} input
 * @param {AxisLabelAccess<NoInfer<Row>>} access
 * @returns {Row[]}
 */
export function layoutAxisLabels(params, scale, axisLength, input, access) {
    /** @type {Row[]} */
    const rows = [];

    const positionAdjustment = getScalePositionAdjustment(scale);
    const scaleValue = /** @type {(value: Scalar) => number} */ (scale);
    const mapping =
        "gapMapping" in scale ? scale.gapMapping(axisLength) : undefined;
    /** @param {Scalar} value */
    const position = (value) =>
        (mapping
            ? /** @type {import("./scalePosition.js").GapMapping} */ (
                  mapping
              ).position(value, 0.5)
            : scaleValue(value) + positionAdjustment) * axisLength;
    /** @param {Row} row @param {number} point */
    const labelBounds = (row, point) =>
        getAxisLabelBounds(
            point,
            access.labelWidth(row),
            params.labelFontSize +
                labelSpan(access.label(row), params.labelFontSize),
            params.labelAngle,
            params.channel,
            params.labelAlign,
            params.labelBaseline
        );
    const genome = access.chromLabelWidth
        ? /** @type {import("./scalePosition.js").LayoutScale} */ (
              scale
          ).genome()
        : undefined;
    for (const row of input) {
        // Unlabeled minor ticks have no numeric label to collide with.
        if (genome && access.label(row) !== "") {
            const chromosome = genome.getChromosome(access.chromLabel(row));
            const numericBounds = labelBounds(
                row,
                (scaleValue(access.value(row)) + positionAdjustment) *
                    axisLength
            );
            const chromosomeStart =
                scale(chromosome.continuousStart) * axisLength;
            const chromosomeEnd =
                (mapping
                    ? /** @type {import("./scalePosition.js").GapMapping} */ (
                          mapping
                      ).position(chromosome.continuousEnd, 0, true)
                    : scale(chromosome.continuousEnd)) * axisLength;
            const chromosomeBounds = getRangedLabelBounds(
                chromosomeStart,
                chromosomeEnd,
                access.chromLabelWidth(row),
                params.chromLabelPadding,
                params.chromLabelAlign,
                axisLength
            );
            if (
                boundsOverlap(
                    numericBounds,
                    chromosomeBounds,
                    params.chromLabelSpacing
                )
            )
                continue;
        }
        rows.push(row);
    }

    for (const row of rows) {
        const value = access.value(row);
        const point = position(value);
        const layoutOffset =
            params.labelFlushZoomExtent && access.zoomExtent(row)
                ? getZoomExtentFlushedLabelOffset(
                      point,
                      labelBounds(row, 0),
                      axisLength,
                      params.labelFlushOffset
                  )
                : params.labelFlush === false
                  ? 0
                  : getFlushedLabelOffset(
                        point,
                        labelBounds(row, 0),
                        axisLength,
                        params.labelFlush,
                        params.labelFlushOffset
                    );
        const encodedOffset =
            params.channel === "x" ? layoutOffset : -layoutOffset;
        access.setOffset(row, encodedOffset);
    }

    const method = getOverlapMethod(params.labelOverlap, scale);
    const candidates = rows.filter((row) => {
        if (access.label(row) === "") return false;
        if (scale.type !== "band" && scale.type !== "point") return true;
        const center = position(access.value(row));
        return center >= 0 && center <= axisLength;
    });
    /** @param {Row} row @returns {[number, number]} */
    const getBounds = (row) => {
        const bounds = labelBounds(row, position(access.value(row)));
        const encodedOffset = access.offset(row);
        const offset = params.channel === "x" ? encodedOffset : -encodedOffset;
        return [bounds[0] + offset, bounds[1] + offset];
    };
    const visibleRows = method
        ? removeOverlappingLabelsByPriority(
              candidates,
              getBounds,
              access.explicit,
              method,
              params.labelSeparation
          )
        : candidates;

    /** @type {Set<Scalar>} */
    const visible = new Set();
    for (const row of visibleRows) visible.add(access.value(row));
    for (const row of rows)
        access.setVisible(row, visible.has(access.value(row)));

    return rows;
}

/** @param {AxisLabelLayoutParams["labelOverlap"]} method @param {VegaScale} scale */
function getOverlapMethod(method, scale) {
    switch (method) {
        case false:
        case "parity":
        case "greedy":
            return method;
        case "auto":
            // Mirror vega-scale's isLogarithmic for built-in scales. GenomeSpy
            // also uses greedy placement for symlog. Importing the registry
            // here would load it even for unrelated columnar operators.
            return scale.type === "log" ||
                scale.type === "symlog" ||
                scale.type === "sequential-log" ||
                scale.type === "diverging-log"
                ? "greedy"
                : "parity";
        default:
            throw new Error("Invalid axis label overlap method: " + method);
    }
}

/**
 * Explicit ticks are reduced first. Generated labels may use the remaining
 * space but cannot displace a surviving explicit label.
 *
 * @template Row
 * @param {Row[]} candidates
 * @param {(row: Row) => [number, number]} getBounds
 * @param {(row: Row) => unknown} isExplicit
 * @param {"parity" | "greedy"} method
 * @param {number} separation
 */
function removeOverlappingLabelsByPriority(
    candidates,
    getBounds,
    isExplicit,
    method,
    separation
) {
    const explicitCandidates = candidates.filter(isExplicit);
    const visibleExplicit = removeOverlappingAxisLabels(
        explicitCandidates,
        getBounds,
        method,
        separation
    );
    const generatedCandidates = candidates.filter(
        (datum) =>
            !isExplicit(datum) &&
            visibleExplicit.every(
                (explicitDatum) =>
                    !boundsOverlap(
                        getBounds(datum),
                        getBounds(explicitDatum),
                        separation
                    )
            )
    );
    const visibleGenerated = removeOverlappingAxisLabels(
        generatedCandidates,
        getBounds,
        method,
        separation
    );

    return visibleExplicit.concat(visibleGenerated);
}

/**
 * @param {number} position
 * @param {number} width
 * @param {number} height
 * @param {number} angle
 * @param {"x" | "y"} channel
 * @param {"left" | "center" | "right"} align
 * @param {"alphabetic" | "baseline" | "top" | "middle" | "bottom"} baseline
 * @returns {[number, number]}
 */
export function getAxisLabelBounds(
    position,
    width,
    height,
    angle,
    channel,
    align,
    baseline
) {
    const x1 = -getAlignmentFactor(align) * width;
    const x2 = x1 + width;
    const y1 = -getBaselineFactor(baseline) * height;
    const y2 = y1 + height;
    const radians = (-angle * Math.PI) / 180;
    const sin = Math.sin(radians);
    const cos = Math.cos(radians);
    const a = channel == "x" ? x1 * cos - y1 * sin : x1 * sin + y1 * cos;
    const b = channel == "x" ? x2 * cos - y1 * sin : x2 * sin + y1 * cos;
    const c = channel == "x" ? x2 * cos - y2 * sin : x2 * sin + y2 * cos;
    const d = channel == "x" ? x1 * cos - y2 * sin : x1 * sin + y2 * cos;

    return [position + Math.min(a, b, c, d), position + Math.max(a, b, c, d)];
}

/** @param {"left" | "center" | "right"} align */
function getAlignmentFactor(align) {
    switch (align) {
        case "left":
            return 0;
        case "center":
            return 0.5;
        case "right":
            return 1;
        default:
            throw new Error("Invalid label alignment: " + align);
    }
}

/**
 * @param {"alphabetic" | "baseline" | "top" | "middle" | "bottom"} baseline
 */
function getBaselineFactor(baseline) {
    switch (baseline) {
        case "top":
            return 0;
        case "middle":
            return 0.5;
        case "bottom":
        case "alphabetic":
        case "baseline":
            return 1;
        default:
            throw new Error("Invalid label baseline: " + baseline);
    }
}

/** @param {number} angle */
function isAxisAligned(angle) {
    return angle % 90 == 0;
}

/**
 * Returns the main-axis pixel offset that visually reproduces Vega's endpoint
 * alignment while keeping GenomeSpy's text alignment and tick value unchanged.
 * Based on Vega's flush classification semantics:
 * https://github.com/vega/vega/blob/c03b7d0fe369be1a6e81d23dc899aef6eb7da967/packages/vega-util/src/flush.ts
 *
 * @param {number} position
 * @param {[number, number]} relativeBounds
 * @param {number} axisLength
 * @param {number} threshold
 * @param {number} outwardOffset
 */
export function getFlushedLabelOffset(
    position,
    relativeBounds,
    axisLength,
    threshold,
    outwardOffset
) {
    const startDistance = Math.abs(position);
    const endDistance = Math.abs(axisLength - position);

    if (startDistance < endDistance && startDistance <= threshold) {
        return -relativeBounds[0] - outwardOffset;
    } else if (endDistance <= threshold) {
        return -relativeBounds[1] + outwardOffset;
    } else {
        return 0;
    }
}

/**
 * Moves a configured zoom-extent label inward only when it protrudes beyond
 * the nearest viewport edge. This accommodates index and locus ticks whose
 * anchors are centered inside their endpoint bands.
 *
 * @param {number} position
 * @param {[number, number]} relativeBounds
 * @param {number} axisLength
 * @param {number} outwardOffset
 */
export function getZoomExtentFlushedLabelOffset(
    position,
    relativeBounds,
    axisLength,
    outwardOffset
) {
    if (position < axisLength - position) {
        return Math.max(0, -position - relativeBounds[0] - outwardOffset);
    } else {
        return Math.min(
            0,
            axisLength - position - relativeBounds[1] + outwardOffset
        );
    }
}

/**
 * Conservatively approximates a ranged text mark using its visible chromosome
 * interval. A squeezed label occupies the whole visible interval. Partially
 * visible text is kept inside the viewport, which may cull one extra numeric
 * label but cannot leave an overlap.
 *
 * @param {number} start
 * @param {number} end
 * @param {number} width
 * @param {number} padding
 * @param {"left" | "center" | "right"} align
 * @param {number} viewportLength
 * @returns {[number, number]}
 */
export function getRangedLabelBounds(
    start,
    end,
    width,
    padding,
    align,
    viewportLength
) {
    const rangeStart = Math.min(start, end);
    const rangeEnd = Math.max(start, end);
    const span = rangeEnd - rangeStart;
    const visibleStart = Math.max(0, rangeStart);
    const visibleEnd = Math.min(viewportLength, rangeEnd);
    const paddedWidth = width + 2 * padding;
    const availableSpan = span - padding;

    if (paddedWidth > availableSpan) {
        return [visibleStart, visibleEnd];
    }

    switch (align) {
        case "left": {
            const anchor = visibleStart + padding;
            return [anchor, anchor + width];
        }
        case "center": {
            const anchor = Math.max(
                width / 2,
                Math.min(
                    viewportLength - width / 2,
                    (visibleStart + visibleEnd) / 2
                )
            );
            return [anchor - width / 2, anchor + width / 2];
        }
        case "right": {
            const anchor = visibleEnd - padding;
            return [anchor - width, anchor];
        }
        default:
            throw new Error("Invalid chromosome label alignment: " + align);
    }
}
