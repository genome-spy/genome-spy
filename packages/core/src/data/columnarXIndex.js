import { createBinningRangeIndexer } from "../utils/binnedIndex.js";
import { bindAccessorField } from "./columnar/accessors.js";
import { physicalIndex, rowCount } from "./columnar/block.js";
import { fieldPath, getDenseFlatColumn } from "./columnar/fields.js";

/** @typedef {import("./columnar/block.js").Block} Block */
/** @typedef {import("../spec/channel.js").Scalar} Scalar */
/** @typedef {NonNullable<import("../types/encoder.js").Accessor["fieldBinding"]>} Field */
/** @typedef {{x:string,x2:string,domain:[number,number]}} IndexRequest */
/** @typedef {IndexRequest & {bins:import("../utils/binnedIndex.js").BinnedIndex}} PreparedIndex */
/** @typedef {readonly Block[] | import("./dataReadout.js").FacetRows} Batch */

// A facet, its iterable and the corresponding Canvas array share one immutable order.
/** @type {WeakMap<Batch, PreparedIndex>} */
export const preparedIndexes = new WeakMap();

/** @param {Batch} from @param {Batch} to */
export function inheritIndex(from, to) {
    const index = preparedIndexes.get(from);
    if (index) preparedIndexes.set(to, index);
}

/**
 * Builds the same bins for row arrays and ordered column selections.
 * @template T
 * @param {number} count
 * @param {[number, number]} domain
 * @param {(datum: T) => number} x
 * @param {(datum: T) => number} [x2]
 */
export function createRowIndexer(count, domain, x, x2) {
    const binCount = Math.min(256, Math.ceil(Math.sqrt(count)));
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
    let offset = 0;
    /** @type {(row: number) => Scalar} */
    let readX;
    /** @type {(row: number) => Scalar} */
    let readX2;
    const indexer = createRowIndexer(
        count,
        domain,
        (/** @type {number} */ row) => /** @type {number} */ (readX(row)),
        x2 && ((row) => /** @type {number} */ (readX2(row)))
    );
    if (x2 && x.field !== x2.field && !x.normalize && !x2.normalize) {
        const span = singleBinSpan(blocks, x.field, x2.field, indexer.sameBin);
        if (span) {
            readX = () => span[0];
            readX2 = () => span[1];
            indexer(0, offset, offset + count);
            return indexer.getData();
        }
    }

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

/**
 * A whole lazy window can fit in one bin of a genome-wide index.
 * @param {readonly Block[]} blocks
 * @param {string} startField
 * @param {string} endField
 * @param {(a: number, b: number) => boolean} sameBin
 */
function singleBinSpan(blocks, startField, endField, sameBin) {
    const x = fieldPath(startField);
    const x2 = fieldPath(endField);
    if (x.length !== 1 || x2.length !== 1) return;

    let first = -1;
    let previous = -1;
    let maxEnd = 0;
    for (const block of blocks) {
        const count = rowCount(block);
        if (!count) continue;
        const starts = getDenseFlatColumn(block, x[0]);
        const ends = getDenseFlatColumn(block, x2[0]);
        if (!(starts instanceof Uint32Array && ends instanceof Uint32Array))
            return;

        const selection = block.selection;
        if (first < 0) first = starts[physicalIndex(block, 0)];
        if (!sameBin(first, starts[physicalIndex(block, count - 1)])) return;
        for (let i = 0; i < count; i++) {
            const row = selection ? selection[i] : i;
            const start = starts[row];
            const end = ends[row];
            if (start < previous || end < start) return;
            previous = start;
            maxEnd = Math.max(maxEnd, end);
        }
    }
    if (sameBin(first, maxEnd)) return [first, maxEnd];
}
