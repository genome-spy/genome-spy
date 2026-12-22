import { expect, test } from "vitest";
import { materializeRows } from "../data/columnar/block.js";
import { getFacetRowArray } from "./facetRows.js";

test("reads only selected logical rows across blocks and reuses a containing window", () => {
    const blocks = [
        {
            length: 4,
            columns: { x: [1, 0, 2, 99] },
            selection: Uint32Array.of(1, 0, 2),
        },
        { length: 0, columns: {} },
        {
            length: 3,
            columns: { x: [5, 4, 3] },
            selection: Uint32Array.of(2, 1, 0),
        },
    ];
    const facet = {
        length: 6,
        blocks,
        [Symbol.iterator]: () => materializeRows(blocks),
    };
    const rows = getFacetRowArray(facet, [1, 5]);
    expect(rows.map((d) => d.x)).toEqual([1, 2, 3, 4]);

    /** @type {[number, number]} */
    const range = [2, 4];
    expect(getFacetRowArray(facet, range)).toBe(rows);
    expect(range).toEqual([1, 3]);
    expect(getFacetRowArray(facet)).toEqual(Array.from(facet));
});
