import { expect, test } from "vitest";
import { compileExpression } from "../../../paramRuntime/expressionCompiler.js";
import { snapshot } from "../collector.js";
import { packRows } from "../fromRows.js";
import { withOrdering } from "../ordering.js";
import { createFormula } from "./formula.js";
import { createStack } from "./stack.js";

test.each(["unknown", "contiguous", "group ends"])(
    "stacks repeated rows in sorted order across files (%s)",
    (grouping) => {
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
            type: "stack",
            groupby: ["group"],
            field: "value",
            sort: { field: "order" },
            offset: "diverging",
        });
        /** @type {import("../block.js").Facet} */
        const facet = { key: null, blocks: [first, second] };
        if (grouping !== "unknown")
            withOrdering(facet, {
                contiguous: {
                    keys: [["group"]],
                    ends:
                        grouping === "group ends"
                            ? Uint32Array.of(1, 5)
                            : undefined,
                },
            });
        const result = stack.run([facet], {}, {});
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
    }
);

test("regroups noncontiguous keys after Formula overwrites a certified field", () => {
    const input = [
        withOrdering(
            {
                key: null,
                blocks: [packRows([{ group: 0 }, { group: 1 }, { group: 2 }])],
            },
            { contiguous: { keys: [["group"]], ends: Uint32Array.of(1, 2, 3) } }
        ),
    ];
    const rewritten = createFormula(
        { expr: "datum.group % 2", as: "group" },
        compileExpression
    ).run(input, {}, {});
    const stack = createStack({ type: "stack", groupby: ["group"] });
    const output = snapshot(stack.run(rewritten, {}, {}), 1);
    expect(
        Array.from({ length: output.rowCount }, (_, i) => output.readRow(i))
    ).toEqual([
        { group: 0, y0: 0, y1: 1 },
        { group: 0, y0: 1, y1: 2 },
        { group: 1, y0: 0, y1: 1 },
    ]);
});
