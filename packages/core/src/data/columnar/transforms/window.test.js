import { describe, expect, onTestFinished, test } from "vitest";
import { initializeColumnarViewData } from "../../columnarViewBinding.js";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import { createTestViewContext } from "../../../view/testUtils.js";
import { snapshot } from "../collector.js";
import { bindField } from "../fields.js";
import { packRows } from "../fromRows.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { createWindow } from "./window.js";

/**
 * @param {import("../../../spec/transform.js").WindowParams | import("../../../spec/transform.js").JoinAggregateParams} params
 * @param {Record<string, unknown>[]} data
 */
function transform(params, data) {
    return runRows(createWindow(params), data);
}

test.each([
    [
        [1, 2, 3],
        [2, 3, null],
        [null, 1, 2],
    ],
    [
        [3, 1, 2],
        [null, 2, 3],
        [2, null, 1],
    ],
])(
    "publishes neighbors in the original row order for %j",
    (input, lead, lag) => {
        const window = createWindow({
            type: "window",
            sort: { field: "pos" },
            ops: ["lead", "lag"],
            fields: ["pos", "pos"],
            as: ["pos", "previous"],
        });
        const block = packRows(
            input.map((pos) => ({ pos })),
            "positions"
        );
        const table = window.run([{ key: null, blocks: [block] }], {}, {});
        const result = snapshot(table, 1);

        expect(
            Array.from({ length: result.rowCount }, (_, i) => result.readRow(i))
        ).toEqual(lead.map((pos, i) => ({ pos, previous: lag[i] })));
        expect(block.columns.pos).toEqual(input);
        expect(table[0].blocks[0].file).toBe("positions");
    }
);

test("keeps holes in columns written over a selection", () => {
    const window = createWindow({
        type: "window",
        ops: ["lead"],
        fields: ["pos"],
        as: ["next"],
    });
    const input = {
        ...packRows([{ pos: 1 }, { pos: 2 }, { pos: 3 }]),
        selection: Uint32Array.of(0, 2),
    };
    const [facet] = window.run([{ key: null, blocks: [input] }], {}, {});
    const read = bindField(facet.blocks[0], ["next"]);
    expect([read(0), read(2)]).toEqual([3, null]);
    expect(() => read(1)).toThrow('Invalid field "next"');
});

test("keeps single-row group results separate in a filtered partition", () => {
    const window = createWindow({
        type: "window",
        groupby: ["group"],
        ops: ["lead", "first_value", "sum", "max"],
        fields: ["value", "value", "value", "value"],
        as: ["next", "first", "total", "top"],
    });
    const input = {
        ...packRows([
            { group: "single", value: 7 },
            { group: "single", value: 99 },
            { group: "pair", value: 4 },
            { group: "missing", value: null },
            { group: "pair", value: 1 },
        ]),
        selection: Uint32Array.of(2, 0, 3, 4),
    };

    expect(
        readRows(window.run([{ key: null, blocks: [input] }], {}, {}))
    ).toEqual([
        { group: "pair", value: 4, next: 1, first: 4, total: 4, top: 4 },
        { group: "single", value: 7, next: null, first: 7, total: 7, top: 7 },
        {
            group: "missing",
            value: null,
            next: null,
            first: null,
            total: undefined,
            top: undefined,
        },
        { group: "pair", value: 1, next: null, first: 4, total: 5, top: 4 },
    ]);
});

test("ranks selected rows across repeated blocks and physical rows", () => {
    const window = createWindow({
        type: "window",
        sort: { field: "pos" },
        ops: ["row_number"],
        as: ["row"],
    });
    const a = {
        ...packRows([{ pos: 7 }, { pos: 8 }], "A"),
        selection: Uint32Array.of(1),
    };
    const b = {
        ...packRows([{ pos: 9 }], "B"),
        selection: Uint32Array.of(0, 0),
    };
    const table = window.run([{ key: null, blocks: [a, b, a] }], {}, {});

    expect(readRows(table)).toEqual([
        { pos: 8, row: 1 },
        { pos: 9, row: 3 },
        { pos: 9, row: 4 },
        { pos: 8, row: 2 },
    ]);
    expect(table[0].blocks.map(({ file }) => file)).toEqual(["A", "B", "A"]);
});

