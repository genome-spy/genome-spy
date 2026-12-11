import { expect, test } from "vitest";
import { materializeRows } from "../block.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { listColumn } from "../nestedColumns.js";
import { createMergeFacets } from "./mergeFacets.js";

test("merges selected rows across files without losing column or facet ownership", () => {
    const first = {
        ...packRows([{ start: 4 }, { start: 9 }, { start: 0 }], "first"),
        selection: Uint32Array.of(2, 0),
    };
    const second = packRows([{ start: 7 }], "second");
    const third = packRows([{ start: 1 }, { start: 5 }], "third");
    const result = createMergeFacets({ field: "start" }).run(
        [
            { key: ["A"], blocks: [first, packRows([]), second] },
            { key: ["B"], blocks: [third] },
        ],
        { groups: [{ key: ["group"], members: [["A"], ["B"], ["absent"]] }] },
        {}
    );
    const output = snapshot(result, 1);
    expect(
        Array.from(
            { length: output.rowCount },
            (_, i) => output.readRow(i).start
        )
    ).toEqual([0, 1, 4, 5, 7]);
    expect(result[0].blocks.map(({ file }) => file)).toEqual([
        "first",
        "third",
        "first",
        "third",
        "second",
    ]);
    expect(result[0].metadata.sampleCount).toBe(3);
    expect(result[0].blocks[0].columns).toBe(first.columns);
});

test("shares dictionary columns across selections and copies only when a batch needs other storage", () => {
    const block = {
        length: 5,
        file: "shared",
        columns: {
            start: Uint32Array.of(0, 1, 2, 3, 5),
            state: dictionaryColumn(
                Uint8Array.of(0, 0, 1, 1, 0),
                ["A", "B"],
                Uint8Array.of(29)
            ),
        },
    };
    /** @param {...number} rows */
    const select = (...rows) => ({
        ...block,
        selection: Uint32Array.from(rows),
    });
    const result = createMergeFacets({ field: "start" }).run(
        [
            { key: ["even"], blocks: [select(0, 2)] },
            { key: ["odd"], blocks: [select(1, 3)] },
            { key: ["other"], blocks: [{ ...select(4), file: "other" }] },
            {
                key: ["extra"],
                blocks: [packRows([{ start: 4, state: "C" }], "shared")],
            },
        ],
        {
            groups: [
                { key: ["sharing"], members: [["even"], ["odd"], ["other"]] },
                { key: ["copying"], members: [["even"], ["odd"], ["extra"]] },
            ],
        },
        {}
    );
    const [sharing, copying] = result;
    expect(sharing.blocks.map(({ file }) => file)).toEqual(["shared", "other"]);
    expect(sharing.blocks[0].columns).toBe(block.columns);
    expect(sharing.blocks[0].selection).toEqual(Uint32Array.of(0, 1, 2, 3));
    expect(Array.from(materializeRows(copying.blocks))).toEqual([
        { start: 0, state: "A" },
        { start: 1, state: null },
        { start: 2, state: "B" },
        { start: 3, state: "B" },
        { start: 4, state: "C" },
    ]);
});

test("coalesces shared row selections across merge batches", () => {
    const length = 10_000;
    const block = {
        length,
        file: "shared",
        columns: {
            start: Uint32Array.from({ length }, (_, row) => length - 1 - row),
        },
    };
    // Both samples are sorted by position and borrow the same reversed storage.
    const even = Uint32Array.from(
        { length: length / 2 },
        (_, row) => length - 1 - row * 2
    );
    const odd = even.map((row) => row - 1);
    const [group] = createMergeFacets({ field: "start" }).run(
        [
            { key: ["even"], blocks: [{ ...block, selection: even }] },
            { key: ["odd"], blocks: [{ ...block, selection: odd }] },
        ],
        { groups: [{ key: ["group"], members: [["even"], ["odd"]] }] },
        {}
    );

    expect(group.blocks).toHaveLength(1);
    expect(group.blocks[0].columns).toBe(block.columns);
    expect(group.blocks[0].selection).toEqual(block.columns.start);
});

test("batches interleaved complete rows while preserving ties and source layouts", () => {
    const first = packRows(
        [
            { start: 0, value: "a0" },
            { start: 2, value: "a2" },
        ],
        "shared"
    );
    const second = packRows(
        [
            { start: 1, value: "b1" },
            { start: 2, value: "b2" },
        ],
        "shared"
    );
    const sparse = packRows(
        [{ start: 3, value: undefined }, { start: 5 }],
        "shared"
    );
    const packed = {
        length: 1,
        file: "shared",
        columns: {
            start: [4],
            value: listColumn(Uint32Array.of(0, 1), ["child"]),
        },
    };
    const result = createMergeFacets({ field: "start" }).run(
        [
            { key: ["A"], blocks: [first, sparse] },
            { key: ["B"], blocks: [second, packed] },
        ],
        { groups: [{ key: ["group"], members: [["A"], ["B"]] }] },
        {}
    );
    const output = snapshot(result, 1);
    const [batch, beforePacked, betweenSparse, afterPacked] = result[0].blocks;
    expect(batch).toMatchObject({ length: 4, file: "shared" });
    expect(beforePacked.columns).toBe(sparse.columns);
    expect(betweenSparse.columns).toBe(packed.columns);
    expect(afterPacked.columns).toBe(sparse.columns);
    expect(
        Array.from({ length: output.rowCount }, (_, i) => output.readRow(i))
    ).toStrictEqual([
        { start: 0, value: "a0" },
        { start: 1, value: "b1" },
        { start: 2, value: "a2" },
        { start: 2, value: "b2" },
        { start: 3, value: undefined },
        { start: 4, value: ["child"] },
        { start: 5 },
    ]);
});
