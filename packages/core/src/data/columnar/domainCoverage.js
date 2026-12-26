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
 * Round either domain direction outwards to whole windows.
 * @param {readonly number[]} interval
 * @param {number} size
 */
export function quantizeWindow([a, b], size) {
    return [
        Math.floor(Math.min(a, b) / size) * size,
        Math.ceil(Math.max(a, b) / size) * size,
    ];
}
