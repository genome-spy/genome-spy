import { expect, test } from "vitest";
import {
    getDenseFlatColumn,
    getDictionaryColumn,
    requireColumn,
} from "../fields.js";
import { snapshot } from "../collector.js";
import { runRows } from "../tests/fixtures.js";
import { createFold } from "./fold.js";

test("fold reads escaped names before overwriting either output", () => {
    const fold = createFold({
        fields: ["value", "a\\.b\\[0\\]", "key", "missing"],
    });
    expect(
        runRows(fold, [{ key: "old", value: null, "a.b[0]": 7 }])
    ).toStrictEqual([
        { key: "value", value: null, "a.b[0]": 7 },
        { key: "a.b[0]", value: 7, "a.b[0]": 7 },
        { key: "key", value: "old", "a.b[0]": 7 },
        { key: "missing", value: undefined, "a.b[0]": 7 },
    ]);
});

test("fold certifies only complete inherited columns across repeated selections", () => {
    // An explicit undefined is present. The hole at row zero is missing.
    const sparse = new Array(3);
    sparse[2] = "last";
    const block = {
        length: 3,
        selection: Uint32Array.of(2, 0, 2),
        columns: {
            a: [1, 2, 3],
            b: [4, 5, 6],
            label: [undefined, "skip", "end"],
            sparse,
        },
    };
    const fold = createFold({ fields: ["b", "a"] });
    const [facet] = fold.run([{ key: null, blocks: [block] }], {}, {});
    const [output] = facet.blocks;

    expect(output.columns.value).toEqual([6, 3, 4, 1, 6, 3]);
    expect(getDenseFlatColumn(output, "label")).toStrictEqual([
        "end",
        "end",
        undefined,
        undefined,
        "end",
        "end",
    ]);
    expect(() => requireColumn(output, ["sparse"])).toThrow(
        /Invalid field "sparse"/
    );
});

test("fold repeats field paths in order, even when output names coincide", () => {
    const fold = createFold({
        fields: ["x.a[0]", "x.b", "x.a[0]"],
        as: ["x", "x"],
    });
    expect(runRows(fold, [{ x: { a: [4], b: 2 } }])).toStrictEqual([
        { x: 4 },
        { x: 2 },
        { x: 4 },
    ]);
});

test("fold rejects invalid names before receiving data", () => {
    expect(() => createFold({ fields: [] })).toThrow(/fields/);
    expect(() => createFold({ fields: ["."] })).toThrow(/empty field path/);
    expect(() => createFold({ fields: new Array(1) })).toThrow(/fields/);
    expect(() => createFold({ fields: ["x"], as: ["", "y"] })).toThrow(/"as"/);
    expect(() => createFold({ fields: ["x"], as: ["__proto__", "y"] })).toThrow(
        /"as"/
    );
});

test("fold keeps compatible typed values without coercing other inputs", () => {
    const fold = createFold({ fields: ["a", "b"] });
    const a = Uint16Array.of(7, 42);
    /** @param {Uint16Array | Float32Array} b */
    const values = (b) => {
        const block = {
            length: 2,
            columns: { a, b },
            selection: Uint32Array.of(1, 0),
        };
        const [facet] = fold.run([{ key: null, blocks: [block] }], {}, {});
        return facet.blocks[0].columns.value;
    };

    expect(values(Uint16Array.of(3, 4))).toStrictEqual(
        Uint16Array.of(42, 4, 7, 3)
    );
    expect(values(Float32Array.of(-0.5, 1.5))).toEqual([42, 1.5, 7, -0.5]);
    expect(values(Uint16Array.of(3))).toStrictEqual([42, undefined, 7, 3]);
});

test("fold keys retain field order beyond one-byte dictionary codes", () => {
    const fields = Array.from({ length: 257 }, (_, i) => "sample" + i);
    const block = {
        length: 10,
        columns: { sample256: new Float32Array(10).fill(42) },
    };
    const output = createFold({ fields }).run(
        [{ key: null, blocks: [block] }],
        {},
        {}
    );
    const rows = snapshot(output, 1);

    expect(getDictionaryColumn(output[0].blocks[0], "key")).toBeDefined();
    expect(rows.readRow(256)).toMatchObject({ key: "sample256", value: 42 });
    expect(rows.readRow(257)).toMatchObject({
        key: "sample0",
        value: undefined,
    });
});
