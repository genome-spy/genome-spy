import { expect, test } from "vitest";
import { separateRepeatedRows } from "./block.js";
import { dictionaryColumn } from "./dictionaryColumn.js";
import { bindField, getDenseFlatColumn } from "./fields.js";
import { packRows } from "./fromRows.js";

test("only flat columns support direct reads of logical values", () => {
    const flat = packRows([{ label: "b" }, { label: "a" }]);
    /** @type {import("./block.js").Block} */
    const encoded = {
        length: 2,
        columns: { label: dictionaryColumn(Uint8Array.of(1, 0), ["a", "b"]) },
    };
    // @ts-expect-error A block column can be a descriptor without numeric cells.
    expect(encoded.columns.label[0]).toBeUndefined();
    expect(getDenseFlatColumn(encoded, "label")).toBeUndefined();

    const direct = getDenseFlatColumn(flat, "label");
    const read = bindField(encoded, ["label"]);
    expect([read(0), read(1)]).toEqual([direct[0], direct[1]]);
});

test.each([17, 512])(
    "validates each selection independently over %i shared rows",
    (length) => {
        const source = packRows(
            Array.from({ length }, (_, row) => ({ value: row ? 7 : 3 })),
            "input"
        );
        const last = length - 1;
        const increasing = { ...source, selection: Uint32Array.of(0, last) };
        expect(separateRepeatedRows(increasing)).toBe(increasing);

        // Rows 7 and 0 occupy different bits in the same byte.
        const unique = { ...source, selection: Uint32Array.of(last, 7, 0) };
        expect(separateRepeatedRows(unique)).toBe(unique);

        const rewritten = {
            ...unique,
            columns: {
                value: Float64Array.from({ length }, (_, row) => (row ? 8 : 4)),
            },
        };
        expect(separateRepeatedRows(rewritten)).toBe(rewritten);

        const repeated = {
            ...unique,
            selection: Uint32Array.of(last, 0, last),
        };
        expect(separateRepeatedRows(repeated)).toMatchObject({
            file: "input",
            columns: { value: [7, 3, 7] },
            selection: undefined,
        });
    }
);
