import { expect, test } from "vitest";
import { createAggregate } from "./aggregate.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";

test("groups across files, interns keys, and preserves nested first-seen order within a facet", () => {
    const date = new Date("2000-01-01");
    const first = packRows(
        [
            { group: "A", key: date, amount: 2 },
            { group: "B", key: 1, amount: 10 },
            { group: "A", key: 2, amount: null },
        ],
        "file1"
    );
    const second = packRows(
        [{ group: "A", key: new Date(+date), amount: 6 }],
        "file2"
    );
    const aggregate = createAggregate({
        groupby: ["group", "key"],
        fields: ["amount", "amount", "ignored"],
        ops: ["sum", "valid", "count"],
    });
    const output = snapshot(
        aggregate.run(
            [
                {
                    key: ["A"],
                    blocks: [first, second],
                    metadata: { sampleCount: 3 },
                },
                { key: ["B"], blocks: [second] },
            ],
            {},
            {}
        ),
        1
    );
    expect(output.facets[0].blocks[0].file).toBeUndefined();
    expect(output.facets[0].metadata.sampleCount).toBe(3);
    expect(
        Array.from({ length: output.rowCount }, (_, i) => output.readRow(i))
    ).toEqual([
        {
            group: "A",
            key: date,
            sum_amount: 8,
            valid_amount: 2,
            count_ignored: 2,
        },
        {
            group: "A",
            key: 2,
            sum_amount: 0,
            valid_amount: 0,
            count_ignored: 1,
        },
        {
            group: "B",
            key: 1,
            sum_amount: 10,
            valid_amount: 1,
            count_ignored: 1,
        },
        {
            group: "A",
            key: date,
            sum_amount: 6,
            valid_amount: 1,
            count_ignored: 1,
        },
    ]);
    expect(output.readRow(0).key).toBe(date);
});

test("distinguishes empty groups from a successful zero count", () => {
    /** @type {import("../block.js").Table} */
    const empty = [{ key: null, blocks: [] }];
    const grouped = snapshot(
        createAggregate({ groupby: ["group"] }).run(empty, {}, {}),
        1
    );
    expect(grouped.rowCount).toBe(0);
    const ungrouped = snapshot(createAggregate({}).run(empty, {}, {}), 1);
    expect(ungrouped.readRow(0)).toEqual({ count: 0 });
});
