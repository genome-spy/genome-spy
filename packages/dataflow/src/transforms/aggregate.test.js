import { expect, test } from "vitest";
import { createAggregate } from "./aggregate.js";
import { createCross } from "./cross.js";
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

test("groups repeated Cross keys across runs and respects a later selection", () => {
    const primary = packRows([{ group: "A" }, { group: "B" }, { group: "A" }]);
    const foreign = packRows([{ amount: 1 }, { amount: 7 }, { amount: 10 }]);
    const product = createCross().run(
        [{ key: null, blocks: [primary] }],
        {},
        {
            cross: [{ key: null, blocks: [foreign] }],
        }
    );
    const aggregate = createAggregate({
        groupby: ["group"],
        fields: ["amount", "amount"],
        ops: ["sum", "count"],
        as: ["total", "count"],
    });
    const full = snapshot(aggregate.run(product, {}, {}), 1);
    expect(full.readRow(0)).toEqual({ group: "A", total: 36, count: 6 });
    expect(full.readRow(1)).toEqual({ group: "B", total: 18, count: 3 });

    const [facet] = product;
    const block = { ...facet.blocks[0], selection: Uint32Array.of(7, 3, 7, 2) };
    const selected = snapshot(
        aggregate.run([{ ...facet, blocks: [block] }], {}, {}),
        2
    );
    expect(selected.readRow(0)).toEqual({ group: "A", total: 24, count: 3 });
    expect(selected.readRow(1)).toEqual({ group: "B", total: 1, count: 1 });
});
