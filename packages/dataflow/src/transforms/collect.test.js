import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import { createCollect } from "./collect.js";

test("groups in tuple encounter order and sorts across files without copying the source columns", () => {
    const a = packRows(
        [
            { group: "one", rank: 3 },
            { group: "two", rank: 2 },
        ],
        "A"
    );
    const b = packRows(
        [
            { group: "one", rank: 1 },
            { group: "one", rank: 2 },
        ],
        "B"
    );
    const collect = createCollect({
        groupby: ["group"],
        sort: { field: "rank" },
    });
    const result = collect.run([{ key: null, blocks: [a, b] }], {}, {});
    expect(result.map(({ key }) => key)).toEqual([["one"], ["two"]]);
    const output = snapshot(result, 1);
    expect(
        Array.from(
            { length: output.rowCount },
            (_, i) => output.readRow(i).rank
        )
    ).toEqual([1, 2, 3, 2]);
    expect(result[0].blocks.map(({ file }) => file)).toEqual(["B", "A"]);
    expect(result[0].blocks[0].columns).toBe(b.columns);
});
