import { materializeRow, physicalIndex, rowCount } from "./block.js";

/** @typedef {import("./block.js").Table} Table */
/** @typedef {Readonly<{revision: number, facets: Table, rowCount: number, readRow: (index: number) => Record<string, unknown>}>} Snapshot */

/** @param {Table} facets @param {number} revision @returns {Snapshot} */
export function snapshot(facets, revision) {
    const blocks = facets.flatMap(({ blocks }) => blocks);
    let total = 0;
    const ends = blocks.map((block) => (total += rowCount(block)));

    return Object.freeze({
        revision,
        facets,
        rowCount: total,
        readRow(index) {
            if (!Number.isInteger(index) || index < 0 || index >= total) {
                throw new RangeError(`Row index out of range: ${index}`);
            }
            // Find the first block whose exclusive end follows the index.
            let lo = 0;
            let hi = ends.length;
            while (lo < hi) {
                const mid = lo + Math.floor((hi - lo) / 2);
                if (index < ends[mid]) hi = mid;
                else lo = mid + 1;
            }
            return materializeRow(
                blocks[lo],
                physicalIndex(blocks[lo], index - (lo ? ends[lo - 1] : 0))
            );
        },
    });
}
