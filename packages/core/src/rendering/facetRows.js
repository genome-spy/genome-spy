import {
    bindRowMaterializer,
    physicalIndex,
    rowCount,
} from "../data/columnar/block.js";

/** @typedef {import("../data/dataReadout.js").FacetRows} FacetRows */

/** @typedef {import("../data/dataReadout.js").Datum} Datum */

/**
 * Keep one window per immutable publication, shared by drawing and picking.
 * @type {WeakMap<FacetRows, {start:number, rows:Datum[]}>}
 */
const windows = new WeakMap();

/**
 * @param {FacetRows} facet
 * @param {[number, number]} [range] Logical bounds, rebased to the returned array.
 */
export function getFacetRowArray(facet, range) {
    if (Array.isArray(facet)) return facet;
    const start = facet.blocks && range ? range[0] : 0;
    const end = facet.blocks && range ? range[1] : facet.length;
    let window = windows.get(facet);
    if (
        !window ||
        start < window.start ||
        end > window.start + window.rows.length
    ) {
        const rows = facet.blocks
            ? readRange(facet.blocks, start, end)
            : Array.from(facet);
        window = { start, rows };
        windows.set(facet, window);
    }
    if (range) {
        range[0] -= window.start;
        range[1] -= window.start;
    }
    return window.rows;
}

/**
 * @param {readonly import("../data/columnar/block.js").Block[]} blocks
 * @param {number} start
 * @param {number} end
 */
function readRange(blocks, start, end) {
    const rows = [];
    let offset = 0;
    for (const block of blocks) {
        if (offset >= end) break;
        const length = rowCount(block);
        const from = Math.max(0, start - offset);
        const to = Math.min(length, end - offset);
        if (from < to) {
            const read = bindRowMaterializer(block);
            for (let i = from; i < to; i++)
                rows.push(read(physicalIndex(block, i)));
        }
        offset += length;
    }
    return rows;
}
