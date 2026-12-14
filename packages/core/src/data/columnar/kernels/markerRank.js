import { bisectRight } from "d3-array";
import { scaleLinear } from "d3-scale";

/** Map chromosome bounds to cell edges and marker positions to cell centers.
 * Co-located markers share the width of their genomic base in input order.
 * @param {number[]} positions Sorted, linearized marker positions.
 * @param {number} start
 * @param {number} end
 */
export function markerRankScale(positions, start, end) {
    const bases = [start];
    const ranks = [0];
    for (let first = 0; first < positions.length;) {
        const bp = positions[first];
        const next = bisectRight(positions, bp, first + 1);
        if (next === first + 1) {
            bases.push(bp + 0.5);
            ranks.push(first + 0.5);
        } else {
            bases.push(bp, bp + 1);
            ranks.push(first, next);
        }
        first = next;
    }
    bases.push(end);
    ranks.push(positions.length);
    return scaleLinear().domain(bases).range(ranks).clamp(true);
}

/** @typedef {{first: number, dimension: import("../../rasterTile.js").RasterDimension}} MarkerRun */

/**
 * Place whole cells on a regular grid in rank space. The first and last
 * visible cells narrow symmetrically around their centers at the viewport
 * edge, so their pair strips enter and leave the triangle continuously.
 * @param {number} left Linearized base at the left of the visible chromosome.
 * @param {number} right
 * @param {number} low Fractional rank at the left edge.
 * @param {number} high Fractional rank at the right edge.
 * @returns {MarkerRun[]}
 */
export function markerRuns(left, right, low, high) {
    if (high <= low) return [];
    const step = (right - left) / (high - low);
    const first = Math.max(0, Math.ceil(low - 0.5));
    const end = Math.floor(high - 0.5) + 1;
    /** @type {MarkerRun[]} */
    const runs = [];

    /** @param {number} rank */
    const base = (rank) => Math.round(left + (rank - low) * step);

    /** @param {number} from @param {number} to @param {number} a @param {number} b */
    function add(from, to, a, b) {
        const count = to - from;
        if (count <= 0 || a >= b) return;
        let origin = base(a);
        let limit = base(b);
        if (origin === limit) {
            // Preserve a typed SNP at base resolution when an edge interval
            // rounds to zero. A locus raster needs distinct whole-base ends.
            origin = Math.floor(left + ((a + b) / 2 - low) * step);
            limit = origin + 1;
        }
        const stride = (limit - origin) / count;
        // A locus tile needs exactly representable integer endpoints. Power-of-two
        // counts can always reproduce the integer span with a binary fraction.
        if (origin + stride * count !== limit) {
            const middle = from + 2 ** Math.floor(Math.log2(count - 1));
            const cut = a + ((middle - from) / count) * (b - a);
            add(from, middle, a, cut);
            add(middle, to, cut, b);
        } else {
            runs.push({
                first: from,
                dimension: { origin, step: stride, count },
            });
        }
    }

    /** @param {number} index */
    function addEdge(index) {
        const center = index + 0.5;
        const half = Math.min(0.5, center - low, high - center);
        add(index, index + 1, center - half, center + half);
    }

    if (first < end) {
        const innerFirst = Math.ceil(low);
        const innerEnd = Math.floor(high);
        if (first < innerFirst) addEdge(first);
        add(innerFirst, innerEnd, innerFirst, innerEnd);
        if (end > innerEnd && end - 1 >= innerFirst) addEdge(end - 1);
    }
    return runs;
}
