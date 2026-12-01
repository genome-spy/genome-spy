import { expect, test } from "vitest";
import { createAggregate } from "./aggregate.js";
import { createCross } from "./cross.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { materializeRows } from "../block.js";

test("counts dictionary and ordinary keys together in first-use order", () => {
    const first = {
        length: 5,
        selection: Uint32Array.of(2, 1, 0, 2, 3),
        columns: {
            sample: dictionaryColumn(
                Uint8Array.of(1, 0, 2, 0, 3),
                ["a", "b", "b", "unused"],
                Uint8Array.of(0b10111)
            ),
        },
    };
    const second = {
        length: 4,
        columns: {
            sample: dictionaryColumn(Uint8Array.of(1, 0, 2, 1), [
                "a",
                "c",
                null,
            ]),
        },
    };
    const aggregate = createAggregate({ groupby: ["sample"] });
    const result = aggregate.run(
        [
            {
                key: null,
                blocks: [
                    first,
                    packRows([{ sample: "plain" }, { sample: "a" }]),
                    second,
                ],
            },
        ],
        {},
        {}
    );
    expect(Array.from(materializeRows(result[0].blocks))).toEqual([
        { sample: "b", count: 3 },
        { sample: "a", count: 3 },
        { sample: null, count: 2 },
        { sample: "plain", count: 1 },
        { sample: "c", count: 2 },
    ]);
});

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

test("sums compact signed and unsigned columns as JavaScript numbers", () => {
    const block = {
        length: 2,
        columns: {
            signed: Int32Array.of(-2147483648, -5),
            unsigned: Uint32Array.of(4294967295, 10),
        },
    };
    const aggregate = createAggregate({
        fields: ["signed", "unsigned"],
        ops: ["sum", "sum"],
    });

    const output = snapshot(
        aggregate.run([{ key: null, blocks: [block] }], {}, {}),
        1
    );
    expect(output.readRow(0)).toEqual({
        sum_signed: -2147483653,
        sum_unsigned: 4294967305,
    });
});

test("continues typed sums in visit order through a coercible suffix", () => {
    const first = {
        length: 5,
        columns: {
            group: ["A", "B", "B", "C", "C"],
            amount: Float64Array.of(1e16, Infinity, -Infinity, -0, NaN),
        },
        file: "numeric prefix",
    };
    /** @type {string[]} */
    const coercions = [];
    const mixed = packRows(
        [
            { group: "B", value: 3 },
            { group: "A", value: -1e16 },
        ].map(({ group, value }) => ({
            group,
            amount: {
                valueOf() {
                    coercions.push(group);
                    return value;
                },
            },
        }))
    );
    const last = {
        length: 2,
        columns: { group: ["A", "B"], amount: Float64Array.of(1, 5) },
        selection: Uint32Array.of(0, 1, 0),
    };
    const aggregate = createAggregate({
        groupby: ["group"],
        fields: ["amount", "amount"],
        ops: ["sum", "sum"],
        as: ["first", "second"],
    });

    const blocks = [first, mixed, last];
    const output = snapshot(aggregate.run([{ key: null, blocks }], {}, {}), 1);
    expect(output.readRow(0)).toEqual({ group: "A", first: 2, second: 2 });
    expect(output.readRow(1)).toEqual({ group: "B", first: NaN, second: NaN });
    expect(output.readRow(2)).toEqual({ group: "C", first: 0, second: 0 });
    expect(coercions).toEqual(["A", "A", "B", "B"]);

    coercions.length = 0;
    expect(() =>
        aggregate.run(
            [{ key: null, blocks: [...blocks, packRows([{ group: "B" }])] }],
            {},
            {}
        )
    ).toThrow('Invalid field "amount". Available fields or properties: group');
    expect(coercions).toEqual([]);
});

/** @param {import("../../../spec/transform.js").AggregateParams} params @param {Record<string, unknown>[]} rows */
function transform(params, rows) {
    const table = createAggregate(params).run(
        [{ key: null, blocks: [packRows(rows)] }],
        {},
        {}
    );
    const output = snapshot(table, 1);
    return Array.from({ length: output.rowCount }, (_, index) =>
        output.readRow(index)
    );
}
test("Compute count, sum, min, max, and mean for groups. Use default output field names.", () => {
    const input = [
        { name: "alpha", data: 123 },
        { name: "beta", data: 456 },
        { name: "beta", data: 789 },
    ];

    expect(
        transform(
            {
                type: "aggregate",
                groupby: ["name"],
                fields: ["data", "data", "data", "data", "data"],
                ops: ["count", "sum", "min", "max", "mean"],
            },
            input
        )
    ).toEqual([
        {
            name: "alpha",
            count_data: 1,
            sum_data: 123,
            min_data: 123,
            max_data: 123,
            mean_data: 123,
        },
        {
            name: "beta",
            count_data: 2,
            sum_data: 1245,
            min_data: 456,
            max_data: 789,
            mean_data: 622.5,
        },
    ]);
});

test("Allow custom output field names", () => {
    const input = [
        { name: "alpha", data: 123 },
        { name: "beta", data: 456 },
        { name: "beta", data: 789 },
    ];

    expect(
        transform(
            {
                type: "aggregate",
                fields: ["data", "data", "data", "data", "data"],
                ops: ["count", "sum", "min", "max", "mean"],
                as: ["count", "total", "min", "max", "average"],
            },
            input
        )
    ).toEqual([
        {
            count: 3,
            total: 1368,
            min: 123,
            max: 789,
            average: 456,
        },
    ]);
});

test("Compute quartiles with Vega-compatible q1 and q3 ops", () => {
    const input = [
        { name: "alpha", data: 1 },
        { name: "alpha", data: 2 },
        { name: "alpha", data: 3 },
        { name: "alpha", data: 4 },
        { name: "alpha", data: 5 },
        { name: "beta", data: 10 },
        { name: "beta", data: 20 },
        { name: "beta", data: 30 },
        { name: "beta", data: 40 },
        { name: "beta", data: 50 },
    ];

    expect(
        transform(
            {
                type: "aggregate",
                groupby: ["name"],
                fields: ["data", "data", "data"],
                ops: ["q1", "median", "q3"],
                as: ["q1", "median", "q3"],
            },
            input
        )
    ).toEqual([
        { name: "alpha", q1: 2, median: 3, q3: 4 },
        { name: "beta", q1: 20, median: 30, q3: 40 },
    ]);
});

test("Throw if the length of fields and ops does not match", () => {
    const input = [{ name: "beta", data: 789 }];

    expect(() =>
        transform(
            {
                type: "aggregate",
                fields: ["data", "data", "data", "data"],
                ops: ["count", "sum", "min", "max", "mean"],
            },
            input
        )
    ).toThrow();
});

test("Throw if the length of fields and as does not match", () => {
    const input = [{ name: "beta", data: 789 }];

    expect(() =>
        transform(
            {
                type: "aggregate",
                fields: ["data"],
                ops: ["count"],
                as: ["count", "total"],
            },
            input
        )
    ).toThrow();
});
