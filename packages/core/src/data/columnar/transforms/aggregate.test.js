import { expect, test } from "vitest";
import { createAggregate } from "./aggregate.js";
import { createCategoricalCoverage } from "./categoricalCoverage.js";
import { createCross } from "./cross.js";
import { createFilter } from "./filter.js";
import { createFormula } from "./formula.js";
import { getDenseFlatColumn } from "../fields.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { countCompactKeys } from "../kernels/compactCounts.js";
import { materializeRows } from "../block.js";
import { runRows } from "../tests/fixtures.js";
import { withOrdering } from "../ordering.js";
import { compileExpression } from "../../../paramRuntime/expressionCompiler.js";

test("values keeps fields aligned across selections and blocks", () => {
    const first = packRows([
        { group: "a", x: 1, y: null },
        { group: "b", x: 2, y: 3 },
        { group: "a", x: 3, y: 4 },
    ]);
    const result = createAggregate({
        groupby: ["group"],
        fields: ["x", "y", "x"],
        ops: ["values", "values", "sum"],
    }).run(
        [
            {
                key: null,
                blocks: [
                    { ...first, selection: Uint32Array.of(2, 0, 2) },
                    packRows([{ group: "a", x: 5, y: 6 }]),
                ],
            },
        ],
        {},
        {}
    );
    expect(Array.from(materializeRows(result[0].blocks))).toEqual([
        {
            group: "a",
            values_x: [3, 1, 3, 5],
            values_y: [4, null, 4, 6],
            sum_x: 12,
        },
    ]);
});

test("Pearson matrices follow the order of the collected labels within each group", () => {
    const aggregate = createAggregate({
        groupby: ["group"],
        fields: ["id", "v", "v"],
        ops: ["values", "pearsonRMatrix", "pearsonR2Matrix"],
        as: ["ids", "r", "r2"],
    });

    // Raw moments lose A's variance through cancellation and overflow for B.
    const [first, second] = runRows(aggregate, [
        { group: 1, id: "A", v: [1e12 + 1, 1e12 + 2, 1e12 + 3] },
        { group: 2, id: "D", v: [2, 2] },
        { group: 1, id: "B", v: Float64Array.of(1e308, -1e308, 0) },
        { group: 1, id: "C", v: ["3", ".", "1"] },
    ]);
    expect(first.ids).toEqual(["A", "B", "C"]);
    expect(first.r).toEqual({
        value: Float64Array.of(1, -0.5, 1, -1, 1, 1),
        count: Uint32Array.of(3, 3, 3, 2, 2, 2),
    });
    expect(first.r2).toMatchObject({
        value: Float64Array.of(1, 0.25, 1, 1, 1, 1),
    });
    expect(second.r).toEqual({
        value: Float64Array.of(NaN),
        count: Uint32Array.of(2),
    });
});

test("Pearson counts include shared observations even when correlation is undefined", () => {
    const aggregate = createAggregate({
        fields: ["v"],
        ops: ["pearsonRMatrix"],
        as: ["r"],
    });

    // A varies only outside its overlap with B. C shares one value with A and none with B.
    const [row] = runRows(aggregate, [
        { v: [1, 1, 2, null] },
        { v: [2, 3, Infinity, NaN] },
        { v: [null, null, 0, 1] },
    ]);
    expect(row.r).toEqual({
        value: Float64Array.of(1, NaN, 1, NaN, NaN, 1),
        count: Uint32Array.of(3, 2, 2, 1, 0, 2),
    });
});

test("Pearson matrices include all pairs in groups larger than 1,024 rows", () => {
    const aggregate = createAggregate({
        fields: ["v"],
        ops: ["pearsonRMatrix"],
        as: ["r"],
    });
    const rows = Array.from({ length: 1025 }, () => ({ v: [1, 2] }));
    const [row] = runRows(aggregate, rows);

    expect(row.r).toHaveProperty("value.length", 525_825);
    expect(row.r).toHaveProperty("count.length", 525_825);
});

test("Pearson matrices reject invalid vectors", () => {
    const aggregate = createAggregate({
        fields: ["v"],
        ops: ["pearsonRMatrix"],
    });
    expect(() => runRows(aggregate, [{ v: "123" }])).toThrow("array");
    expect(() => runRows(aggregate, [{ v: [0] }, { v: [1, 2] }])).toThrow(
        "equal lengths"
    );
});