test("window and joinaggregate group equal dates separately from timestamps", () => {
    const data = [{ g: new Date(0) }, { g: 0 }, { g: new Date(0) }];
    /** @type {import("../../../spec/transform.js").JoinAggregateParams} */
    const counts = { type: "joinaggregate", groupby: ["g"], ops: ["count"] };
    const window = transform(
        { ...counts, type: "window", frame: [null, null] },
        data
    );
    const joined = transform(counts, data);

    expect(window.map((row) => row.count)).toEqual([2, 1, 2]);
    expect(joined).toEqual(window);
});

test("window and joinaggregate span interleaved files within a facet", async () => {
    const { view } = await createHeadlessEngine({
        data: {
            url: [
                [
                    { sample: "a", value: 10 },
                    { sample: "b", value: 35 },
                ],
                [
                    { sample: "b", value: 20 },
                    { sample: "a", value: 40 },
                ],
            ].map(
                (rows) =>
                    "data:application/json," +
                    encodeURIComponent(JSON.stringify(rows))
            ),
            format: { type: "json" },
        },
        transform: [
            { type: "collect", sort: { field: "value" } },
            {
                type: "window",
                ops: ["row_number", "sum"],
                fields: [null, "value"],
                as: ["rank", "running"],
            },
            {
                type: "joinaggregate",
                groupby: ["sample"],
                ops: ["sum"],
                fields: ["value"],
                as: ["total"],
            },
        ],
        mark: "point",
        encoding: { x: { field: "value", type: "quantitative" } },
    });
    onTestFinished(() => view.disposeSubtree());

    expect([...view.getDataReadout().getData()]).toMatchObject([
        { value: 10, rank: 1, running: 10, total: 50 },
        { value: 20, rank: 2, running: 30, total: 55 },
        { value: 35, rank: 3, running: 65, total: 55 },
        { value: 40, rank: 4, running: 105, total: 50 },
    ]);
});

