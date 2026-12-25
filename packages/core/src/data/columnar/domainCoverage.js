/**
 * A genomic reader can cover only the part of the viewport inside the assembly.
 * @param {readonly number[]} loaded
 * @param {readonly number[]} domain
 * @param {number} [genomeSize]
 */
export function coversDomain(loaded, domain, genomeSize) {
    let start = Math.min(domain[0], domain[1]);
    let end = Math.max(domain[0], domain[1]);
    if (genomeSize !== undefined) {
        start = Math.max(0, start);
        end = Math.min(genomeSize, end);
        if (start >= end) return false;
    }

    return (
        start >= Math.min(loaded[0], loaded[1]) &&
        end <= Math.max(loaded[0], loaded[1])
    );
}
