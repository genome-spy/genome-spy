import { createBinningRangeIndexer } from "../utils/binnedIndex.js";
import { bindAccessorField } from "./columnar/accessors.js";
import { physicalIndex, rowCount } from "./columnar/block.js";

/** @typedef {import("./columnar/block.js").Block} Block */
/** @typedef {import("../spec/channel.js").Scalar} Scalar */
/** @typedef {NonNullable<import("../types/encoder.js").Accessor["fieldBinding"]>} Field */
/** @typedef {{x:string,x2:string,domain:[number,number]}} IndexRequest */
/** @typedef {IndexRequest & {bins:import("../utils/binnedIndex.js").BinnedIndex}} PreparedIndex */

// The facet iterable preserves the immutable order of the published blocks.
/** @type {WeakMap<readonly Block[], PreparedIndex>} */
export const preparedIndexes = new WeakMap();

/**
 * Builds the same bins for row arrays and ordered column selections.
 * @template T
 * @param {number} count
 * @param {[number, number]} domain
 * @param {number} first
 * @param {number} last
 * @param {(datum: T) => number} x
 * @param {(datum: T) => number} [x2]
 */
export function createRowIndexer(count, domain, first, last, x, x2) {
    // With no interior bins, keep the scale extent for out-of-facet queries.
    // Longer intervals than the final row still populate the last
    // bin because both indexing and lookup clamp overflow to that bin.
    const binCount = Math.min(256, Math.ceil(Math.sqrt(count)));
    const span = last - first;
    if (binCount > 2 && Number.isFinite(span) && span / binCount > 0) {
        domain = [first, last];
    }
    return createBinningRangeIndexer(binCount, domain, x, x2);
}

/**
 * Index logical rows relative to the facet. Adapters resolve placement offsets at use time.
 * @param {readonly Block[]} blocks
 * @param {number} count
 * @param {[number, number]} domain
 * @param {Field} x
 * @param {Field} [x2]
 */
export function buildColumnarBins(blocks, count, domain, x, x2) {
    /** @type {(row: number) => Scalar} */
    let readX;
    /** @type {(row: number) => Scalar} */
    let readX2;
    if (!count) return;
    const first = blocks.find((b) => rowCount(b));
    const last = blocks.findLast((b) => rowCount(b));
    const indexer = createRowIndexer(
        count,
        domain,
        /** @type {number} */ (
            bindAccessorField(first, x)(physicalIndex(first, 0))
        ),
        /** @type {number} */ (
            bindAccessorField(
                last,
                x2 ?? x
            )(physicalIndex(last, rowCount(last) - 1))
        ),
        (/** @type {number} */ row) => /** @type {number} */ (readX(row)),
        x2 && ((row) => /** @type {number} */ (readX2(row)))
    );
    let offset = 0;
    for (const block of blocks) {
        const length = rowCount(block);
        if (!length) continue;
        readX = bindAccessorField(block, x);
        readX2 = x2 && bindAccessorField(block, x2);
        for (let i = 0; i < length; i++, offset++) {
            indexer(physicalIndex(block, i), offset, offset + 1);
        }
    }
    return indexer.getData();
}
