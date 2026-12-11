import { expect, test } from "vitest";
import { separateRepeatedRows } from "./block.js";
import { packRows } from "./fromRows.js";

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
