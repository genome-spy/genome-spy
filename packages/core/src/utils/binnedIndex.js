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
    const startIndices = bounds.subarray(0, size).fill(MAX_INTEGER);
    const endIndices = bounds.subarray(size);
    const start = domain[0];
    const divisor = (domain[1] - start) / size;
    const getBin = binLocator(start, divisor, size);

    let lastIndex = MIN_INTEGER;
    let lastStart = -Infinity;
    let unordered = false;

    /**
     * Indexer for point items. Those have just a single coordinate.
     *
     * @param {T} datum
     * @param {number} startVertexIndex
     * @param {number} endVertexIndex
     */
    function binningIndexer(datum, startVertexIndex, endVertexIndex) {
        if (unordered) {
            return;
        }

        if (startVertexIndex > lastIndex) {
            lastIndex = startVertexIndex;
        } else {
            unordered = true;
            return;
        }

        const value = accessor(datum);

        if (!Number.isFinite(value) || value < lastStart) {
            unordered = true;
            return;
        }
        lastStart = value;

        const bin = getBin(value, false);

        if (startIndices[bin] > startVertexIndex) {
            startIndices[bin] = startVertexIndex;
        }

        if (endIndices[bin] < endVertexIndex) {
            endIndices[bin] = endVertexIndex;
        }
    }

    /**
     * Indexer for ranged items. Those have both start and end coordinates.
     *
     * @param {T} datum
     * @param {number} startVertexIndex
     * @param {number} endVertexIndex
     */
    function binningRangeIndexer(datum, startVertexIndex, endVertexIndex) {
        if (unordered) {
            return;
        }

        if (startVertexIndex > lastIndex) {
            lastIndex = startVertexIndex;
        } else {
            unordered = true;
            // TODO: Contextual info like view path
            console.debug(
                "Items (vertices) are not ordered properly. Disabling binned index."
            );
            return;
        }

        const start = accessor(datum);
        const end = accessor2(datum);

        if (!Number.isFinite(start) || !Number.isFinite(end)) {
            unordered = true;
            return;
        } else if (start < lastStart) {
            unordered = true;
            return;
        } else if (end < start) {
            unordered = true;
            return;
        }
        lastStart = start;

        const startBin = getBin(start, false);
        const endBin = start === end ? startBin : getBin(end, true);

        // TODO: This loop could probably be done as a more efficient post processing
        // step.
        for (let bin = startBin; bin <= endBin; bin++) {
            if (startIndices[bin] > startVertexIndex) {
                startIndices[bin] = startVertexIndex;
            }

            if (endIndices[bin] < endVertexIndex) {
                endIndices[bin] = endVertexIndex;
            }
        }
    }

    const getData = () => {
        if (unordered) {
            return undefined;
        }

        for (let i = 1; i < endIndices.length; i++) {
            if (endIndices[i] < endIndices[i - 1]) {
                endIndices[i] = endIndices[i - 1];
            }
        }

        let tail = true;

        for (let i = startIndices.length - 1; i > 0; i--) {
            if (tail && startIndices[i] == MAX_INTEGER) {
                startIndices[i] = endIndices[i];
                tail = false;
            } else if (startIndices[i - 1] > startIndices[i]) {
                startIndices[i - 1] = startIndices[i];
            }
        }

        return { start, divisor, bounds };
    };

    const indexer =
        accessor === accessor2 ? binningIndexer : binningRangeIndexer;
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
