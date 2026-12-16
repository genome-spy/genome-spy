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

    const end2 = mark.encoders[`${axis}2End`];
    const b = end.branches[0].accessor;
    const d = end2.branches[0].accessor;
    /** @param {typeof Math.min} reduce */
    const bound = (reduce) =>
        /** @type {import("../types/encoder.js").Accessor} */ (
            (datum) =>
                reduce(
                    +accessor(datum),
                    +b(datum),
                    +accessor2(datum),
                    +d(datum)
                )
        );
    return { accessor: bound(Math.min), accessor2: bound(Math.max) };
}
