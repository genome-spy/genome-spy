/**
 * A genomic reader can cover only the part of the viewport inside the assembly.
 * @param {readonly number[]} loaded
 * @param {readonly number[]} domain
 * @param {number} [genomeSize]
 */
export function coversDomain([from, to], [a, b], genomeSize) {
    let start = Math.min(a, b);
    let end = Math.max(a, b);
    if (genomeSize !== undefined) {
        start = Math.max(0, start);
        end = Math.min(genomeSize, end);
        if (start >= end) return false;
    }

    return start >= Math.min(from, to) && end <= Math.max(from, to);
}

/**
 * Fixed-size windows are active only while the visible span fits in one window.
 * @param {readonly number[]} domain
 * @param {number} size
 */
export function fitsWindow([a, b], size) {
    const span = Math.abs(b - a);
    return Number.isFinite(size) && span > 0 && span <= size;
}

/**
 * Round outwards to whole windows. Return the last interval by identity
 * when it still covers the aligned bounds at the same resolution.
 * @param {readonly number[]} domain
 * @param {number} size
 * @param {number | undefined} genomeSize Clip genomic reads to the assembly.
 * @param {number[] | null} [last]
 * @param {number} [lastSize]
 */
export function resolveWindow([a, b], size, genomeSize, last, lastSize) {
    let lo = Math.floor(Math.min(a, b) / size) * size;
    let hi = Math.ceil(Math.max(a, b) / size) * size;
    if (genomeSize !== undefined) {
        lo = Math.max(0, lo);
        hi = Math.min(genomeSize, hi);
    }

    return last && lastSize === size && lo >= last[0] && hi <= last[1]
        ? last
        : [lo, hi];
}
