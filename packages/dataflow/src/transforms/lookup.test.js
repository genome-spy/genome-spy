import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import { createLookup } from "./lookup.js";

test("scopes self lookup by file and supports forward references", () => {
    const records = (/** @type {number} */ length) => [
        { id: "a", target: "b", length: 1 },
        { id: "b", target: "missing", length },
    ];
    const table = [
        {
            key: null,
            blocks: [packRows(records(3), "A"), packRows(records(7), "B")],
        },
    ];
    const lookup = createLookup(
        { key: "id", fields: "target", values: ["length"], as: ["match"] },
        { self: true }
    );
    const output = snapshot(lookup.run(table, {}, {}), 1);
    expect(
        Array.from(
            { length: output.rowCount },
            (_, i) => output.readRow(i).match
        )
    ).toEqual([3, null, 7, null]);
});