describe("Window transform", () => {
    test("calculates every window-only operation using sorted peers", () => {
        const rows = transform(
            {
                type: "window",
                sort: { field: "value", order: "ascending" },
                ops: [
                    "row_number",
                    "rank",
                    "dense_rank",
                    "percent_rank",
                    "cume_dist",
                    "ntile",
                    "lag",
                    "lead",
                    "first_value",
                    "last_value",
                    "nth_value",
                    "prev_value",
                    "next_value",
                ],
                fields: [
                    null,
                    null,
                    null,
                    null,
                    null,
                    null,
                    "value",
                    "value",
                    "value",
                    "value",
                    "value",
                    "value",
                    "value",
                ],
                params: [
                    null,
                    null,
                    null,
                    null,
                    null,
                    3,
                    null,
                    null,
                    null,
                    null,
                    2,
                    null,
                    null,
                ],
                as: [
                    "rowNumber",
                    "rank",
                    "denseRank",
                    "percentRank",
                    "cumeDist",
                    "tile",
                    "lag",
                    "lead",
                    "first",
                    "last",
                    "nth",
                    "previous",
                    "next",
                ],
            },
            [
                { id: "two", value: 2 },
                { id: "one-a", value: 1 },
                { id: "four", value: 4 },
                { id: "one-b", value: 1 },
            ]
        );

        // Results use sort order, while propagated rows retain their input order.
        expect(rows.map((row) => row.id)).toEqual([
            "two",
            "one-a",
            "four",
            "one-b",
        ]);
        expect(rows).toEqual([
            {
                id: "two",
                value: 2,
                rowNumber: 3,
                rank: 3,
                denseRank: 2,
                percentRank: 2 / 3,
                cumeDist: 0.75,
                tile: 3,
                lag: 1,
                lead: 4,
                first: 1,
                last: 2,
                nth: 1,
                previous: 2,
                next: 2,
            },
            {
                id: "one-a",
                value: 1,
                rowNumber: 1,
                rank: 1,
                denseRank: 1,
                percentRank: 0,
                cumeDist: 0.5,
                tile: 2,
                lag: null,
                lead: 1,
                first: 1,
                last: 1,
                nth: 1,
                previous: 1,
                next: 1,
            },
            {
                id: "four",
                value: 4,
                rowNumber: 4,
                rank: 4,
                denseRank: 3,
                percentRank: 1,
                cumeDist: 1,
                tile: 3,
                lag: 2,
                lead: null,
                first: 1,
                last: 4,
                nth: 1,
                previous: 4,
                next: 4,
            },
            {
                id: "one-b",
                value: 1,
                rowNumber: 2,
                rank: 1,
                denseRank: 1,
                percentRank: 0,
                cumeDist: 0.5,
                tile: 2,
                lag: 1,
                lead: 2,
                first: 1,
                last: 1,
                nth: 1,
                previous: 1,
                next: 1,
            },
        ]);
    });

    test("fills null runs with the next value only within the group", () => {
        const rows = transform(
            {
                type: "window",
                groupby: ["group"],
                ops: ["next_value"],
                fields: ["score"],
            },
            [
                { group: "a", score: null },
                { group: "a", score: undefined },
                { group: "a", score: 0 },
                { group: "a", score: undefined },
                { group: "b", score: 4 },
            ]
        );
        const next = rows.map((row) => row.next_value_score);
        expect(next).toEqual([0, 0, 0, null, 4]);
    });

    test("expands frame boundaries to peers unless ignorePeers is set", () => {
        /** @type {import("../../../spec/transform.js").WindowParams} */
        const params = {
            type: "window",
            sort: { field: "value" },
            ops: ["sum"],
            fields: ["value"],
            as: ["total"],
            frame: [0, 0],
        };

        expect(
            transform(params, [{ value: 1 }, { value: 1 }, { value: 2 }])
        ).toEqual([
            { value: 1, total: 2 },
            { value: 1, total: 2 },
            { value: 2, total: 2 },
        ]);

        expect(
            transform({ ...params, ignorePeers: true }, [
                { value: 1 },
                { value: 1 },
                { value: 2 },
            ])
        ).toEqual([
            { value: 1, total: 1 },
            { value: 1, total: 1 },
            { value: 2, total: 2 },
        ]);
    });

    test("calculates sliding aggregate operations with shared input fields", () => {
        const rows = transform(
            {
                type: "window",
                ops: [
                    "count",
                    "valid",
                    "sum",
                    "min",
                    "max",
                    "mean",
                    "q1",
                    "median",
                    "q3",
                    "variance",
                ],
                fields: [
                    null,
                    "value",
                    "value",
                    "value",
                    "value",
                    "value",
                    "value",
                    "value",
                    "value",
                    "value",
                ],
                as: [
                    "count",
                    "valid",
                    "sum",
                    "min",
                    "max",
                    "mean",
                    "q1",
                    "median",
                    "q3",
                    "variance",
                ],
                frame: [-1, 0],
            },
            [{ value: 1 }, { value: 2 }, { value: 3 }]
        );

        expect(rows[0]).toEqual({
            value: 1,
            count: 1,
            valid: 1,
            sum: 1,
            min: 1,
            max: 1,
            mean: 1,
            q1: 1,
            median: 1,
            q3: 1,
            variance: undefined,
        });
        expect(rows[1]).toEqual({
            value: 2,
            count: 2,
            valid: 2,
            sum: 3,
            min: 1,
            max: 2,
            mean: 1.5,
            q1: 1.25,
            median: 1.5,
            q3: 1.75,
            variance: 0.5,
        });
        expect(rows[2]).toEqual({
            value: 3,
            count: 2,
            valid: 2,
            sum: 5,
            min: 2,
            max: 3,
            mean: 2.5,
            q1: 2.25,
            median: 2.5,
            q3: 2.75,
            variance: 0.5,
        });
    });

    test("skips rows before a forward frame and empties it at the end", () => {
        expect(
            transform(
                {
                    type: "window",
                    frame: [1, 1],
                    ops: ["mean", "min"],
                    fields: ["value", "value"],
                },
                [{ value: 1 }, { value: 2 }, { value: 3 }]
            )
        ).toEqual([
            { value: 1, mean_value: 2, min_value: 2 },
            { value: 2, mean_value: 3, min_value: 3 },
            { value: 3, mean_value: undefined, min_value: undefined },
        ]);
    });

    test("uses sorted calculation order for whole-partition aggregates", () => {
        // Floating-point addition makes the input and calculation orders distinguishable.
        expect(
            transform(
                {
                    type: "window",
                    sort: { field: "position" },
                    frame: [null, null],
                    ops: ["sum"],
                    fields: ["value"],
                },
                [
                    { position: 0, value: 1e16 },
                    { position: 2, value: 1 },
                    { position: 1, value: -1e16 },
                ]
            )
        ).toEqual([
            { position: 0, value: 1e16, sum_value: 1 },
            { position: 2, value: 1, sum_value: 1 },
            { position: 1, value: -1e16, sum_value: 1 },
        ]);
    });

    test("keeps row-specific ranks alongside whole-partition aggregates", () => {
        expect(
            transform(
                {
                    type: "window",
                    sort: { field: "value" },
                    frame: [null, null],
                    ops: ["sum", "rank"],
                    fields: ["value", null],
                },
                [{ value: 2 }, { value: 1 }, { value: 1 }]
            )
        ).toEqual([
            { value: 2, sum_value: 4, rank: 3 },
            { value: 1, sum_value: 4, rank: 1 },
            { value: 1, sum_value: 4, rank: 1 },
        ]);
    });

    test.each(["NA", Infinity, -Infinity])(
        "recovers after %s leaves a moving frame",
        (bad) => {
            const rows = transform(
                {
                    type: "window",
                    frame: [-1, 0],
                    ops: ["valid", "sum", "mean", "variance", "min", "max"],
                    fields: Array(6).fill("value"),
                },
                [1, bad, 3, 5].map((value) => ({ value }))
            );
            expect(rows[1]).toMatchObject({
                valid_value: 2,
                sum_value: +bad,
                mean_value: +bad,
                variance_value: NaN,
            });
            expect(rows[2].mean_value).toBeNaN();
            expect(rows[3]).toMatchObject({
                sum_value: 8,
                mean_value: 4,
                variance_value: 2,
                min_value: 3,
                max_value: 5,
            });
        }
    );

    test("orders coerced NaNs last and reverses signed-zero ties", () => {
        const rows = transform(
            {
                type: "window",
                frame: [null, null],
                ops: ["min", "max", "median"],
                fields: ["value", "value", "value"],
            },
            [{ value: 0 }, { value: -0 }, { value: 2 }, { value: "text" }]
        );

        expect(rows[0]).toEqual({
            value: 0,
            min_value: -0,
            max_value: NaN,
            median_value: 1,
        });
    });

    test("ignores missing and NaN values in field aggregates", () => {
        expect(
            transform(
                {
                    type: "window",
                    ops: ["count", "valid", "sum", "mean", "variance"],
                    fields: [null, "value", "value", "value", "value"],
                    as: ["count", "valid", "sum", "mean", "variance"],
                },
                [
                    { value: 1 },
                    { value: null },
                    { value: "" },
                    { value: NaN },
                    { value: 3 },
                ]
            ).at(-1)
        ).toEqual({
            value: 3,
            count: 5,
            valid: 2,
            sum: 4,
            mean: 2,
            variance: 2,
        });
    });

    test("partitions by composite keys without coercing key types", () => {
        expect(
            transform(
                {
                    type: "window",
                    groupby: ["sample", "chrom"],
                    sort: { field: "position" },
                    ops: ["lead"],
                    fields: ["value"],
                    as: ["next"],
                },
                [
                    { sample: 1, chrom: "1", position: 2, value: "b" },
                    { sample: "1", chrom: "1", position: 1, value: "c" },
                    { sample: 1, chrom: "1", position: 1, value: "a" },
                    { sample: 1, chrom: "2", position: 1, value: "d" },
                ]
            )
        ).toEqual([
            { sample: 1, chrom: "1", position: 2, value: "b", next: null },
            { sample: "1", chrom: "1", position: 1, value: "c", next: null },
            { sample: 1, chrom: "1", position: 1, value: "a", next: "b" },
            { sample: 1, chrom: "2", position: 1, value: "d", next: null },
        ]);
    });

    test("uses defaults, permits overwrites, and validates invalid configuration", () => {
        expect(
            transform(
                {
                    type: "window",
                    ops: ["lead"],
                    fields: ["value"],
                    as: ["value"],
                },
                [{ value: 1 }, { value: 2 }]
            )
        ).toEqual([{ value: 2 }, { value: null }]);

        expect(
            transform({ type: "window", ops: ["row_number"] }, [{}])
        ).toEqual([{ row_number: 1 }]);

        expect(() => createWindow({ type: "window", ops: ["lead"] })).toThrow(
            /requires a field/
        );
        expect(() =>
            createWindow({
                type: "window",
                ops: ["ntile"],
                params: [0],
            })
        ).toThrow(/positive integer/);
        expect(() =>
            createWindow({
                type: "window",
                ops: ["row_number"],
                fields: [null, null],
            })
        ).toThrow(/one entry/);
    });

    test("lead cannot read into the next facet", () => {
        const window = createWindow({
            type: "window",
            ops: ["lead"],
            fields: ["value"],
            as: ["next"],
        });
        const tables = window.run(
            [
                {
                    key: ["A"],
                    blocks: [
                        packRows([{ value: 1 }], "file1"),
                        packRows([{ value: 2 }], "file2"),
                    ],
                },
                { key: ["B"], blocks: [packRows([{ value: 3 }])] },
            ],
            {},
            {}
        );
        expect(tables.map((facet) => readRows([facet]))).toEqual([
            [
                { value: 1, next: 2 },
                { value: 2, next: null },
            ],
            [{ value: 3, next: null }],
        ]);
    });

    test("keeps sibling branches and upstream collectors immutable", async () => {
        const context = createTestViewContext();
        /** @type {import("../../../spec/view.js").LayerSpec} */
        const spec = {
            data: { values: [{ value: 1 }, { value: 2 }] },
            layer: [
                {
                    transform: [
                        {
                            type: "window",
                            ops: ["lead"],
                            fields: ["value"],
                            as: ["next"],
                        },
                    ],
                    mark: "point",
                    encoding: {
                        x: { field: "value", type: "quantitative" },
                    },
                },
                {
                    mark: "point",
                    encoding: {
                        x: { field: "value", type: "quantitative" },
                    },
                },
            ],
        };
        const root = await context.createOrImportView(spec, null, null, "root");
        await initializeColumnarViewData(root);

        const [windowView, siblingView] = /** @type {any} */ (root).children;
        expect(
            [...windowView.getDataReadout().getData()].map(
                ({ value, next }) => ({ value, next })
            )
        ).toEqual([
            { value: 1, next: 2 },
            { value: 2, next: null },
        ]);
        expect(
            [...siblingView.getDataReadout().getData()].map(({ value }) => ({
                value,
            }))
        ).toEqual([{ value: 1 }, { value: 2 }]);
    });
});

describe("Joinaggregate transform", () => {
    test("adds whole-group aggregates to each row in input order", () => {
        /** @type {import("../../../spec/transform.js").JoinAggregateParams} */
        const params = {
            type: "joinaggregate",
            groupby: ["group"],
            ops: ["count", "sum", "median"],
            fields: [null, "value", "value"],
            as: ["value", "groupSum", "groupMedian"],
        };

        expect(
            transform(params, [
                { id: "a1", group: "A", value: 5 },
                { id: "b1", group: "B", value: null },
                { id: "a2", group: "A", value: 1 },
            ])
        ).toStrictEqual([
            { id: "a1", group: "A", value: 2, groupSum: 6, groupMedian: 3 },
            {
                id: "b1",
                group: "B",
                value: 1,
                groupSum: undefined,
                groupMedian: undefined,
            },
            { id: "a2", group: "A", value: 2, groupSum: 6, groupMedian: 3 },
        ]);
    });

    test("rejects window-only operations", () => {
        /** @type {import("../../../spec/transform.js").JoinAggregateParams} */
        const params = {
            type: "joinaggregate",
            ops: [/** @type {any} */ ("row_number")],
        };

        expect(() => createWindow(params)).toThrow(/row_number/);
    });
});
