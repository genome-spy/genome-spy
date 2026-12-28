import { expect, test } from "vitest";
import { compileExpression } from "../../../paramRuntime/expressionCompiler.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { packRows } from "../fromRows.js";
import { materializeRows } from "../block.js";
import { dictionaryColumn, isDictionaryColumn } from "../dictionaryColumn.js";
import { getContiguousGroups, withOrdering } from "../ordering.js";
import { createCategoricalCoverage } from "./categoricalCoverage.js";
import { createCollect } from "./collect.js";
import { createFilter } from "./filter.js";
import { createFormula } from "./formula.js";
import { createLookup } from "./lookup.js";
import { createStack } from "./stack.js";

test.each([16, 64])(
    "bounds stack storage after sorting two interleaved files of %i rows",
    (length) => {
        const blocks = [0, 1].map((file) =>
            packRows(
                Array.from({ length }, (_, group) => ({
                    x: 2 * group + file,
                    group,
                })),
                file
            )
        );
        const collect = createCollect({ sort: { field: "x" } });
        const sorted = collect.run([{ key: null, blocks }], {}, {});
        const stack = createStack({ type: "stack", groupby: ["group"] });
        const [result] = stack.run(sorted, {}, {});

        // Every change of file starts a run, each with a single selected row.
        const rows = Array.from(materializeRows(result.blocks));
        expect(rows).toEqual(
            Array.from({ length: 2 * length }, (_, x) => ({
                x,
                group: Math.floor(x / 2),
                y0: x % 2,
                y1: (x % 2) + 1,
            }))
        );
        expect(result.blocks.map((block) => block.file)).toEqual(
            rows.map((_, x) => x % 2)
        );
        const slots = result.blocks.reduce(
            (total, { columns }) =>
                total + columns.y0.length + columns.y1.length,
            0
        );
        expect(slots).toBeLessThanOrEqual(rows.length * 2);
    }
);

test("gathers interleaved dictionary batches with their computed stack coordinates", () => {
    const file = {};
    const dictionary = ["even", "odd"];
    const blocks = Array.from({ length: 2 }, (_, offset) => ({
        file,
        length: 32,
        columns: {
            order: Uint32Array.from({ length: 32 }, (_, i) => 2 * i + offset),
            label: dictionaryColumn(
                new Uint8Array(32).fill(offset),
                offset ? dictionary.slice() : dictionary,
                offset ? Uint8Array.of(254, 255, 255, 255) : undefined
            ),
        },
    }));
    const stack = createStack({
        type: "stack",
        groupby: [],
        sort: { field: "order" },
    });
    const [result] = stack.run([{ key: null, blocks }], {}, {});
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0].file).toBe(file);
    const label = result.blocks[0].columns.label;
    if (!isDictionaryColumn(label))
        throw new Error("Expected a shared dictionary.");
    expect(label.dictionary).toBe(dictionary);
    expect(Array.from(materializeRows(result.blocks))).toEqual(
        Array.from({ length: 64 }, (_, order) => ({
            order,
            label: order === 1 ? null : dictionary[order % 2],
            y0: order,
            y1: order + 1,
        }))
    );
});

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
        /** @type {import("../table.js").Facet} */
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
        expect(result[0].blocks.map((block) => block.file)).toEqual([
            "first",
            "second",
            "first",
        ]);
        expect(
            readRows(result).map(({ group, y0, y1 }) => [group, y0, y1])
        ).toEqual([
            ["B", 0, 4],
            ["A", 0, 1],
            ["A", 1, 4],
            ["A", 4, 7],
            ["A", -2, 0],
        ]);
    }
);

