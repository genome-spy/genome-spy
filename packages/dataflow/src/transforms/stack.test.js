import { expect, test } from "vitest";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import { createStack } from "./stack.js";

test("stacks repeated logical rows independently in sorted order across files", () => {
    const first = {
        ...packRows(
            [
                { group: "A", order: 2, value: 3 },
                { group: "A", order: 3, value: -2 },
                { group: "B", order: 1, value: 4 },
            ],
            "first"
        ),
        selection: Uint32Array.of(2, 0, 0, 1),
    };
    const second = packRows([{ group: "A", order: 1, value: 1 }], "second");
    const stack = createStack({
        groupby: ["group"],
        field: "value",
        sort: { field: "order" },
        offset: "diverging",
    });
    const result = stack.run([{ key: null, blocks: [first, second] }], {}, {});
    const output = snapshot(result, 1);
    expect(result[0].blocks.map((block) => block.file)).toEqual([
        "first",
        "second",
        "first",
    ]);
    expect(
        Array.from({ length: output.rowCount }, (_, index) => {
            const { group, y0, y1 } = output.readRow(index);
            return [group, y0, y1];
        })
    ).toEqual([
        ["B", 0, 4],
        ["A", 0, 1],
        ["A", 1, 4],
        ["A", 4, 7],
        ["A", -2, 0],
    ]);
});
