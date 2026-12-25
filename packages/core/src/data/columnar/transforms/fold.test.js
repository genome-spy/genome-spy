import { expect, test } from "vitest";
import { getDenseFlatColumn, requireColumn } from "../fields.js";
import { runRows } from "../tests/fixtures.js";
import { createFold } from "./fold.js";

test("fold reads literal columns before overwriting either output", () => {
    const fold = createFold({ fields: ["value", "a.b[0]", "key", "missing"] });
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

test("fold rejects ambiguous names before receiving data", () => {
    expect(() => createFold({ fields: [] })).toThrow(/fields/);
    expect(() => createFold({ fields: new Array(1) })).toThrow(/fields/);
    expect(() => createFold({ fields: ["x", "x"] })).toThrow(/fields/);
    expect(() => createFold({ fields: ["x"], as: ["y", "y"] })).toThrow(/"as"/);
    expect(() => createFold({ fields: ["x"], as: ["__proto__", "y"] })).toThrow(
        /"as"/
    );
});
