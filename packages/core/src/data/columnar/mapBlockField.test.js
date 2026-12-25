import { expect, test } from "vitest";
import { physicalIndex, rowCount } from "./block.js";
import { packRows } from "./fromRows.js";
import { mapBlockField } from "./mapBlockField.js";
import { isMarkedDense } from "./nestedColumns.js";
import {
    getContiguousGroups,
    hasNumericOrder,
    withOrdering,
} from "./ordering.js";
import { readRows } from "./tests/fixtures.js";
import { createMeasureText } from "./transforms/measureText.js";
import { createTruncateText } from "./transforms/truncateText.js";

/** @param {string} text */
const measure = (text) => text.length;
const widths = createMeasureText(
    { type: "measureText", field: "label", as: "width", fontSize: 1 },
    measure
);

test("text columns reuse selected rows and invalidate only overwritten keys", () => {
    const file = {};
    const source = packRows(
        [{ id: 0 }, { id: 2, label: "abCD" }, { id: 1, label: "abEF" }],
        file
    );
    const selection = Uint32Array.of(2, 2, 1);
    const numericOrder = { path: ["id"], descending: false };
    const contiguous = { keys: [["label"]], ends: Uint32Array.of(2, 3) };
    const facet = withOrdering(
        { key: ["facet"], blocks: [{ ...source, selection }] },
        { numericOrder, contiguous }
    );
    const measured = widths.run([facet], {}, {});
    expect(getContiguousGroups(measured[0], contiguous.keys)).toBe(contiguous);

    // Replacing label merges the two groups. Their old ends no longer apply.
    const truncate = createTruncateText(
        {
            type: "truncateText",
            field: "label",
            limit: 3,
            fontSize: 1,
            ellipsis: "…",
        },
        measure
    );
    const result = truncate.run(measured, {}, {});
    const block = result[0].blocks[0];
    expect(result[0].key).toEqual(["facet"]);
    expect(block.file).toBe(file);
    expect(block.selection).toBe(selection);
    expect(block.columns.id).toBe(source.columns.id);
    expect(readRows(result)).toEqual([
        { id: 1, label: "ab…", width: 4 },
        { id: 1, label: "ab…", width: 4 },
        { id: 2, label: "ab…", width: 4 },
    ]);
    expect(isMarkedDense(block.columns.label, selection)).toBe(true);
    expect(isMarkedDense(block.columns.label)).toBe(false);
    expect(getContiguousGroups(result[0], contiguous.keys)).toBeUndefined();
    expect(hasNumericOrder(result[0], numericOrder)).toBe(true);
});

test("binds the field after compacting a sparse selection", () => {
    const source = packRows(
        Array.from({ length: 64 }, (_, i) => ({ label: "M".repeat(i) }))
    );
    const block = { ...source, selection: Uint32Array.of(57) };
    const result = widths.run([{ key: null, blocks: [block] }], {}, {});
    expect(result[0].blocks[0].columns.width.length).toBe(1);
    expect(readRows(result)[0].width).toBe(57);
});

test("separates repeated rows for occurrence-specific results", () => {
    const source = packRows([{ label: "A" }, { label: "B" }]);
    const blocks = [
        { ...source, selection: Uint32Array.of(1, 0, 1) },
        { ...packRows([{}, { label: "C" }]), selection: Uint32Array.of(1) },
    ];
    const result = mapBlockField(
        [{ key: null, blocks }],
        ["label"],
        "name",
        (block, read) => {
            const names = new Array(block.length);
            for (let i = 0, count = rowCount(block); i < count; i++) {
                const row = physicalIndex(block, i);
                names[row] = read(row) + i;
            }
            return names;
        },
        { perOccurrence: true }
    );
    expect(readRows(result).map((row) => row.name)).toEqual([
        "B0",
        "A1",
        "B2",
        "C0",
    ]);
});
