import { expect, test } from "vitest";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";
import { createMergeFacets } from "./mergeFacets.js";

test("merges selected rows across files without losing column or facet ownership", () => {
    const first = {
        ...packRows([{ start: 4 }, { start: 9 }, { start: 0 }], "first"),
        selection: Uint32Array.of(2, 0),
    };
    const second = packRows([{ start: 7 }], "second");
    const third = packRows([{ start: 1 }, { start: 5 }], "third");
    const result = createMergeFacets({ field: "start" }).run(
        [
            { key: ["A"], blocks: [first, packRows([]), second] },
            { key: ["B"], blocks: [third] },
        ],
        { groups: [{ key: ["group"], members: [["A"], ["B"], ["absent"]] }] },
        {}
    );
    const output = snapshot(result, 1);
    expect(
        Array.from(
            { length: output.rowCount },
            (_, i) => output.readRow(i).start
        )
    ).toEqual([0, 1, 4, 5, 7]);
    expect(result[0].blocks.map(({ file }) => file)).toEqual([
        "first",
        "third",
        "first",
        "third",
        "second",
    ]);
    expect(result[0].metadata.sampleCount).toBe(3);
    expect(result[0].blocks[0].columns).toBe(first.columns);
});
