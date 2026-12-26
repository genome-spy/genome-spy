import { ascending } from "vega-util";
import { expect, test } from "vitest";
import { compileExpression } from "../../../paramRuntime/expressionCompiler.js";
import { snapshot } from "../collector.js";
import { markDenseColumn } from "../fields.js";
import { packRows } from "../fromRows.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { materializeRows } from "../block.js";
import { lazyStringColumn } from "../lazyStringColumn.js";
import { listColumn, readCell } from "../nestedColumns.js";
import { Graph } from "../graph.js";
import { createCategoricalCoverage } from "./categoricalCoverage.js";
import { createCollect } from "./collect.js";
import { createFilter } from "./filter.js";
import { createFormula } from "./formula.js";
import { createPileup } from "./pileup.js";
import { createWindow } from "./window.js";

test.each([Array, Float64Array, Uint32Array])(
    "an unchanged sort preserves file boundaries for $name",
    (Storage) => {
        const blocks = [
            { file: "a", length: 2, columns: { x: Storage.of(1, 3) } },
            { file: "b", length: 1, columns: { x: Storage.of(2) } },
        ];
        const sort = createCollect({ sort: { field: "x" } });
        const filter = createFilter(
            { expr: "datum.x !== 2" },
            compileExpression
        );
        const window = createWindow({
            type: "window",
            ops: ["row_number"],
            as: ["n"],
        });
        // The first sort interleaves A, B, A. Empty B still separates the two A runs.
        let table = sort.run([{ key: null, blocks }], {}, {});
        table = filter.run(table, {}, {});
        /** @param {import("../table.js").Table} input */
        function ranks(input) {
            const [result] = window.run(input, {}, {});
            return Array.from(materializeRows(result.blocks), ({ x, n }) => [
                x,
                n,
            ]);
        }
        expect(ranks(sort.run(table, {}, {}))).toEqual([
            [1, 1],
            [3, 1],
        ]);
        const grouped = [{ ...table[0], key: ["one"] }];
        expect(ranks(sort.run(grouped, {}, {}))).toEqual([
            [1, 1],
            [3, 2],
        ]);
        const reverse = createCollect({
            sort: { field: "x", order: "descending" },
        });
        expect(ranks(reverse.run(table, {}, {}))).toEqual([
            [3, 1],
            [1, 2],
        ]);
    }
);

test("sorting interleaved reads leaves sequences and packed qualities deferred", () => {
    const file = {};
    let reads = 0;
    const blocks = [0, 1].map((offset) => ({
        file,
        length: 64,
        columns: {
            pos: Float32Array.from({ length: 64 }, (_, i) => 2 * i + offset),
            seq: lazyStringColumn(64, {
                read(i) {
                    reads++;
                    return String(127 - 2 * i - offset).padStart(3, "0");
                },
                decodeAll() {
                    throw Error("Unexpected bulk decoding");
                },
            }),
            qual: listColumn(
                Uint32Array.from({ length: 65 }, (_, i) => i),
                Uint8Array.from({ length: 64 }, (_, i) => 2 * i + offset)
            ),
        },
    }));
    const sorted = createCollect({ sort: { field: "pos" } }).run(
        [{ key: null, blocks }],
        {},
        {}
    );
    const [result] = createPileup({ start: "pos", end: "pos", spacing: 0 }).run(
        sorted,
        {},
        {}
    );
    expect(result.blocks).toHaveLength(1);
    const { columns } = result.blocks[0];
    expect(columns.pos).toBeInstanceOf(Float32Array);
    expect(reads).toBe(0);
    expect(readCell(columns.qual, 57)).toEqual([57]);
    // A second sort must cache keys instead of decoding on every comparison.
    const [bySequence] = createCollect({
        sort: { field: "seq" },
    }).run(sorted, {}, {});
    expect(reads).toBeLessThanOrEqual(128);
    expect(
        Array.from(materializeRows(bySequence.blocks), (r) => r.pos)
    ).toEqual(Array.from({ length: 128 }, (_, i) => 127 - i));
});

