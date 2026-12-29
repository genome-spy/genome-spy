import { expect, test } from "vitest";
import { dictionaryColumn } from "./dictionaryColumn.js";
import { materializeRows } from "./block.js";
import {
    bindCellReader,
    combineColumns,
    gatherColumn,
    composeColumns,
    readCell,
} from "./nestedColumns.js";

test("short typed and dictionary inputs preserve absent cells through a merge", () => {
    const code = dictionaryColumn(
        Uint8Array.of(0, 0),
        ["first"],
        Uint8Array.of(1)
    );
    const numbers = Uint32Array.of(0, 1);
    const rows = Uint32Array.of(2, 0, 1);
    const slots = Uint32Array.of(0, 1, 0);
    const columns = {
        x: combineColumns([numbers, numbers], slots, rows),
        label: combineColumns([code, code], slots, rows),
    };
    // Fold reads every position, including absent cells.
    expect(bindCellReader(code)(2)).toBeUndefined();
    expect(bindCellReader(columns.label)(0)).toBeUndefined();
    expect(Array.from(materializeRows([{ length: 3, columns }]))).toStrictEqual(
        [{}, { x: 0, label: "first" }, { x: 1, label: null }]
    );
});

test("dictionary gathers distinguish missing rows, padding and explicit undefined", () => {
    const code = dictionaryColumn(Uint8Array.of(0), ["first"]);
    const order = [1, -1, 0];
    const columns = {
        sparse: gatherColumn(code, order),
        filled: gatherColumn(code, order, true),
    };
    expect(Array.from(materializeRows([{ length: 3, columns }]))).toStrictEqual(
        [
            { filled: undefined },
            { sparse: null, filled: null },
            { sparse: "first", filled: "first" },
        ]
    );
});

test("combining dictionaries preserves undefined beyond the first code range", () => {
    // Code 256 would wrap to zero in the first dictionary's byte codes.
    const small = dictionaryColumn(Uint8Array.of(0), [7]);
    const labels = Array.from({ length: 256 }, (_, i) => i);
    const wide = dictionaryColumn(Uint16Array.of(256), [...labels, undefined]);
    const k = combineColumns(
        [small, wide],
        Uint32Array.of(0, 1),
        Uint32Array.of(0, 0)
    );
    expect(
        Array.from(materializeRows([{ length: 2, columns: { k } }]))
    ).toStrictEqual([{ k: 7 }, { k: undefined }]);
});

test("composition reuses leaf identities through interleaving and padding", () => {
    const a = [1, 2];
    const b = [1, 2];
    const inner = composeColumns([a, b], [0, 1, 0], [1, 0, -1]);
    const result = composeColumns([inner, a], [0, 1, 0, 0], [1, 0, 0, 2]);

    expect(result.sources).toHaveLength(3);
    expect(result.sources[0]).toBe(b);
    expect(result.sources[1]).toBe(a);
    expect(Array.from(result.rows, (_, i) => readCell(result, i))).toEqual([
        1,
        1,
        2,
        null,
    ]);
});