test("uses coverage starts as group boundaries through Lookup, Formula, and Filter", () => {
    const coverage = createCategoricalCoverage({
        chrom: "chrom",
        start: "start",
        end: "end",
        category: "state",
    });
    const spans = coverage.run(
        [
            {
                key: null,
                blocks: [
                    packRows([
                        { chrom: "chr1", start: 0, end: 4, state: "A" },
                        { chrom: "chr1", start: 0, end: 2, state: "B" },
                        { chrom: "chr1", start: 2, end: 4, state: "C" },
                        { chrom: "chr2", start: 0, end: 4, state: "D" },
                    ]),
                ],
            },
        ],
        {},
        {}
    );
    const joined = createLookup({ key: "category", values: ["score"] }).run(
        spans,
        {},
        {
            lookup: [
                {
                    key: null,
                    blocks: [
                        packRows([
                            { category: "A", score: 1 },
                            { category: "B", score: 2 },
                            { category: "C", score: 3 },
                            { category: "D", score: 4 },
                        ]),
                    ],
                },
            ],
        }
    );
    const computed = createFormula(
        { expr: "datum.score * 2", as: "value" },
        compileExpression
    ).run(joined, {}, {});
    const pass = createFilter(
        { expr: "datum.value != null" },
        compileExpression
    ).run(computed, {}, {});
    const partial = createFilter(
        { expr: "datum.value >= 6" },
        compileExpression
    ).run(computed, {}, {});
    const key = [["chrom"], ["start"]];

    const byStart = getContiguousGroups(pass[0], key);
    expect(byStart.ends).toEqual(Uint32Array.of(2, 4, 5));
    expect(getContiguousGroups(pass[0], [...key, ["end"]])).toBe(byStart);
    expect(getContiguousGroups(pass[0], [["chrom"]])).toBeUndefined();
    expect(getContiguousGroups(partial[0], key)).toBeDefined();
    expect(getContiguousGroups(partial[0], key).ends).toBeUndefined();

    const stack = createStack({
        type: "stack",
        groupby: ["chrom", "start"],
        field: "value",
        sort: { field: "score", order: "descending" },
    });
    for (const input of [pass, partial]) {
        // Copying the facets discards their certificate and exercises hash grouping.
        const ordinary = input.map((facet) => ({ ...facet }));
        expect(stack.run(input, {}, {})).toEqual(stack.run(ordinary, {}, {}));
    }
});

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
    expect(readRows(stack.run(rewritten, {}, {}))).toEqual([
        { group: 0, y0: 0, y1: 1 },
        { group: 0, y0: 1, y1: 2 },
        { group: 1, y0: 0, y1: 1 },
    ]);
});

const sampleData = [
    { group: "a", choice: "q", value: 1 },
    { group: "b", choice: "x", value: 1 },
    { group: "b", choice: "y", value: 3 },
];

/** @type {import("../../../spec/transform.js").StackParams} */
const baseParams = {
    type: "stack",
    field: "value",
    groupby: ["group"],
    sort: {
        field: "value",
        order: "ascending",
    },
    offset: "zero",
    as: ["z0", "z1"],
};

/**
 * @param {import("../../../spec/transform.js").StackParams} params
 * @param {Record<string, unknown>[]} data
 */
function transform(params, data) {
    return runRows(createStack(params), data);
}

test("information stacks retain a compact selection when most positions are gaps", () => {
    const rows = Array.from({ length: 64 }, (_, group) => ({
        group,
        base: group === 7 ? "A" : null,
        value: 1,
    }));
    const stack = createStack({
        ...baseParams,
        offset: "information",
        baseField: "base",
    });
    const blocks = [packRows(rows)];
    const [result] = stack.run([{ key: null, blocks }], {}, {});

    expect(Array.from(materializeRows(result.blocks))).toEqual([
        { ...rows[7], z0: 0, z1: 2 },
    ]);
    // A one-row subarray can still hold the entire input-sized buffer.
    expect(result.blocks[0].selection.buffer.byteLength).toBe(
        Uint32Array.BYTES_PER_ELEMENT
    );
});

test("information stacks count a finite gap once and ignore missing counts", () => {
    const rows = transform(
        { ...baseParams, offset: "information", baseField: "base" },
        [
            { group: "a", base: "A", value: 1 },
            { group: "a", base: null, value: 2 },
            { group: "a", base: null, value: NaN },
        ]
    );
    expect(rows).toHaveLength(1);
    // One of two non-gap units, scaled by the three total observations.
    expect(rows[0].z1).toBeCloseTo(1.125);
});

test("a discarded gap needs no measurement for a zero stack", () => {
    const rows = transform(
        { ...baseParams, baseField: "base", sort: undefined },
        [
            { group: "a", base: null },
            { group: "a", base: "A", value: 2 },
        ]
    );
    expect(rows.map((row) => row.z1)).toEqual([2]);
});

test("No field", () => {
    const conf = Object.assign({}, baseParams, {
        field: undefined,
    });

    expect(transform(conf, sampleData)).toEqual([
        { group: "a", choice: "q", value: 1, z0: 0, z1: 1 },
        { group: "b", choice: "x", value: 1, z0: 0, z1: 1 },
        { group: "b", choice: "y", value: 3, z0: 1, z1: 2 },
    ]);
});

test("Zero offset", () => {
    expect(transform(baseParams, sampleData)).toEqual([
        { group: "a", choice: "q", value: 1, z0: 0, z1: 1 },
        { group: "b", choice: "x", value: 1, z0: 0, z1: 1 },
        { group: "b", choice: "y", value: 3, z0: 1, z1: 4 },
    ]);
});

test("groups by whole tuples in first-seen order and sorts within each group", () => {
    const rows = transform({ ...baseParams, groupby: ["group", "subgroup"] }, [
        { group: "a,b", subgroup: "c", item: "first late", value: 4 },
        { group: "a", subgroup: "b,c", item: "second", value: 3 },
        { group: "a,b", subgroup: "d", item: "third", value: 5 },
        { group: "a,b", subgroup: "c", item: "first early", value: 2 },
    ]);

    expect(rows.map(({ item, z0, z1 }) => [item, z0, z1])).toEqual([
        ["first early", 0, 2],
        ["first late", 2, 6],
        ["second", 0, 3],
        ["third", 0, 5],
    ]);
});

