import { expect, test } from "vitest";
import { packRows } from "../fromRows.js";
import { readRows } from "../tests/fixtures.js";
import { createCross } from "./cross.js";

/** @param {Record<string, unknown>[]} primary @param {Record<string, unknown>[]} foreign */
function cross(primary, foreign) {
    return readRows(
        createCross().run(
            [{ key: null, blocks: [packRows(primary)] }],
            {},
            { cross: [{ key: null, blocks: [packRows(foreign)] }] }
        )
    );
}

test("forms a primary-major Cartesian product in each facet", () => {
    const table = [
        { key: ["first"], blocks: [packRows([{ x: 1 }, { x: 2 }], "a")] },
        { key: ["second"], blocks: [packRows([{ x: 3 }], "b")] },
    ];
    const output = createCross().run(
        table,
        {},
        {
            cross: [
                { key: null, blocks: [packRows([{ y: "a" }, { y: "b" }])] },
            ],
        }
    );
    expect(output.map(({ key }) => key)).toEqual([["first"], ["second"]]);
    expect(output.map(({ blocks }) => blocks[0].file)).toEqual(["a", "b"]);
    expect(readRows(output)).toEqual([
        { x: 1, y: "a" },
        { x: 1, y: "b" },
        { x: 2, y: "a" },
        { x: 2, y: "b" },
        { x: 3, y: "a" },
        { x: 3, y: "b" },
    ]);
});

test("side replacement preserves the current storage even for equal values", () => {
    const op = createCross();
    /** @type {import("../table.js").Table} */
    const primary = [
        {
            key: null,
            blocks: [{ length: 2, columns: { x: Uint32Array.of(10, 20) } }],
        },
    ];
    /** @param {...(Uint32Array | Float64Array)} lanes */
    function product(...lanes) {
        const blocks = lanes.map((y) => ({ length: y.length, columns: { y } }));
        return op.run(primary, {}, { cross: [{ key: null, blocks }] })[0]
            .blocks[0].columns;
    }
    const y = Uint32Array.from({ length: 300 }, (_, i) => i);
    expect(product(new Float64Array(y)).y).toBeInstanceOf(Float64Array);
    const result = product(y);
    expect(result.x).toBeInstanceOf(Uint32Array);
    expect(result.y).toEqual(new Uint32Array([...y, ...y]));
    expect(product(y.subarray(0, 100), y.subarray(100)).y).toBe(result.y);
    const mixed = product(Uint32Array.of(1), Float64Array.of(-0.5));
    expect(mixed.y).toEqual(Float64Array.of(1, -0.5, 1, -0.5));
});

test("produces no rows when either input is empty", () => {
    expect(cross([], [{ y: 1 }])).toEqual([]);
    expect(cross([{ x: 1 }], [])).toEqual([]);
});

test("rejects duplicate output fields and heterogeneous foreign fields", () => {
    expect(() =>
        cross([{ shared: "primary" }], [{ shared: "foreign" }])
    ).toThrow(/Duplicate field: "shared"/);
    expect(() => cross([{ x: 1 }], [{ y: 1 }, { z: 2 }])).toThrow(
        /must have homogeneous fields/
    );
});

test("repeats selected rows without turning holes into explicit undefined", () => {
    const sparse = new Array(2);
    sparse[1] = undefined;
    const block = {
        length: 2,
        selection: Uint32Array.of(1, 0, 1),
        columns: { x: Float64Array.of(-0, 3), sparse },
    };
    const output = createCross().run(
        [{ key: null, blocks: [block] }],
        {},
        { cross: [{ key: null, blocks: [packRows([{ y: 1 }, { y: 2 }])] }] }
    );
    expect(readRows(output)).toStrictEqual([
        { x: 3, sparse: undefined, y: 1 },
        { x: 3, sparse: undefined, y: 2 },
        { x: -0, y: 1 },
        { x: -0, y: 2 },
        { x: 3, sparse: undefined, y: 1 },
        { x: 3, sparse: undefined, y: 2 },
    ]);
});