test.each([false, true])(
    "bounds the output block count when sorted batches interleave (plain first %s)",
    (plainFirst) => {
        const file = {};
        const blocks = Array.from({ length: 2 }, (_, offset) => ({
            file,
            length: 64,
            columns: {
                position: Uint32Array.from(
                    { length: 64 },
                    (_, i) => 2 * i + offset
                ),
                label:
                    plainFirst && !offset
                        ? new Array(64).fill("even")
                        : dictionaryColumn(new Uint8Array(64), [
                              offset ? "odd" : "even",
                          ]),
            },
        }));
        const collect = createCollect({ sort: { field: "position" } });
        const [result] = collect.run([{ key: null, blocks }], {}, {});
        expect(result.blocks).toHaveLength(1);
        expect(result.blocks[0].file).toBe(file);
        expect(Array.from(materializeRows(result.blocks))).toEqual(
            Array.from({ length: 128 }, (_, position) => ({
                position,
                label: position % 2 ? "odd" : "even",
            }))
        );
    }
);

test.each(
    /** @type {const} */ ([
        { order: undefined, nullRows: [3, 2, 3], letterRows: [1, 0, 4, 0] },
        { order: "ascending", nullRows: [2, 3, 3], letterRows: [4, 1, 0, 0] },
        { order: "descending", nullRows: [3, 3, 2], letterRows: [1, 0, 0, 4] },
    ])
)(
    "groups nullable labels in encounter order and sorts within each group ($order)",
    ({ order, nullRows, letterRows }) => {
        const encoded = dictionaryColumn(
            Uint8Array.of(0, 2, 1, 3, 0),
            ["a", null, "a", "b"],
            Uint8Array.of(23)
        );
        // A selected row can repeat, and distinct rows can have the same position.
        const selection = Uint32Array.of(3, 1, 0, 2, 3, 4, 0);
        const collect = createCollect({
            groupby: ["label"],
            sort: order && { field: "position", order },
        });
        for (const label of [encoded, ["a", "a", null, null, "a"]]) {
            const columns = {
                label,
                position: Uint32Array.of(10, 10, 1, 2, 3),
            };
            const groups = collect.run(
                [{ key: null, blocks: [{ length: 5, columns, selection }] }],
                {},
                {}
            );
            expect(groups.map(({ key }) => key)).toEqual([[null], ["a"]]);
            expect(groups.map(({ blocks }) => blocks[0].selection)).toEqual([
                Uint32Array.from(nullRows),
                Uint32Array.from(letterRows),
            ]);
            expect(groups[1].blocks[0].columns).toBe(columns);
        }
    }
);

test("groups sorted sample runs across position resets and merges returning labels", () => {
    const collect = createCollect({
        groupby: ["sample"],
        sort: { field: "pos" },
    });
    const pos = Uint32Array.from({ length: 300 }, (_, i) => i % 100);
    const codes = Uint8Array.from(pos, (_, i) => Math.floor(i / 100));
    const labels = ["c", "a", "b"];
    const plain = Array.from(codes, (code) => labels[code]);
    markDenseColumn(plain);

    // The last row of the second run ties its first position.
    pos[199] = 0;
    /** @param {import("../table.js").Column} sample */
    function run(sample) {
        const block = { length: pos.length, columns: { sample, pos } };
        return collect.run([{ key: null, blocks: [block] }], {}, {});
    }

    for (const sample of [plain, dictionaryColumn(codes, labels)]) {
        const groups = run(sample);
        expect(groups.map((g) => g.key[0])).toEqual(labels);
        const second = groups[1].blocks[0].selection;
        expect(second.subarray(0, 3)).toEqual(Uint32Array.of(100, 199, 101));
    }

    // Merging two runs with the same label preserves input order on ties.
    const merged = run(dictionaryColumn(codes, ["c", "a", "c"]));
    expect(merged.map((g) => g.key[0])).toEqual(["c", "a"]);
    const first = merged[0].blocks[0].selection;
    expect(first).toHaveLength(200);
    expect(first.subarray(0, 4)).toEqual(Uint32Array.of(0, 200, 1, 201));
});

