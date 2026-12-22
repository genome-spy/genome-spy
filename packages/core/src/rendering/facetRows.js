import { inheritIndex } from "../data/columnarXIndex.js";

/** @typedef {import("../data/dataReadout.js").FacetRows} FacetRows */
/** @typedef {import("../data/dataReadout.js").Datum} Datum */

/** @type {WeakMap<FacetRows, Datum[]>} */
const prepared = new WeakMap();

/**
 * Prepare an indexed array for a consumer that needs random access. Borrow
 * native row arrays and reuse a columnar facet's preparation until it expires.
 * @param {FacetRows} facet
 * @returns {Datum[]}
 */
export function getFacetRowArray(facet) {
    if (Array.isArray(facet)) return facet;
    let rows = prepared.get(facet);
    if (!rows) {
        rows = Array.from(facet);
        inheritIndex(facet, rows);
        prepared.set(facet, rows);
    }
    return rows;
}
