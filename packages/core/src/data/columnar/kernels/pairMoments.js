/**
 * Normalize once per vector so all pairs share the same missing-value rules.
 * @param {ArrayLike<unknown>[]} vectors
 */
export function pairMoments(vectors) {
    if (!Array.isArray(vectors) || vectors.length > 1024)
        throw new Error("Pairwise requires a list of at most 1024 vectors.");
    const series = vectors.map((vector) => {
        if (
            !Array.isArray(vector) &&
            !(ArrayBuffer.isView(vector) && "length" in vector)
        )
            throw new Error("Expected an array of measurements.");
        if (vector.length !== vectors[0].length)
            throw new Error("Pairwise vectors must have equal lengths.");
        const values = new Float64Array(vector.length);
        let sum = 0,
            squares = 0;
        for (let k = 0; k < vector.length; k++) {
            const v = vector[k];
            const x = v == null ? NaN : Number(v);
            values[k] = x;
            sum += x;
            squares += x * x;
        }
        return { values, sum, squares };
    });

    const length = (series.length * (series.length + 1)) / 2;
    const columns = {
        n: new Uint32Array(length),
        sx: new Float64Array(length),
        sy: new Float64Array(length),
        sxx: new Float64Array(length),
        syy: new Float64Array(length),
        sxy: new Float64Array(length),
    };

    let pair = 0;
    for (const [j, y] of series.entries()) {
        for (let i = 0; i <= j; i++, pair++) {
            const x = series[i];
            const xs = x.values;
            const ys = y.values;
            // Complete vectors share marginal sums across every complete pair.
            if (Number.isFinite(x.sum) && Number.isFinite(y.sum)) {
                let dot = 0;
                for (let k = 0; k < xs.length; k++) dot += xs[k] * ys[k];
                columns.n[pair] = xs.length;
                columns.sx[pair] = x.sum;
                columns.sy[pair] = y.sum;
                columns.sxx[pair] = x.squares;
                columns.syy[pair] = y.squares;
                columns.sxy[pair] = dot;
                continue;
            }

            let n = 0,
                sx = 0,
                sy = 0,
                sxx = 0,
                syy = 0,
                sxy = 0;
            for (let k = 0; k < xs.length; k++) {
                const a = xs[k],
                    b = ys[k];
                if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
                n++;
                sx += a;
                sy += b;
                sxx += a * a;
                syy += b * b;
                sxy += a * b;
            }
            columns.n[pair] = n;
            columns.sx[pair] = sx;
            columns.sy[pair] = sy;
            columns.sxx[pair] = sxx;
            columns.syy[pair] = syy;
            columns.sxy[pair] = sxy;
        }
    }
    return { length, columns };
}