test("stably groups interleaved dictionary selections with repeated rows and ties", () => {
    const sample = dictionaryColumn(Uint8Array.of(2, 0, 0, 2), [
        "a",
        "unused",
        "b",
    ]);
    const pos = Uint32Array.of(4, 3, 5, 4);
    // Each repeat visits b first, then a out of descending order.
    const selection = Uint32Array.from({ length: 400 }, (_, i) => i % 4);
    const block = { length: 4, columns: { sample, pos }, selection, file: {} };
    const collect = createCollect({
        groupby: ["sample"],
        sort: { field: "pos", order: "descending" },
    });
    const result = collect.run([{ key: null, blocks: [block] }], {}, {});
    expect(result.map((f) => f.key)).toEqual([["b"], ["a"]]);
    const [b, a] = result.map((f) => f.blocks[0]);
    expect(b.selection).toEqual(
        Uint32Array.from({ length: 200 }, (_, i) => (i % 2 ? 3 : 0))
    );
    expect(a.selection).toEqual(new Uint32Array(200).fill(2).fill(1, 100));
    expect(a.columns).toBe(block.columns);
    expect(b.file).toBe(block.file);
});

test("keeps the first logical group key before sorting signed zeros and equal dates", () => {
    const firstDate = new Date(0);
    const block = {
        length: 4,
        columns: {
            group: [0, new Date(0), -0, firstDate],
            rank: [1, 1, 2, 2],
        },
        selection: Uint32Array.of(2, 3, 2, 0, 1),
    };
    const collect = createCollect({
        groupby: ["group"],
        sort: { field: "rank" },
    });
    const [zeros, dates] = collect.run(
        [{ key: null, blocks: [block] }],
        {},
        {}
    );

    expect(zeros.key[0]).toBe(-0);
    expect(zeros.blocks[0].selection).toEqual(Uint32Array.of(0, 2, 2));
    expect(dates.key[0]).toBe(firstDate);
    expect(dates.blocks[0].selection).toEqual(Uint32Array.of(1, 3));
});

