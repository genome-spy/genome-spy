import { visitRibbonInstances } from "../../../immediate/marks/ribbon.js";

/** @param {import("../../../../marks/mark.js").default} mark
 * @param {import("./index.js").SoftwarePickingMarkRenderingOptions} options */
export function renderRibbonPicking(mark, options) {
    const { rasterizer } = options;
    const points = new Float64Array(8);
    return visitRibbonInstances(mark, options, (ribbon, datum) => {
        const id = +mark.encoders.uniqueId(datum);
        if (!id) return;
        const {
            left,
            right,
            curved,
            vertical,
            fillOpacity,
            strokeOpacity,
            strokeWidth,
        } = ribbon;
        if (fillOpacity > 0) {
            const i = vertical ? 0 : 1;
            const j = 1 - i;
            const w0 = right[0][i] - left[0][i];
            const w1 = right[3][i] - left[3][i];
            const distance = left[3][j] - left[0][j];
            // Bound the deviation of each cubic from its chords to half a pixel.
            const extent = Math.max(
                Math.abs(distance),
                Math.abs(left[3][i] - left[0][i]),
                Math.abs(right[3][i] - right[0][i])
            );
            const count = curved
                ? Math.min(512, Math.ceil(Math.sqrt(1.5 * extent)))
                : 1;

            // Both sides share a longitudinal coordinate. Insert the exact
            // zero-width cross section so each cell remains convex.
            let crossing = Infinity;
            if (w0 * w1 < 0) {
                const s = w0 / (w0 - w1);
                crossing = curved
                    ? 0.5 - Math.sin(Math.asin(1 - 2 * s) / 3)
                    : s;
            }
            points[i] = left[0][i];
            points[2 + i] = right[0][i];
            points[j] = points[2 + j] = left[0][j];
            for (let k = 1; k <= count;) {
                const split = crossing < k / count;
                const t = split ? crossing : k++ / count;
                const s = curved ? t * t * (3 - 2 * t) : t;
                const u = curved ? (3 * t - s) / 2 : t;
                points[6 + i] = left[0][i] + s * (left[3][i] - left[0][i]);
                points[4 + i] = right[0][i] + s * (right[3][i] - right[0][i]);
                points[4 + j] = points[6 + j] = left[0][j] + u * distance;
                rasterizer.fillConvexPolygon(id, points);
                points[i] = points[6 + i];
                points[2 + i] = points[4 + i];
                points[j] = points[2 + j] = points[4 + j];
                if (split) crossing = Infinity;
            }
        }
        if (strokeOpacity > 0) {
            rasterizer.strokeSegment(id, ...left[0], ...right[0], strokeWidth);
            rasterizer.strokeSegment(id, ...left[3], ...right[3], strokeWidth);
            for (const side of [left, right]) {
                if (curved)
                    rasterizer.strokeCubic(
                        id,
                        ...side[0],
                        ...side[1],
                        ...side[2],
                        ...side[3],
                        strokeWidth
                    );
                else
                    rasterizer.strokeSegment(
                        id,
                        ...side[0],
                        ...side[3],
                        strokeWidth
                    );
            }
        }
    });
}
