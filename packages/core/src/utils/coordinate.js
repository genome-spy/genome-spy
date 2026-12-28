/**
 * Preserve numeric strings without turning a missing position into zero.
 * @param {unknown} value
 */
export function toCoordinate(value) {
    return value == null || value === "" ? NaN : +value;
}