test("groups in tuple encounter order and sorts descending across files without copying the source columns", () => {
    const a = packRows(
        [
            { group: "one", part: "x", rank: 2 },
            { group: "two", part: "z", rank: 3 },
            { group: "two", part: "z", rank: 2 },
        ],
        "A"
    );
    const b = packRows(
        [
            { group: "one", part: "x", rank: 3 },
            { group: "one", part: "x", rank: 1 },
            { group: "one", part: "y", rank: 4 },
            { group: "two", part: "z", rank: 2 },
        ],
        "B"
    );
    const collect = createCollect({
        groupby: ["group", "part"],
        sort: { field: "rank", order: "descending" },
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
    ).toEqual([3, 2, 1, 3, 2, 2, 4]);
    expect(result[0].blocks.map(({ file }) => file)).toEqual(["B", "A", "B"]);
    // The already ordered group keeps its tie order across files.
    expect(result[1].blocks.map(({ file }) => file)).toEqual(["A", "B"]);
    expect(result[0].blocks[0].columns).toBe(b.columns);
});

test.each([1, 2])(
    "keeps repeated selections in one ordered run across %i block references",
    (copies) => {
        const block = {
            ...packRows(
                [
                    { group: "A", rank: 1 },
                    { group: "A", rank: 2 },
                ],
                "A"
            ),
            selection: Uint32Array.of(1, 0, 1),
        };
        const input = Array.from({ length: copies }, (_, i) => ({
            key: [i],
            blocks: [block],
        }));
        const collect = createCollect({
            groupby: ["group"],
            sort: { field: "rank" },
        });
        const output = collect.run(input, {}, {});

        expect(output[0].blocks).toHaveLength(1);
        expect(output[0].blocks[0]).toMatchObject({
            file: "A",
            selection:
                copies === 1
                    ? Uint32Array.of(0, 1, 1)
                    : Uint32Array.of(0, 0, 1, 1, 1, 1),
        });
        expect(output[0].blocks[0].columns).toBe(block.columns);
        expect(block.selection).toEqual(Uint32Array.of(1, 0, 1));
    }
);

test("reuses certified facet order across filtering and checks the sort on each publication", () => {
    const coverage = createCategoricalCoverage({
        start: "start",
        end: "end",
        category: "state",
    });
    const graph = new Graph();
    const source = graph.source("input");
    const filtered = graph.transform(
        source,
        createFilter({ expr: "datum.count > 0" }, compileExpression)
    );
    const rewritten = graph.transform(
        filtered,
        createFormula({ expr: "-datum.start", as: "start" }, compileExpression)
    );
    const sort = createCollect({ sort: { field: "start" } });
    const before = graph.collect(filtered, "before sort");
    const sorted = graph.collect(graph.transform(filtered, sort), "sorted");
    const changed = graph.collect(graph.transform(rewritten, sort), "changed");
    const input = coverage.run(
        [
            {
                key: null,
                blocks: [
                    packRows([
                        { start: 1, end: 2, state: "A" },
                        { start: 3, end: 4, state: "B" },
                    ]),
                ],
            },
        ],
        {},
        {}
    );
    graph.settle({
        sources: new Map([[source, { status: "ready", table: input }]]),
    });
    /** @param {symbol} handle */
    const read = (handle) => {
        const publication = graph.read(handle);
        if (publication.status !== "ready") throw new Error("Expected rows.");
        return publication.snapshot;
    };
    const first = read(sorted);
    expect(first.facets[0]).toBe(read(before).facets[0]);
    expect(read(changed).readRow(0).start).toBe(-3);

    /** @type {import("../table.js").Table} */
    const replacement = [
        {
            key: null,
            blocks: [
                packRows([
                    { start: 8, count: 1 },
                    { start: 5, count: 1 },
                ]),
            ],
        },
    ];
    graph.settle({
        sources: new Map([[source, { status: "ready", table: replacement }]]),
    });
    expect(read(sorted).readRow(0).start).toBe(5);
    expect(first.readRow(0).start).toBe(1);
});

test("checks constant sort keys across blocks and keeps the remaining key direction", () => {
    const sort = createCollect({
        sort: { field: ["chrom", "start"], order: ["ascending", "descending"] },
    });
    const block = (
        /** @type {string} */ chrom,
        /** @type {number} */ start
    ) => ({
        length: 1,
        columns: {
            chrom: dictionaryColumn(Uint8Array.of(0), [chrom]),
            start: Uint32Array.of(start),
        },
    });
    const a = block("chr1", 1);
    const b = block("chr1", 3);
    const c = block("chr2", 5);
    const [same, mixed] = sort.run(
        [
            { key: ["same"], blocks: [a, b] },
            { key: ["mixed"], blocks: [c, a, b] },
        ],
        {},
        {}
    );
    expect(
        Array.from(materializeRows(same.blocks), (row) => row.start)
    ).toEqual([3, 1]);
    expect(
        Array.from(materializeRows(mixed.blocks), (row) => row.start)
    ).toEqual([3, 1, 5]);
});

test("retains lexical comparison after constant leading fields", () => {
    const block = packRows([
        { a: 1, b: "x", key: "2" },
        { a: 1, b: "x", key: "10" },
    ]);
    const sort = createCollect({
        sort: { field: ["a", "b", "key"], order: "descending" },
    });
    const [result] = sort.run([{ key: null, blocks: [block] }], {}, {});
    expect(
        Array.from(materializeRows(result.blocks), (row) => row.key)
    ).toEqual(["10", "2"]);
});

test("sorts repeated rows stably without modifying the input selection", () => {
    const selection = Uint32Array.of(3, 1, 2, 3, 0);
    const block = {
        length: 4,
        columns: { pos: Uint32Array.of(4, 8, 2, 2) },
        selection,
    };
    const sort = createCollect({ sort: { field: "pos" } });
    const [result] = sort.run([{ key: null, blocks: [block] }], {}, {});

    expect(result.blocks[0].selection).toEqual(Uint32Array.of(3, 2, 3, 0, 1));
    expect(selection).toEqual(Uint32Array.of(3, 1, 2, 3, 0));
});

test("sorts selected array keys stably alongside unsigned typed keys", () => {
    const selection = Uint32Array.from({ length: 100 }, (_, i) => i % 2);
    const a = {
        length: 3,
        columns: { key: [0xffffffff, 0, -1], id: ["a", "b", "c"] },
        selection,
    };
    markDenseColumn(a.columns.key);
    const b = {
        length: 1,
        columns: { key: Uint32Array.of(0xffffffff), id: ["d"] },
    };
    const c = {
        length: 2,
        columns: { key: Float64Array.of(0, 7), id: ["e", "f"] },
    };
    const sort = createCollect({ sort: { field: "key", order: "descending" } });
    const [result] = sort.run([{ key: null, blocks: [a, b, c] }], {}, {});
    expect(
        Array.from(materializeRows(result.blocks), (row) => row.id).join("")
    ).toBe("a".repeat(50) + "df" + "b".repeat(50) + "e");
    expect(sort.run([result], {}, {})[0]).toBe(result);
});

test.each(/** @type {const} */ (["ascending", "descending"]))(
    "sorts selected Float32 keys in %s order with stable signed zeros",
    (order) => {
        // Arrow columns can start at a nonzero byte offset. Skip the NaN.
        const key = Float32Array.of(99, 0, -1.25, -0, 1.5, NaN).subarray(1);
        const blocks = [
            {
                length: key.length,
                columns: { key },
                selection: Uint32Array.from({ length: 100 }, (_, i) => i % 4),
            },
            { length: 3, columns: { key: Float32Array.of(-2.5, -0, 0.25) } },
        ];
        const expected = Array.from(materializeRows(blocks), (row) =>
            Number(row.key)
        ).sort((a, b) => (order === "ascending" ? a - b : b - a));
        const sort = createCollect({ sort: { field: "key", order } });
        const [result] = sort.run([{ key: null, blocks }], {}, {});

        expect(
            Array.from(materializeRows(result.blocks), (row) => row.key)
        ).toEqual(expected);
        expect(sort.run([result], {}, {})[0]).toBe(result);
    }
);

test.each(/** @type {const} */ (["ascending", "descending"]))(
    "sorts text %s with or without a constant leading key",
    (order) => {
        const block = packRows(
            ["B", "2", "A", "10", "A"].map((g, id) => ({ g, t: 1, id }))
        );
        const expected =
            order === "ascending" ? [3, 1, 2, 4, 0] : [0, 2, 4, 1, 3];
        /** @type {import("../table.js").Table} */
        const table = [{ key: null, blocks: [block] }];
        for (const sort of [
            { field: "g", order },
            { field: ["g"], order },
            { field: ["t", "g"], order: [order, order] },
        ]) {
            const [result] = createCollect({ sort }).run(table, {}, {});
            expect(
                Array.from(materializeRows(result.blocks), (row) => row.id)
            ).toEqual(expected);
        }
    }
);

test.each(/** @type {const} */ (["ascending", "descending"]))(
    "sorts dictionary strings %s with stable aliases, nulls and repeated rows",
    (order) => {
        // Rows 0 and 2 have equal labels through different codes. Row 4 is invalid.
        const key = dictionaryColumn(
            Uint8Array.of(0, 1, 2, 3, 255, 1),
            ["2", "10", "2", null],
            Uint8Array.of(0b101111)
        );
        const file = {};
        const block = {
            length: 6,
            columns: { key },
            selection: Uint32Array.of(4, 2, 5, 0, 3, 2),
            file,
        };
        const [result] = createCollect({ sort: { field: "key", order } }).run(
            [{ key: null, blocks: [block] }],
            {},
            {}
        );
        const [sorted] = result.blocks;
        expect(Array.from(sorted.selection)).toEqual(
            order === "ascending" ? [4, 3, 5, 2, 0, 2] : [2, 0, 2, 5, 4, 3]
        );
        expect(sorted.columns.key).toBe(key);
        expect(sorted.file).toBe(file);
    }
);

test("preserves ties between numeric and text dictionary labels", () => {
    // Separate buckets for 2 and "2" would reorder the middle pair.
    const key = dictionaryColumn(Uint8Array.of(0, 1, 0, 2), [2, "2", 1]);
    const block = { length: 4, columns: { key } };
    const [result] = createCollect({ sort: { field: "key" } }).run(
        [{ key: null, blocks: [block] }],
        {},
        {}
    );
    expect(
        Array.from(materializeRows(result.blocks), (row) => row.key)
    ).toEqual([1, 2, "2", 2]);
});

test("checks each group for non-numeric keys even after an inversion", () => {
    const block = packRows(
        [2, "2", 1, "10", null, "3", -1].map((key, i) => ({ key, g: i % 2 }))
    );
    const result = createCollect({
        groupby: ["g"],
        sort: { field: "key" },
    }).run([{ key: null, blocks: [block] }], {}, {});
    expect(
        result.map((f) =>
            Array.from(materializeRows(f.blocks), (row) => row.key)
        )
    ).toEqual([
        [null, -1, 1, 2],
        ["10", "2", "3"],
    ]);
});

test("orders mixed typed columns and Float32 NaNs like multi-key sorts", () => {
    const sort = createCollect({ sort: { field: "key" } });
    const first = new Float32Array(100).fill(1.25);
    for (const last of [Uint32Array.of(2), Float32Array.of(NaN, -1)]) {
        const blocks = [first, last].map((key) => ({
            length: key.length,
            columns: { key },
        }));
        const [result] = sort.run([{ key: null, blocks }], {}, {});
        expect(
            Array.from(materializeRows(result.blocks), (row) => row.key)
        ).toEqual([...first, ...last].sort(ascending));
    }
});

test("preserves out-of-range keys and reports holes in sort columns", () => {
    const sort = createCollect({ sort: { field: "key" } });
    const run = (/** @type {number[] | Float64Array} */ key) =>
        sort.run(
            [{ key: null, blocks: [{ length: key.length, columns: { key } }] }],
            {},
            {}
        );
    const key = [...new Array(100).fill(1), 2 ** 32, -1, 0.9, 0.1];
    markDenseColumn(key);
    for (const column of [key, new Float64Array(key)]) {
        const [result] = run(column);
        expect(
            Array.from(materializeRows(result.blocks), (row) => row.key)
        ).toEqual(key.toSorted((a, b) => a - b));
    }
    const sparse = new Array(100).fill(1);
    delete sparse[90];
    expect(() => run(sparse)).toThrow(/Invalid field "key"/);
});

test("sorts across chromosome resets and still applies regrouping and descending order", () => {
    const coverage = createCategoricalCoverage({
        start: "start",
        end: "end",
        chrom: "chrom",
        category: "state",
        as: ["state", "count", "total"],
    });
    const input = coverage.run(
        [
            {
                key: null,
                blocks: [
                    packRows([
                        { chrom: "a", start: 3, end: 4, state: "A" },
                        { chrom: "b", start: 1, end: 2, state: "B" },
                    ]),
                ],
            },
        ],
        {},
        {}
    );
    const ascending = createCollect({ sort: { field: "start" } });
    expect(snapshot(ascending.run(input, {}, {}), 1).readRow(0).start).toBe(1);

    const linear = createCategoricalCoverage({
        start: "start",
        end: "end",
        category: "state",
    }).run(ascending.run(input, {}, {}), {}, {});
    const descending = createCollect({
        sort: { field: "start", order: "descending" },
    });
    expect(snapshot(descending.run(linear, {}, {}), 1).readRow(0).start).toBe(
        3
    );
    const regroup = createCollect({
        groupby: ["category"],
        sort: { field: "start" },
    });
    expect(regroup.run(linear, {}, {}).map(({ key }) => key)).toEqual([
        ["B"],
        ["A"],
    ]);
});

test.each([
    {
        order: /** @type {const} */ ("ascending"),
        ids: ["b", "b", "e", "c", "a", "d"],
    },
    {
        order: /** @type {const} */ ("descending"),
        ids: ["a", "d", "c", "b", "b", "e"],
    },
])(
    "sorts unsigned keys in $order order, keeping ties and file provenance",
    ({ order, ids }) => {
        const a = {
            length: 3,
            file: "A",
            columns: {
                key: Uint32Array.of(2 ** 32 - 1, 0, 2 ** 31),
                id: ["a", "b", "c"],
            },
            selection: Uint32Array.of(1, 0, 1, 2),
        };
        const b = {
            length: 2,
            file: "B",
            columns: { key: Uint32Array.of(2 ** 32 - 1, 0), id: ["d", "e"] },
        };
        const collect = createCollect({ sort: { field: "key", order } });
        const result = collect.run([{ key: null, blocks: [a, b] }], {}, {});
        const output = snapshot(result, 1);
        expect(
            Array.from(
                { length: output.rowCount },
                (_, i) => output.readRow(i).id
            )
        ).toEqual(ids);
        expect(result[0].blocks.map(({ file }) => file)).toEqual([
            "A",
            "B",
            "A",
            "B",
        ]);
        for (const block of result[0].blocks) {
            expect(block.columns).toBe(
                block.file === "A" ? a.columns : b.columns
            );
        }
        expect(collect.run(result, {}, {})[0]).toBe(result[0]);
    }
);

test("coalesces sorted selections within each physical block", () => {
    const source = packRows([{ x: 0 }, { x: 1 }, { x: 2 }], "a");
    const blocks = [Uint32Array.of(0, 2), Uint32Array.of(1)].map(
        (selection) => ({ ...source, selection })
    );
    const sort = createCollect({ sort: { field: "x" } });
    const [result] = sort.run([{ key: null, blocks }], {}, {});
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0].columns).toBe(source.columns);
    expect(result.blocks[0].selection).toEqual(Uint32Array.of(0, 1, 2));

    // Sampling across tiles can split each tile into many small selections.
    // A downstream pileup allocates a source-sized lane array per output block.
    const other = packRows([{ x: 3 }], "a");
    const [mixed] = sort.run(
        [{ key: null, blocks: [blocks[0], other, blocks[1]] }],
        {},
        {}
    );
    expect(mixed.blocks).toHaveLength(1);
    expect(Array.from(materializeRows(mixed.blocks), (row) => row.x)).toEqual([
        0, 1, 2, 3,
    ]);

    const [split] = sort.run(
        [{ key: null, blocks: [blocks[0], { ...blocks[1], file: "b" }] }],
        {},
        {}
    );
    expect(split.blocks.map((block) => block.file)).toEqual(["a", "b", "a"]);
});

