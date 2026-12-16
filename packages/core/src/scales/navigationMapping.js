import { bisectLeft } from "d3-array";

/** Weighted harmonic mean of adjacent secants preserves monotonicity on irregular intervals.
 * @param {Float64Array} x @param {Float64Array} y
 */
function tangents(x, y) {
    const m = new Float64Array(x.length);
    let width = x[1] - x[0];
    m[0] = (y[1] - y[0]) / width;
    let previous = m[0];
    for (let i = 1; i < x.length - 1; i++) {
        const w = x[i + 1] - x[i];
        const slope = (y[i + 1] - y[i]) / w;
        m[i] =
            (3 * (width + w)) /
            ((2 * w + width) / previous + (w + 2 * width) / slope);
        previous = slope;
        width = w;
    }
    m[m.length - 1] = previous;
    return m;
}

/** Include calibrated bounds once, keeping the data columns in draw order.
 * @param {Float64Array} a @param {Float64Array} b
 * @param {number[][]} bounds @param {boolean} cubic
 */
export function createMapping(a, b, bounds, cubic) {
    const x = new Float64Array(a.length + 2),
        y = new Float64Array(x.length);
    let n = 0;
    /** @param {number} u @param {number} v */
    function add(u, v) {
        if (n && u === x[n - 1] && v === y[n - 1]) return;
        if (n && (u <= x[n - 1] || v <= y[n - 1]))
            throw new Error("Positions conflict with the navigation extents.");
        x[n] = u;
        y[n++] = v;
    }
    add(bounds[0][0], bounds[1][0]);
    for (let i = 0; i < a.length; i++) add(a[i], b[i]);
    add(bounds[0][1], bounds[1][1]);
    const m = cubic && tangents(x.subarray(0, n), y.subarray(0, n));
    /** @param {number} i @param {number} t */
    function evaluate(i, t) {
        const s = 1 - t;
        return (
            y[i] +
            (y[i + 1] - y[i]) * t * t * (3 - 2 * t) +
            (x[i + 1] - x[i]) * s * t * (s * m[i] - t * m[i + 1])
        );
    }
    /** Invert the same curve so changing drivers does not change correspondence.
     * @param {number} value @param {boolean} reverse */
    return (value, reverse) => {
        const from = reverse ? y : x,
            to = reverse ? x : y;
        if (value <= from[0]) return to[0];
        if (value >= from[n - 1]) return to[n - 1];
        const j = bisectLeft(from, value, 1, n);
        if (value === from[j]) return to[j];
        const i = j - 1;
        const t = (value - from[i]) / (from[j] - from[i]);
        if (!m) return to[i] + t * (to[j] - to[i]);
        if (!reverse) return evaluate(i, t);
        let low = 0,
            high = 1;
        for (let k = 0; k < 52; k++) {
            const mid = (low + high) / 2;
            if (evaluate(i, mid) < value) low = mid;
            else high = mid;
        }
        return x[i] + ((x[j] - x[i]) * (low + high)) / 2;
    };
}
