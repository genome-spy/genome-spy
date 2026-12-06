import { bisector } from "d3-array";
import { radixSortIntoLookupArray } from "../utils/radixSort.js";
import { physicalIndex, rowCount } from "./columnar/block.js";
import { getColumn } from "./columnar/fields.js";
import { UNIQUE_ID_KEY } from "./columnar/kernels/identifierAllocator.js";
import { readCell } from "./columnar/nestedColumns.js";

/** @typedef {import("./columnar/collector.js").Snapshot} Snapshot */
/** @typedef {import("./columnar/block.js").Block} Block */
/** @typedef {(id: number) => number | undefined} FindRow */
/** @typedef {{start: number, length: number, readId: (row: number) => unknown}} Batch */

/** @type {WeakMap<Snapshot | Block, FindRow>} */
const indices = new WeakMap();

/** @param {Snapshot} snapshot @param {number} id */
export function findPickingRow(snapshot, id) {
    if (!isPickingId(id)) return;

    const { facets } = snapshot;
    // A single shared block also shares its selection and logical row order.
    const key =
        facets.length === 1 && facets[0].blocks.length === 1
            ? facets[0].blocks[0]
            : snapshot;
    let find = indices.get(key);
    if (!find) {
        find = buildIndex(facets);
        indices.set(key, find);
    }
    return find(id);
}

/** @param {unknown} id @returns {id is number} */
function isPickingId(id) {
    return typeof id === "number" && id >= 0 && Number.isSafeInteger(id);
}

/**
 * @param {import("./columnar/block.js").Table} facets
 * @returns {FindRow}
 */
function buildIndex(facets) {
    /** @type {Batch[]} */
    const batches = [];
    let start = 0;
    let count = 0;
    let min = Infinity;
    let max = -Infinity;
    for (const block of facets.flatMap(({ blocks }) => blocks)) {
        const length = rowCount(block);
        const column = getColumn(block, UNIQUE_ID_KEY);
        if (length && column) {
            const readId =
                column instanceof Float64Array
                    ? (/** @type {number} */ row) =>
                          column[physicalIndex(block, row)]
                    : (/** @type {number} */ row) =>
                          readCell(column, physicalIndex(block, row));
            // A full-length selection can use physical ID bounds without
            // gathering through the selection twice. Repeats only widen the bounds.
            const physicalIds =
                column instanceof Float64Array && length === block.length
                    ? column
                    : undefined;
            for (let i = 0; i < length; i++) {
                const id = physicalIds ? physicalIds[i] : readId(i);
                if (isPickingId(id)) {
                    if (id < min) min = id;
                    if (id > max) max = id;
                }
            }
            batches.push({ start, length, readId });
            count += length;
        }
        start += length;
    }

    if (min === Infinity) return () => undefined;

    const span = max - min + 1;
    // Keep dense storage bounded even when allocator ranges are far apart.
    if (span <= count * 2) {
        const rows = new Uint32Array(span);
        // Write backwards so duplicate IDs keep their first logical occurrence.
        for (let b = batches.length - 1; b >= 0; b--) {
            const { start, length, readId } = batches[b];
            for (let i = length - 1; i >= 0; i--) {
                const id = readId(i);
                if (isPickingId(id)) rows[id - min] = start + i + 1;
            }
        }
        return (id) => {
            const row = rows[id - min];
            if (row) return row - 1;
        };
    }

    const ids = new Float64Array(count);
    const rows = new Uint32Array(count);
    let offset = 0;
    for (const { start, length, readId } of batches) {
        for (let i = 0; i < length; i++) {
            const id = readId(i);
            if (isPickingId(id)) {
                ids[offset] = id;
                rows[offset++] = start + i;
            }
        }
    }
    // The stable permutation preserves logical order among equal IDs.
    const sorted = radixSortIntoLookupArray(ids.subarray(0, offset));
    const { left } = bisector((/** @type {number} */ index) => ids[index]);
    return (id) => {
        const index = sorted[left(sorted, id)];
        if (ids[index] === id) return rows[index];
    };
}
