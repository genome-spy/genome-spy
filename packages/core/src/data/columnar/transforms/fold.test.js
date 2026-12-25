import { expect, test } from "vitest";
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

test("fold rejects ambiguous names before receiving data", () => {
    expect(() => createFold({ fields: [] })).toThrow(/fields/);
    expect(() => createFold({ fields: new Array(1) })).toThrow(/fields/);
    expect(() => createFold({ fields: ["x", "x"] })).toThrow(/fields/);
    expect(() => createFold({ fields: ["x"], as: ["y", "y"] })).toThrow(/"as"/);
    expect(() => createFold({ fields: ["x"], as: ["__proto__", "y"] })).toThrow(
        /"as"/
    );
});
