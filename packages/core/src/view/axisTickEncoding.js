import { isExprRef } from "../paramRuntime/exprRef.js";
import { isIndexLikeDomainType } from "../scales/indexLikeDomainUtils.js";

/**
 * Quantitative fields can use an index scale. Keep the resolved axis object's
 * identity for paired guides that share a tick source.
 * @param {import("../spec/axis.js").GenomeAxis} axis
 * @param {import("../scales/scaleResolution.js").default} resolution
 */
export function resolveMinorTicks(axis, resolution) {
    if (
        (axis.minorTicks || axis.minorGrid) &&
        !isIndexLikeDomainType(resolution.getResolvedScaleType())
    ) {
        return { ...axis, minorTicks: false, minorGrid: false };
    }
    return axis;
}

/** @param {number|string|import("../spec/parameter.js").ExprRef} value */
function literal(value) {
    return isExprRef(value) ? "(" + value.expr + ")" : JSON.stringify(value);
}

/** @param {boolean} showMinor */
export function tickEncoder(showMinor) {
    /**
     * Keep constant encodings unless the two tick styles differ.
     * @template {string | number} T
     * @param {T | import("../spec/parameter.js").ExprRef} major
     * @param {T | import("../spec/parameter.js").ExprRef} [minor]
     */
    return (major, minor) => {
        if (!showMinor || minor === undefined || major === minor)
            return { value: major };
        return {
            expr: `datum.major ? ${literal(major)} : ${literal(minor)}`,
            scale: /** @type {null} */ (null),
        };
    };
}

/**
 * @param {boolean} major
 * @param {boolean} minor
 * @returns {import("../spec/transform.js").TransformParams[] | undefined}
 */
export function tickFilter(major, minor) {
    if (major && minor) return;
    return [{ type: "filter", expr: major ? "datum.major" : "!datum.major" }];
}