test("reduces dictionary and ordinary keys together in first-use order", () => {
    const first = {
        length: 5,
        selection: Uint32Array.of(2, 1, 0, 2, 3),
        columns: {
            x: [1, 2, 3, 4, 5],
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
            x: [6, 7, 8, 9],
            sample: dictionaryColumn(Uint8Array.of(1, 0, 2, 1), [
                "a",
                "c",
                null,
            ]),
        },
    };
    const aggregate = createAggregate({
        groupby: ["sample"],
        fields: ["x", "x", "x"],
        ops: ["count", "mean", "values"],
        as: ["count", "mean", "values"],
    });
    const plain = packRows([
        { sample: "plain", x: 10 },
        { sample: "a", x: 12 },
    ]);
    /** @type {import("../block.js").Table} */
    const table = [{ key: null, blocks: [first, plain, second] }];
    const [result] = aggregate.run(table, {}, {});
    const rows = Array.from(materializeRows(result.blocks));
    expect(rows).toEqual([
        { sample: "b", count: 3, mean: 7 / 3, values: [3, 1, 3] },
        { sample: "a", count: 3, mean: 7, values: [2, 12, 7] },
        { sample: null, count: 2, mean: 6, values: [4, 8] },
        { sample: "plain", count: 1, mean: 10, values: [10] },
        { sample: "c", count: 2, mean: 7.5, values: [6, 9] },
    ]);

    // The count-only loop must merge the same groups in the same order.
    const [counts] = createAggregate({ groupby: ["sample"] }).run(
        table,
        {},
        {}
    );
    expect(Array.from(materializeRows(counts.blocks))).toEqual(
        rows.map(({ sample, count }) => ({ sample, count }))
    );
});

test("a missing minimum is a present cell in a dense aggregate column", () => {
    const [result] = createAggregate({ fields: ["x"], ops: ["min"] }).run(
        [{ key: null, blocks: [packRows([{ x: null }])] }],
        {},
        {}
    );
    expect(getDenseFlatColumn(result.blocks[0], "min_x")).toStrictEqual([
        undefined,
    ]);
});

test("counts numeric byte keys in first-use order, including repeated rows", () => {
    const block = {
        length: 4,
        selection: Uint32Array.of(3, 0, 3, 2, 1),
        columns: { section: Uint8Array.of(0, 255, 42, 255) },
    };
    const aggregate = createAggregate({
        groupby: ["section"],
        fields: ["section"],
        ops: ["count"],
        as: ["selected"],
    });

    const [result] = aggregate.run([{ key: null, blocks: [block] }], {}, {});
    expect(getDenseFlatColumn(result.blocks[0], "section")).toBeDefined();
    expect(Array.from(materializeRows(result.blocks))).toEqual([
        { section: 255, selected: 3 },
        { section: 0, selected: 1 },
        { section: 42, selected: 1 },
    ]);
});

test("counts dictionary aliases and null labels in selected first-use order", () => {
    const labels = ["a", "b", "b", null, "unused"];
    const first = {
        length: 4,
        selection: Uint32Array.of(3, 0, 1, 2, 3),
        columns: {
            sample: dictionaryColumn(Int16Array.of(0, 3, 1, 2), labels),
        },
    };
    const second = {
        length: 2,
        columns: { sample: dictionaryColumn(Uint8Array.of(0, 1), labels) },
    };
    const [result] = createAggregate({ groupby: ["sample"] }).run(
        [{ key: null, blocks: [first, second] }],
        {},
        {}
    );
    expect(Array.from(materializeRows(result.blocks))).toEqual([
        { sample: "b", count: 4 },
        { sample: "a", count: 2 },
        { sample: null, count: 1 },
    ]);
});

test.each([
    ["unique labels", Uint8Array.of(0, 1, 0, 1, 1), ["a", "b"]],
    ["aliased labels", Uint8Array.of(0, 1, 0, 2, 1), ["a", "b", "b"]],
])(
    "counts dictionary pairs with %s in nested selection order",
    (_, codes, labels) => {
        const block = {
            length: 5,
            selection: Uint32Array.of(3, 0, 4, 2, 1, 3),
            columns: {
                sample: dictionaryColumn(codes, labels),
                impact: dictionaryColumn(Uint8Array.of(0, 1, 0, 1, 0), [
                    "low",
                    "high",
                ]),
            },
        };
        const aggregate = createAggregate({ groupby: ["sample", "impact"] });
        const [result] = aggregate.run(
            [{ key: null, blocks: [block] }],
            {},
            {}
        );
        expect(Array.from(materializeRows(result.blocks))).toEqual([
            { sample: "b", impact: "high", count: 3 },
            { sample: "b", impact: "low", count: 1 },
            { sample: "a", impact: "low", count: 2 },
        ]);
    }
);

