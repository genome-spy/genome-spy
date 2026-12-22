export { getScalePositionAdjustment } from "../data/columnar/kernels/scalePosition.js";

/**
 * Controller geometry stays in canvas coordinates. After a quarter turn,
 * local x increases upward and local y increases leftward.
 * @param {import("../spec/parameter.js").IntervalSelectionChannel} channel
 * @param {boolean} [rotated]
 */
export function screenAxis(channel, rotated) {
    return channel === (rotated ? "y" : "x") ? "x" : "y";
}

/**
 * @param {"x" | "y"} axis
 * @param {number} fraction Distance from the left or top, in plot units.
 * @param {boolean} [rotated]
 */
export function scaleFraction(axis, fraction, rotated) {
    return axis === "x" && !rotated ? fraction : 1 - fraction;
}

/** Invert using the actual occurrence size when a scale is shared by placements.
 * @param {import("../types/encoder.js").VegaScale} scale
 * @param {number} value
 * @param {number} extent
 */
export function invertScalePosition(scale, value, extent) {
    if (scale.type === "index" || scale.type === "locus") {
        const indexScale =
            /** @type {import("../genome/scaleIndex.js").ScaleIndex} */ (scale);
        return (
            indexScale.gapMapping(extent)?.invertPoint(value).value ??
            indexScale.invert(value)
        );
    }
    return /** @type {{invert: (value: number) => number}} */ (scale).invert(
        value
    );
}
