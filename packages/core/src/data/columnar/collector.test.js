import { expect, test } from "vitest";
import { packRows } from "./fromRows.js";
import { snapshot } from "./collector.js";

test("reads logical rows across sparse, empty, and native blocks", () => {
    const value = [3, 5];
    /** @type {{value: number[], missing: undefined}} */
    const row = { value, missing: undefined };
    const packed = packRows([row, { value: null }], "rows");
    const native = {
        length: 3,
        columns: { value: Float64Array.of(NaN, 0, 0.1) },
        selection: Uint32Array.of(2, 0),
        file: "native",
    };
    const output = snapshot(
        [{ key: ["A"], blocks: [packed, packRows([]), native] }],
        4
    );
    row.value = [7];

    expect(output.rowCount).toBe(4);
    expect(output.readRow(0)).toStrictEqual({ value, missing: undefined });
    expect(output.readRow(1)).toStrictEqual({ value: null });
    expect(output.readRow(2)).toEqual({ value: 0.1 });
    expect(output.readRow(3)).toEqual({ value: NaN });
    expect(() => output.readRow(4)).toThrow(RangeError);
    expect(output.facets[0].blocks[2].columns.value).toBe(native.columns.value);
});

test("rejects accessor properties without calling their getters", () => {
    const row = {
        get value() {
            throw new Error("Getter ran");
        },
    };
    expect(() => packRows([{ value: 1 }, row])).toThrow(
        /must be a data property/i
    );
});