test("counts pairs across selected batches and respects replacement dictionaries", () => {
    const samples = ["a", "b"];
    const impacts = ["low", "high"];
    const codes = Uint8Array.of(0, 1);
    // Only the first block shares the two keys' codes. The four possible
    // pairs fit the histogram budget only when both blocks contribute.
    const first = {
        length: 2,
        selection: Uint32Array.of(1, 0, 1),
        columns: {
            sample: dictionaryColumn(codes, samples),
            impact: dictionaryColumn(codes, impacts),
        },
    };
    /** @param {string[]} labels */
    const second = (labels) => ({
        length: 2,
        columns: {
            sample: dictionaryColumn(Uint16Array.of(0, 1), samples),
            impact: dictionaryColumn(Uint8Array.of(1, 0), labels),
        },
    });
    const blocks = [first, second(impacts)];
    expect(countCompactKeys(blocks, [["sample"], ["impact"]])).toEqual([
        ["b", "b", "a", "a"],
        ["high", "low", "low", "high"],
        [2, 1, 1, 1],
    ]);

    // Reversing the second dictionary changes which pairs coincide.
    const aggregate = createAggregate({ groupby: ["sample", "impact"] });
    const [result] = aggregate.run(
        [{ key: null, blocks: [first, second(["high", "low"])] }],
        {},
        {}
    );
    expect(Array.from(materializeRows(result.blocks))).toEqual([
        { sample: "b", impact: "high", count: 3 },
        { sample: "a", impact: "low", count: 2 },
    ]);
});

test("counts shared numeric codes without allocating a table of code pairs", () => {
    const codes = Uint8Array.of(0, 1, 2, 0);
    const block = {
        length: codes.length,
        selection: Uint32Array.of(2, 1, 0, 2),
        columns: {
            lo: dictionaryColumn(codes, [-0, 0.1, null]),
            hi: dictionaryColumn(codes, [0.1, 0.2, null]),
        },
    };
    // Three levels fit a one-dimensional tally on four rows, but nine pairs do not.
    expect(countCompactKeys([block], [["lo"], ["hi"]])).toEqual([
        [null, 0.1, 0],
        [null, 0.2, 0.1],
        [2, 1, 1],
    ]);
});

test("counts aliased outer keys with shared codes in nested first-use order", () => {
    const codes = Uint8Array.of(0, 2, 1, 0);
    const block = {
        length: codes.length,
        columns: {
            lo: dictionaryColumn(codes, [0, 0, 1]),
            hi: dictionaryColumn(codes, [2, 3, 4]),
        },
    };
    const [result] = createAggregate({ groupby: ["lo", "hi"] }).run(
        [{ key: null, blocks: [block] }],
        {},
        {}
    );
    expect(Array.from(materializeRows(result.blocks))).toEqual([
        { lo: 0, hi: 2, count: 2 },
        { lo: 0, hi: 3, count: 1 },
        { lo: 1, hi: 4, count: 1 },
    ]);
});

