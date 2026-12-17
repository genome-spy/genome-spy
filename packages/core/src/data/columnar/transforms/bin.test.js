import { expect, test } from "vitest";
import { createBin } from "./bin.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";
import { materializeRows } from "../block.js";

test("infers bins from selected rows across blocks, separately for each facet", () => {
    const first = {
        ...packRows([{ "a.b": 100 }, { "a.b": 1.2 }, { "a.b": 2.7 }], "first"),
        selection: Uint32Array.of(2, 1, 2),
    };
    const input = [
        {
            key: ["low"],
            blocks: [first, packRows([{ "a.b": 5 }], "second")],
        },
        { key: ["high"], blocks: [packRows([{ "a.b": 33 }, { "a.b": 47 }])] },
    ];
    const bin = createBin({ field: "a\\.b", maxbins: 2 });
    const output = bin.run(input, {}, {});
    expect(
        Array.from(
            materializeRows(output.flatMap(({ blocks }) => blocks)),
            ({ bin0, bin1 }) => [bin0, bin1]
        )
    ).toEqual([
        [2, 4],
        [0, 2],
        [2, 4],
        [4, 6],
        [30, 40],
        [40, 50],
    ]);
    const binned = output[0].blocks[0];
    expect(binned.file).toBe("first");
    expect(binned.selection).toBe(first.selection);
    expect(binned.columns["a.b"]).toBe(first.columns["a.b"]);
});

test("shares fractional edges and assigns the final edge to the last bin", () => {
    const rows = [-0.5, -0.3, -0.2, 0.1, 0.2, 0.3, 0.4, null, NaN, "0.1"];
    const bin = createBin({ field: "value", extent: [-0.3, 0.3], step: 0.1 });
    const output = bin.run(
        [{ key: null, blocks: [packRows(rows.map((value) => ({ value })))] }],
        {},
        {}
    );
    const { bin0, bin1 } = output[0].blocks[0].columns;
    expect(bin0[0]).toBeNull();
    expect(bin0[1]).toBeCloseTo(-0.3);
    expect(Array.from(bin0).slice(2)).toEqual([
        -0.2,
        0.1,
        0.2,
        0.2,
        null,
        null,
        null,
        null,
    ]);
    expect(bin1[1]).toBe(bin0[2]);
    expect(bin1[3]).toBe(bin0[4]);
    expect(bin1[5]).toBeCloseTo(0.3);
    expect(bin1[6]).toBeNull();
});

test("keeps a bin for a constant input and writes null when no extent can be inferred", () => {
    const bin = createBin({ field: "value", step: 2, as: ["start", "end"] });
    const output = bin.run(
        [
            { key: ["constant"], blocks: [packRows([{ value: 4 }])] },
            { key: ["invalid"], blocks: [packRows([{ value: Infinity }])] },
            { key: ["empty"], blocks: [] },
        ],
        {},
        {}
    );
    const result = snapshot(output, 1);
    expect(result.readRow(0)).toEqual({ value: 4, start: 4, end: 6 });
    expect(result.readRow(1)).toEqual({
        value: Infinity,
        start: null,
        end: null,
    });
});
