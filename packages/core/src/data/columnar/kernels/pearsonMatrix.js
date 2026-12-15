/**
 * Independent sums shorten the dependency chain in the inner loop.
 * @param {Float64Array} x
 * @param {Float64Array} y
 * @param {number} n
 */
function dot(x, y, n) {
    let even = 0;
    let odd = 0;
    let k = 0;
    for (; k + 1 < n; k += 2) {
        even += x[k] * y[k];
        odd += x[k + 1] * y[k + 1];
    }
    if (k < n) even += x[k] * y[k];
    return even + odd;
}

/**
 * Center relative to the first observation to retain small differences on
 * large offsets. A constant vector has zero norm and yields NaN.
 * @param {Float64Array} values
 * @param {number} n
 */
function center(values, n) {
    if (n < 2) return NaN;

    // A power of two preserves significant bits while keeping differences
    // and products in range, even near the largest finite double.
    let max = 0;
    for (let k = 0; k < n; k++) max = Math.max(max, Math.abs(values[k]));
    if (max === 0) return NaN;

    const scale = 2 ** Math.min(1023, Math.floor(Math.log2(max)));
    const origin = values[0] / scale;
    let sum = 0;
    for (let k = 0; k < n; k++) {
        values[k] = values[k] / scale - origin;
        sum += values[k];
    }

    const mean = sum / n;
    for (let k = 0; k < n; k++) values[k] -= mean;
    return dot(values, values, n);
}

/** @param {unknown} value */
function measurement(value) {
    if (typeof value === "number") return value;
    return typeof value === "string" && value.trim() ? Number(value) : NaN;
}

/**
 * Pack correlations and shared counts in lower-triangle row order.
 * @param {ArrayLike<unknown>[]} vectors
 * @param {boolean} squared
 */
export function pearsonMatrix(vectors, squared) {
    if (vectors.length > 1024)
        throw new Error(
            "Pearson matrices support at most 1024 vectors per group."
        );

    /** @type {boolean[]} */
    const complete = new Array(vectors.length).fill(true);
    const series = vectors.map((vector, i) => {
        if (
            !Array.isArray(vector) &&
            !(ArrayBuffer.isView(vector) && "length" in vector)
        )
            throw new Error("Expected an array of measurements.");
        if (vector.length !== vectors[0].length)
            throw new Error("Pearson vectors must have equal lengths.");

        const values = new Float64Array(vector.length);
        for (let k = 0; k < vector.length; k++) {
            const v = measurement(vector[k]);
            if (!Number.isFinite(v)) complete[i] = false;
            values[k] = v;
        }
        return values;
    });

    // Complete pairs need only a dot product. Keep raw samples for pairs
    // with gaps, whose means and norms depend on their shared observations.
    const gaps = complete.includes(false);
    const centered = series.map((v, i) =>
        gaps && complete[i] ? v.slice() : v
    );
    const squares = centered.map((v, i) =>
        complete[i] ? center(v, v.length) : NaN
    );

    const width = series[0]?.length ?? 0;
    const sharedX = new Float64Array(width);
    const sharedY = new Float64Array(width);
    const length = (series.length * (series.length + 1)) / 2;
    const value = new Float64Array(length);
    const count = new Uint32Array(length);
    let pair = 0;
    for (let j = 0; j < series.length; j++) {
        for (let i = 0; i <= j; i++, pair++) {
            let x = centered[i];
            let y = centered[j];
            let xx = squares[i];
            let yy = squares[j];
            let n = width;
            if (!complete[i] || !complete[j]) {
                x = sharedX;
                y = sharedY;
                n = 0;
                for (let k = 0; k < width; k++) {
                    const a = series[i][k];
                    const b = series[j][k];
                    if (Number.isFinite(a) && Number.isFinite(b)) {
                        x[n] = a;
                        y[n] = b;
                        n++;
                    }
                }
                xx = center(x, n);
                yy = center(y, n);
            }

            const r = Math.max(
                -1,
                Math.min(1, dot(x, y, n) / Math.sqrt(xx * yy))
            );
            value[pair] = squared ? r * r : r;
            count[pair] = n;
        }
    }
    return { value, count };
}