test("sorts positions within dictionary labels, preserving ties across aliases and nulls", () => {
    const chrom = dictionaryColumn(
        Uint8Array.of(0, 1, 2, 255, 3, 0, 1),
        ["B", "A", "B", null],
        Uint8Array.of(0b1110111)
    );
    const pos = Uint32Array.of(2, 0, 2, 4, 1, 1, 0xffffffff);
    // Repeat the selection to exercise the radix path on a small fixture.
    const input = Array(8).fill([4, 2, 1, 3, 0, 5, 6, 2]).flat();
    const selection = Uint32Array.from(input);
    const block = { length: 7, columns: { chrom, pos }, selection };
    const sort = createCollect({
        sort: { field: ["chrom", "pos"], order: ["ascending", "descending"] },
    });
    const [result] = sort.run([{ key: null, blocks: [block] }], {}, {});
    const expected = [[3], [4], [6], [1], [2, 0, 2], [5]].flatMap((rows) =>
        Array(8).fill(rows).flat()
    );
    expect(Array.from(result.blocks[0].selection)).toEqual(expected);
    expect(Array.from(selection)).toEqual(input);
});

test("sorts positions even when all dictionary codes share a label", () => {
    const chrom = dictionaryColumn(
        Uint8Array.from({ length: 64 }, (_, i) => i % 2),
        ["B", "B"]
    );
    const pos = Uint32Array.from({ length: 64 }, (_, i) => 63 - i);
    const block = { length: 64, columns: { chrom, pos } };
    const [result] = createCollect({
        sort: { field: ["chrom", "pos"], order: "descending" },
    }).run([{ key: null, blocks: [block] }], {}, {});
    expect(result.blocks[0].selection).toEqual(pos);
});

test("keeps descending chromosome runs with ascending positions that restart", () => {
    const chrom = dictionaryColumn(
        Uint8Array.from({ length: 64 }, (_, i) => i >> 5),
        ["B", "A"]
    );
    const pos = Uint32Array.from({ length: 64 }, (_, i) => i % 32);
    /** @type {import("../table.js").Facet} */
    const facet = {
        key: null,
        blocks: [{ length: 64, columns: { chrom, pos } }],
    };
    const sort = createCollect({
        sort: { field: ["chrom", "pos"], order: "descending" },
    });
    expect(sort.run([facet], {}, {})[0]).toBe(facet);
});
