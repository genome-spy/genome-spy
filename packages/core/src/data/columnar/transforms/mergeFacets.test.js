import { expect, test } from "vitest";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";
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