test("groups equal dates together while keeping date, number, and string keys distinct", () => {
    const time = Date.UTC(2025, 0, 1);
    const rows = transform(baseParams, [
        { group: new Date(time), value: 2 },
        { group: time, value: 4 },
        { group: String(time), value: 5 },
        { group: new Date(time), value: 3 },
        { group: new Date(time + 1), value: 6 },
    ]);

    expect(rows.map(({ value, z0, z1 }) => [value, z0, z1])).toEqual([
        [2, 0, 2],
        [3, 2, 5],
        [4, 0, 4],
        [5, 0, 5],
        [6, 0, 6],
    ]);
});

test("Normalize offset", () => {
    const conf = Object.assign({}, baseParams, {
        offset: "normalize",
    });

    expect(transform(conf, sampleData)).toEqual([
        { group: "a", choice: "q", value: 1, z0: 0, z1: 1 },
        { group: "b", choice: "x", value: 1, z0: 0, z1: 0.25 },
        { group: "b", choice: "y", value: 3, z0: 0.25, z1: 1 },
    ]);
});

test("Center offset", () => {
    const conf = Object.assign({}, baseParams, {
        offset: "center",
    });

    expect(transform(conf, sampleData)).toEqual([
        { group: "a", choice: "q", value: 1, z0: -0.5, z1: 0.5 },
        { group: "b", choice: "x", value: 1, z0: -2, z1: -1 },
        { group: "b", choice: "y", value: 3, z0: -1, z1: 2 },
    ]);
});

test("diverging offset stacks each sign separately and anchors zero at the baseline", () => {
    const rows = transform(
        { ...baseParams, offset: "diverging", sort: undefined },
        [
            { group: "a", value: 2 },
            { group: "a", value: -4 },
            { group: "a", value: 0 },
            { group: "a", value: -1 },
            { group: "a", value: 3 },
            { group: "b", value: -2 },
        ]
    );

    expect(rows.map(({ value, z0, z1 }) => [value, z0, z1])).toEqual([
        [2, 0, 2],
        [-4, -4, 0],
        [0, 0, 0],
        [-1, -5, -4],
        [3, 2, 5],
        [-2, -2, 0],
    ]);
});

test("diverging stacks keep invalid values missing", () => {
    const rows = transform(
        { ...baseParams, offset: "diverging", sort: undefined },
        [
            { group: "a", value: Infinity },
            { group: "a", value: NaN },
            { group: "a", value: null },
            { group: "a", value: 2n },
            { group: "a", value: "3" },
            { group: "a", value: 2 },
            { group: "a", value: -Infinity },
            { group: "a", value: -3 },
        ]
    );

    expect(rows.map(({ z0, z1 }) => [z0, z1])).toEqual([
        [NaN, NaN],
        [NaN, NaN],
        [NaN, NaN],
        [NaN, NaN],
        [NaN, NaN],
        [0, 2],
        [NaN, NaN],
        [-3, 0],
    ]);
});

test.each(
    /** @type {const} */ (["zero", "normalize", "center", "information"])
)(
    "%s stacks ignore missing measurements without dropping their rows",
    (offset) => {
        /** @type {typeof baseParams} */
        const params = { ...baseParams, offset, groupby: [], sort: undefined };
        const rows = transform(
            params,
            [2, null, NaN, Infinity, 4].map((value) => ({ value }))
        );
        const valid = [rows[0], rows[4]];
        expect(valid).toEqual(transform(params, [{ value: 2 }, { value: 4 }]));
        for (const { z0, z1 } of rows.slice(1, 4))
            expect([z0, z1]).toEqual([NaN, NaN]);
    }
);

test("Descending sort", () => {
    const conf = Object.assign({}, baseParams, {
        sort: {
            field: "value",
            order: "descending",
        },
    });
    expect(transform(conf, sampleData)).toEqual([
        { group: "a", choice: "q", value: 1, z0: 0, z1: 1 },
        { group: "b", choice: "y", value: 3, z0: 0, z1: 3 },
        { group: "b", choice: "x", value: 1, z0: 3, z1: 4 },
    ]);
});

test("assigns separate coordinates to repeated block occurrences", () => {
    const block = packRows([{ x: 1 }]);
    const stack = createStack({ type: "stack", groupby: [], field: "x" });
    const [result] = stack.run([{ key: null, blocks: [block, block] }], {}, {});
    expect(Array.from(materializeRows(result.blocks))).toEqual([
        { x: 1, y0: 0, y1: 1 },
        { x: 1, y0: 1, y1: 2 },
    ]);
});
