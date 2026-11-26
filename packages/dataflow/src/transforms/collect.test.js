import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import { createCollect } from "./collect.js";

test("groups in tuple encounter order and sorts across files without copying the source columns", () => {
    const a = packRows(
        [
            { group: "one", part: "x", rank: 3 },
            { group: "two", part: "z", rank: 2 },
        ],
        "A"
    );
    const b = packRows(
        [
            { group: "one", part: "x", rank: 1 },
            { group: "one", part: "x", rank: 2 },
            { group: "one", part: "y", rank: 4 },
        ],
        "B"
    );
    const collect = createCollect({
        groupby: ["group", "part"],
        sort: { field: "rank" },
    });
    const result = collect.run([{ key: null, blocks: [a, b] }], {}, {});
    expect(result.map(({ key }) => key)).toEqual([
        ["one", "x"],
        ["two", "z"],
        ["one", "y"],
    ]);
    const output = snapshot(result, 1);
    expect(
        Array.from(
            { length: output.rowCount },
            (_, i) => output.readRow(i).rank
        )
    ).toEqual([1, 2, 3, 2, 4]);
    expect(result[0].blocks.map(({ file }) => file)).toEqual(["B", "A"]);
    expect(result[0].blocks[0].columns).toBe(b.columns);
});
