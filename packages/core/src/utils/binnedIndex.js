import clamp from "./clamp.js";

const MAX_INTEGER = 2 ** 31 - 1;
const MIN_INTEGER = -(2 ** 31);

/**
 * @callback Lookup
 * @param {number} start
 * @param {number} end
 * @param {[number, number]} [arr] Store the result into this array (and return it)
 * @returns {[number, number]}
 */

/**
 * A binned index for (overlapping) ranges that are sorted by their start position.
 * Each indexed range is associated with respective vertex indices.
 *
 * The indexing scheme is somewhat similar to Tabix (https://academic.oup.com/bioinformatics/article/27/5/718/262743).
 *
 * @param {number} size Number of bins
 * @param {[number, number]} domain Domain of positions
 * @param {(datum: T) => number} accessor Accessor for range's start position
 * @param {(datum: T) => number} [accessor2] Accessor for range's end position
 * @template T
 */
export function createBinningRangeIndexer(
    size,
    domain,
    accessor,
    accessor2 = accessor
) {
    // Both halves travel together in a single transferable buffer.
    const bounds = new Uint32Array(2 * size);
    const starts = bounds.subarray(0, size).fill(MAX_INTEGER);
    const ends = bounds.subarray(size);
    const start = domain[0];
    const divisor = (domain[1] - start) / size;
    const getBin = binLocator(start, divisor, size);

    const points = accessor === accessor2;

    let lastIndex = MIN_INTEGER;
    let lastStart = -Infinity;
    let unordered = false;

    /**
     * Points and coincident interval endpoints both occupy one bin. Read a
     * shared accessor only once and keep nonzero intervals half-open.
     * @param {T} datum
     * @param {number} first
     * @param {number} end
     */
    function indexer(datum, first, end) {
        if (unordered) return;
        if (!(first > lastIndex)) {
            unordered = true;
            return;
        }

        const x = accessor(datum);
        const x2 = points ? x : accessor2(datum);
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(x2) ||
            x < lastStart ||
            x2 < x
        ) {
            unordered = true;
            return;
        }
        lastIndex = first;
        lastStart = x;

        const startBin = getBin(x, false);
        const endBin = x === x2 ? startBin : getBin(x2, true);
        if (endBin < startBin) return; // Rounding can collapse a tiny range at a boundary.

        // A query needs the earliest row ending at or after its left bin
        // and the latest row starting at or before its right bin. Record
        // just the endpoints and propagate them once in getData().
        if (starts[endBin] > first) starts[endBin] = first;
        if (ends[startBin] < end) ends[startBin] = end;
    }

    const getData = () => {
        if (unordered) return;

        for (let i = 1; i < size; i++) {
            ends[i] = Math.max(ends[i - 1], ends[i]);
        }

        // Keep the final empty bin at the end of the data. Earlier empty
        // trailing bins retain the sentinel used by existing lookups.
        let last = size - 1;
        if (last > 0 && starts[last] === MAX_INTEGER) {
            starts[last] = ends[last];
            last--;
        }
        for (let i = last - 1; i >= 0; i--) {
            starts[i] = Math.min(starts[i], starts[i + 1]);
        }

        return { start, divisor, bounds };
    };

    return Object.assign(indexer, {
        getData,
        getIndex: () => createBinnedLookup(getData()),
        // Treat both extrema as points so a zero-width last interval is included.
        sameBin: (/** @type {number} */ a, /** @type {number} */ b) =>
            getBin(a, false) === getBin(b, false),
    });
}

/** @typedef {{start:number, divisor:number, bounds:Uint32Array<ArrayBuffer>}} BinnedIndex */

/**
 * Apply the current draw offset to facet-relative bounds without copying them.
 * @param {BinnedIndex | undefined} index
 * @param {number} [offset]
 * @returns {Lookup | undefined}
 */
export function createBinnedLookup(index, offset = 0) {
    if (!index) return;
    const { start, divisor, bounds } = index;
    const size = bounds.length / 2;
    const getBin = binLocator(start, divisor, size);
    return (lo, hi, out = [0, 0]) => {
        const first = bounds[getBin(lo, false)];
        const end = bounds[size + getBin(hi, true)];
        // Unfilled trailing bins retain the empty range sentinel.
        out[0] = first === MAX_INTEGER ? first : first + offset;
        out[1] = Math.max(out[0], end + offset);
        return out;
    };
}

/** @param {number} start @param {number} divisor @param {number} size */
function binLocator(start, divisor, size) {
    /** @param {number} pos @param {boolean} end */
    return (pos, end) => {
        const bin = (pos - start) / divisor;
        // An exclusive end on a boundary belongs to the preceding bin.
        return clamp(end ? Math.ceil(bin) - 1 : Math.floor(bin), 0, size - 1);
    };
}
