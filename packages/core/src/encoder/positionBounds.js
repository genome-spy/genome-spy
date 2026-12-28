import { toCoordinate } from "../utils/coordinate.js";

/**
 * The viewport and search APIs consume a lower/upper pair. For ribbons on
 * one scale take the envelope of both directed intervals. Keep the actual
 * attachment order intact for drawing and endpoint selections.
 * @param {import("../marks/mark.js").default} mark
 * @param {"x"|"y"} axis
 * @param {import("../types/encoder.js").Accessor} accessor
 * @param {import("../types/encoder.js").Accessor} [accessor2]
 */
export function positionBounds(mark, axis, accessor, accessor2) {
    const end = mark.encoders[`${axis}End`];
    if (!end) return { accessor, accessor2 };

    const b = end.branches[0].accessor;
    // A target in viewport fractions cannot contribute to data-space bounds.
    if (!accessor2) return { accessor, accessor2: b };

    const d = mark.encoders[`${axis}2End`].branches[0].accessor;
    /** @param {typeof Math.min} reduce */
    const bound = (reduce) =>
        /** @type {import("../types/encoder.js").Accessor} */ (
            (datum) =>
                reduce(
                    toCoordinate(accessor(datum)),
                    toCoordinate(b(datum)),
                    toCoordinate(accessor2(datum)),
                    toCoordinate(d(datum))
                )
        );
    return { accessor: bound(Math.min), accessor2: bound(Math.max) };
}