test("groups across files, interns keys, and preserves nested first-seen order within a facet", () => {
    const date = new Date("2000-01-01");
    const otherDate = new Date(+date);
    // Code 256 in the first batch and the plain "A" in the second must merge.
    const first = {
        length: 3,
        file: "file1",
        columns: {
            group: dictionaryColumn(
                Uint16Array.of(256, 0, 256),
                new Array(256).fill("B").concat("A")
            ),
            key: [date, otherDate, +date],
            amount: [2, 10, null],
        },
    };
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
            key: +date,
            sum_amount: 0,
            valid_amount: 0,
            count_ignored: 1,
        },
        {
            group: "B",
            key: otherDate,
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
    expect(output.readRow(2).key).toBe(otherDate);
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

test("sums ordered compound runs across measure updates and rechecks changed keys", () => {
    const cross = createCross();
    const primary = packRows([
        { rho: -0, psi: 1 },
        { rho: 0, psi: 2 },
        { rho: 1, psi: 1 },
    ]);
    const aggregate = createAggregate({
        groupby: ["rho", "psi"],
        fields: ["weight", "score"],
        ops: ["sum", "sum"],
        as: ["totalWeight", "totalScore"],
    });

    /** @param {number[]} scores */
    function product(scores, keys = primary) {
        const segments = packRows(
            scores.map((score) => ({ weight: 1, score }))
        );
        return cross.run(
            [{ key: null, blocks: [keys] }],
            {},
            {
                cross: [{ key: null, blocks: [segments] }],
            }
        );
    }

    const first = product([1e16, 1, -1e16]);
    const updated = product([2, 1, 3]);
    const before = aggregate.run(first, {}, {});
    const after = aggregate.run(updated, {}, {});
    /** @param {import("../block.js").Table} output */
    const read = (output) => Array.from(materializeRows(output[0].blocks));
    expect(read(before)).toEqual([
        { rho: 0, psi: 1, totalWeight: 3, totalScore: 0 },
        { rho: 0, psi: 2, totalWeight: 3, totalScore: 0 },
        { rho: 1, psi: 1, totalWeight: 3, totalScore: 0 },
    ]);
    expect(read(after).map(({ totalScore }) => totalScore)).toEqual([6, 6, 6]);

    const [
        {
            blocks: [replacement],
        },
    ] = product(
        [2, 1, 3],
        packRows([
            { rho: 0, psi: 2 },
            { rho: 0, psi: 2 },
            { rho: 1, psi: 1 },
        ])
    );
    // Keep the outer key column while changing the inner key to repeat a tuple.
    const [facet] = updated;
    const [block] = facet.blocks;
    const newBlock = {
        ...block,
        columns: { ...block.columns, psi: replacement.columns.psi },
    };
    const regrouped = aggregate.run([{ ...facet, blocks: [newBlock] }], {}, {});
    expect(read(regrouped)).toEqual([
        { rho: 0, psi: 2, totalWeight: 6, totalScore: 12 },
        { rho: 1, psi: 1, totalWeight: 3, totalScore: 6 },
    ]);
});

test("counts and sums uneven coverage groups in each facet", () => {
    const intervals = packRows([
        { chrom: "chr2", start: 0, end: 5, category: "A" },
        { chrom: "chr2", start: 2, end: 5, category: "B" },
        { chrom: "chr2", start: 2, end: 5, category: "C" },
        { chrom: "chr1", start: 0, end: 3, category: "A" },
    ]);
    const coverage = createCategoricalCoverage({
        chrom: "chrom",
        start: "start",
        end: "end",
        category: "category",
    }).run(
        [
            { key: ["coverage"], blocks: [intervals] },
            { key: ["empty"], blocks: [] },
        ],
        {},
        {}
    );
    const groupby = ["chrom", "start"];
    const count = createAggregate({ groupby });
    const counted = count.run(coverage, {}, {});
    const withoutOrdering = coverage.map((facet) => ({ ...facet }));
    expect(counted).toEqual(count.run(withoutOrdering, {}, {}));
    expect(Array.from(materializeRows(counted[0].blocks))).toEqual([
        { chrom: "chr2", start: 0, count: 1 },
        { chrom: "chr2", start: 2, count: 3 },
        { chrom: "chr1", start: 0, count: 1 },
    ]);
    expect(counted[1]).toMatchObject({
        key: ["empty"],
        blocks: [{ length: 0 }],
    });

    const measures = createFormula(
        { expr: "datum.count * 2", as: "weight" },
        compileExpression
    ).run(coverage, {}, {});
    const sums = createAggregate({ groupby, fields: ["weight"], ops: ["sum"] });
    const [summed] = sums.run(measures, {}, {});
    expect(Array.from(materializeRows(summed.blocks))).toEqual([
        { chrom: "chr2", start: 0, sum_weight: 2 },
        { chrom: "chr2", start: 2, sum_weight: 6 },
        { chrom: "chr1", start: 0, sum_weight: 2 },
    ]);

    const filtered = createFilter(
        { expr: "datum.category !== 'B'" },
        compileExpression
    ).run(measures, {}, {});
    const [filteredSum] = sums.run(filtered, {}, {});
    expect(
        Array.from(
            materializeRows(filteredSum.blocks),
            ({ sum_weight }) => sum_weight
        )
    ).toEqual([2, 4, 2]);
});

test("preserves nested group order when only the full tuples are contiguous", () => {
    const block = packRows([
        { group: "A", category: "x" },
        { group: "B", category: "y" },
        { group: "B", category: "y" },
        { group: "A", category: "z" },
    ]);
    const keys = [["group"], ["category"]];
    const facet = withOrdering(
        { key: null, blocks: [block] },
        { contiguous: { keys, ends: Uint32Array.of(1, 3, 4) } }
    );
    const [result] = createAggregate({ groupby: ["group", "category"] }).run(
        [facet],
        {},
        {}
    );
    expect(Array.from(materializeRows(result.blocks))).toEqual([
        { group: "A", category: "x", count: 1 },
        { group: "A", category: "z", count: 1 },
        { group: "B", category: "y", count: 2 },
    ]);
});

test("reports missing keys within a run even when its representative is present", () => {
    const group = [1];
    group.length = 2;
    const facet = withOrdering(
        { key: null, blocks: [{ length: 2, columns: { group } }] },
        { contiguous: { keys: [["group"]], ends: Uint32Array.of(2) } }
    );
    const count = createAggregate({ groupby: ["group"] });
    expect(() => count.run([facet], {}, {})).toThrow('Invalid field "group"');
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
            group: dictionaryColumn(Uint8Array.of(0, 1, 1, 2, 2), [
                "A",
                "B",
                "C",
            ]),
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
