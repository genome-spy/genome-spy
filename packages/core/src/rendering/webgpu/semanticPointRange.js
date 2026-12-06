const MIN_NORMAL_F32 = 2 ** -126;

/** @param {number} value */
function isSubnormalF32(value) {
    return value !== 0 && Math.abs(value) < MIN_NORMAL_F32;
}

/** @type {WeakMap<Float32Array, -1 | 0 | 1>} */
const scoreOrders = new WeakMap();

/** @param {Float32Array} scores */
function scoreOrder(scores) {
    let order = scoreOrders.get(scores);
    if (order !== undefined) return order;

    const descending = scores[0] > scores.at(-1);
    order = descending ? -1 : 1;
    let previous = scores[0];
    for (const score of scores) {
        // Leave non-finite values and GPU subnormal handling to the shader.
        if (
            !Number.isFinite(score) ||
            isSubnormalF32(score) ||
            (descending ? score > previous : score < previous)
        ) {
            order = 0;
            break;
        }
        previous = score;
    }
    scoreOrders.set(scores, order);
    return order;
}

/**
 * Sorted scores put the surviving points in one draw range, so a binary
 * search skips rejected vertices in paint order. Check order once per immutable
 * uploaded array and round the threshold to match the shader's inclusive f32 test.
 *
 * @param {Float32Array} scores
 * @param {number} threshold
 * @param {[number, number]} range
 * @returns {boolean} Whether a single draw range represents the filter.
 */
export function resolveSemanticPointRange(scores, threshold, range) {
    const order = scoreOrder(scores);
    const cutoff = Math.fround(threshold);
    if (!order || Number.isNaN(cutoff) || isSubnormalF32(cutoff)) return false;

    const keepPrefix = order === -1;
    let low = 0;
    let high = scores.length;
    while (low < high) {
        const mid = low + Math.floor((high - low) / 2);
        if (scores[mid] >= cutoff === keepPrefix) low = mid + 1;
        else high = mid;
    }
    range[0] = keepPrefix ? 0 : low;
    range[1] = keepPrefix ? low : scores.length;
    return true;
}
