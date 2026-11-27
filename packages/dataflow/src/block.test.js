import { expect, test } from "vitest";
import { separateRepeatedRows } from "./block.js";
import { packRows } from "./fromRows.js";

test("validates each selection independently over shared columns", () => {
    const source = packRows([{ value: 3 }, { value: 7 }], "input");
    const increasing = { ...source, selection: Uint32Array.of(0, 1) };
    expect(separateRepeatedRows(increasing)).toBe(increasing);

    const unique = { ...source, selection: Uint32Array.of(1, 0) };
    expect(separateRepeatedRows(unique)).toBe(unique);

    const rewritten = {
        ...unique,
        columns: { value: Float64Array.of(4, 8) },
    };
    expect(separateRepeatedRows(rewritten)).toBe(rewritten);

    const repeated = { ...unique, selection: Uint32Array.of(0, 1, 0) };
    expect(separateRepeatedRows(repeated)).toMatchObject({
        file: "input",
        columns: { value: [3, 7, 3] },
        selection: undefined,
    });
});
