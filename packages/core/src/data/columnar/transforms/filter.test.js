import { expect, test, vi } from "vitest";
import { compileExpression } from "../../../paramRuntime/expressionCompiler.js";
import { intervalSelection } from "../../../selection/index.js";
import { selectionFilterOptions } from "../../../selection/selection.js";
import { createCategoryFilter, createFilter } from "./filter.js";
import { packRows } from "../fromRows.js";
import { runRows } from "../tests/fixtures.js";
import { snapshot } from "../collector.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { structColumn } from "../nestedColumns.js";

test("keeps the edges of a rectangular brush and excludes NaN coordinates", () => {
    const block = {
        length: 7,
        columns: {
            x: Float32Array.of(0, 3, 2, NaN, 1, 1, 1),
            y: Float32Array.of(2, 1, 0, 1, NaN, 1, 3),
        },
    };
    const brush = intervalSelection({ x: [0, 2], y: [0, 2] });
    const interval = {
        type: /** @type {const} */ ("filter"),
        param: "brush",
        fields: { x: "x", x2: undefined, y: "y" },
    };
    const filter = createFilter(
        selectionFilterOptions(interval, brush),
        compileExpression
    );

    const [result] = filter.run(
        [{ key: null, blocks: [block] }],
        { brush },
        {}
    );
    expect(result.blocks[0].selection).toEqual(Uint32Array.of(0, 2, 5));
});

test("a positional brush distinguishes nested paths from escaped dots", () => {
    const brush = intervalSelection({ x: [5, 10] });
    const block = {
        length: 2,
        columns: {
            region: [{ start: 3 }, { start: 7 }],
            "region.start": Uint32Array.of(7, 3),
        },
    };
    function selected(/** @type {string} */ x) {
        const filter = createFilter(
            selectionFilterOptions(
                { type: "filter", param: "brush", fields: { x } },
                brush
            ),
            compileExpression
        );
        const [result] = filter.run(
            [{ key: null, blocks: [block] }],
            { brush },
            {}
        );
        return result.blocks[0].selection;
    }
    expect(selected("region.start")).toEqual(Uint32Array.of(1));
    expect(selected("region\\.start")).toEqual(Uint32Array.of(0));
});

test("a brush across zero excludes missing points and incomplete intervals", () => {
    const rows = [
        { start: null, end: 1 },
        { start: 0, end: null },
        { start: "", end: 1 },
        { start: -1, end: 0 },
    ];
    const brush = intervalSelection({ x: [0, 2] });
    for (const fields of [{ x: "start" }, { x: "start", x2: "end" }]) {
        const filter = createFilter(
            selectionFilterOptions(
                { type: "filter", param: "brush", fields },
                brush
            ),
            compileExpression
        );
        expect(runRows(filter, rows, { brush })).toEqual([
            rows[fields.x2 ? 3 : 1],
        ]);
    }
});

test("typed interval endpoints use overlap for a vertical brush", () => {
    const block = {
        length: 2,
        columns: { start: Float32Array.of(0, 10), end: Float32Array.of(5, 15) },
    };
    const brush = intervalSelection({ y: [4, 8] });
    const options = selectionFilterOptions(
        { type: "filter", param: "brush", fields: { y: "start", y2: "end" } },
        brush
    );
    const filter = createFilter(options, compileExpression);
    const [result] = filter.run(
        [{ key: null, blocks: [block] }],
        { brush },
        {}
    );
    expect(result.blocks[0].selection).toEqual(Uint32Array.of(0));
});

test("filters selected dictionary and plain columns in logical order", () => {
    const block = {
        length: 4,
        file: "values",
        columns: {
            label: dictionaryColumn(Uint8Array.of(0, 1, 0, 2), ["a", "b", "a"]),
            value: Float64Array.of(0, 8, 2, 5),
        },
        selection: Uint32Array.of(3, 1, 0, 2, 3),
    };
    const filter = createFilter(
        {
            expr: "datum.label == 'a' && isValid(datum.value) && datum.value >= cutoff",
        },
        (expr) => ({
            ...compileExpression(expr),
            createEvaluator() {
                throw new Error("Expected the compiled block loop.");
            },
        })
    );
    const output = filter.run(
        [{ key: null, blocks: [block] }],
        { cutoff: 2 },
        {}
    );
    expect(output[0].blocks[0]).toMatchObject({
        selection: Uint32Array.of(3, 2, 3),
        file: "values",
    });
    expect(output[0].blocks[0].columns).toBe(block.columns);
    expect(snapshot(output, 1).readRow(0)).toEqual({ label: "a", value: 5 });
});

test("rebinds compound filters across different dictionaries and plain columns", () => {
    const codes = Uint8Array.of(0, 1, 0, 1);
    const label = dictionaryColumn(codes, ["a", "b"]);
    const kind = dictionaryColumn(Uint8Array.of(0, 0, 1, 0), ["x", "y"]);
    // The same number of dictionaries can refer to different fields.
    const blocks = [
        { label, kind: ["x", "x", "y", "x"] },
        { label: ["a", "b", "a", "b"], kind },
        { label, kind },
        {
            label: dictionaryColumn(codes, ["b", "a"]),
            kind: ["x", "x", "y", "x"],
        },
    ].map((columns) => ({ length: 4, columns }));
    const filter = createFilter(
        { expr: "target === datum.label || datum.kind == 'y'" },
        compileExpression
    );
    const run = (/** @type {string} */ target) =>
        filter
            .run([{ key: null, blocks }], { target }, {})[0]
            .blocks.map((block) => block.selection);

    const even = Uint32Array.of(0, 2);
    const oddOrY = Uint32Array.of(1, 2, 3);
    expect(run("a")).toEqual([even, even, even, oddOrY]);
    expect(run("b")).toEqual([oddOrY, oddOrY, oddOrY, even]);
});

test("compares each sample label once alongside a numeric bin condition", () => {
    const readLabel = vi.fn(() => "a");
    const labels = ["a", "b"];
    Object.defineProperty(labels, 0, { get: readLabel });
    const block = {
        length: 4,
        columns: {
            sample: dictionaryColumn(Uint8Array.of(0, 0, 1, 0), labels),
            bin0: dictionaryColumn(Uint8Array.of(0, 1, 1, 1), [0, 10]),
        },
    };
    const filter = createFilter(
        { expr: "datum.sample === keep && datum.bin0 >= 10" },
        compileExpression
    );
    const result = filter.run(
        [{ key: null, blocks: [block] }],
        { keep: "a" },
        {}
    );
    expect(result[0].blocks[0].selection).toEqual(Uint32Array.of(1, 3));
    expect(readLabel).toHaveBeenCalledOnce();
});

test("rechecks loose comparison operands when a parameter changes type", () => {
    const block = {
        length: 5,
        columns: {
            label: dictionaryColumn(Uint8Array.of(0, 1, 2, 0, 0), [
                "1",
                "01",
                "2",
            ]),
            active: [true, true, true, true, false],
        },
    };
    const filter = createFilter(
        { expr: "datum.active && target != datum.label" },
        compileExpression
    );
    const run = (/** @type {unknown} */ target) =>
        filter.run([{ key: null, blocks: [block] }], { target }, {})[0]
            .blocks[0].selection;

    expect(run(1)).toEqual(Uint32Array.of(2));
    // Object coercion must run for each active row, including repeated labels.
    const valueOf = vi.fn(() => 1);
    expect(run({ valueOf })).toEqual(Uint32Array.of(2));
    expect(valueOf).toHaveBeenCalledTimes(4);
    expect(run("1")).toEqual(Uint32Array.of(1, 2));
});

test("short-circuits row expressions after a dictionary comparison", () => {
    const block = {
        length: 3,
        columns: {
            label: dictionaryColumn(Uint8Array.of(0, 1, 1), ["a", "b"]),
            detail: [null, "", "ok"],
        },
    };
    const filter = createFilter(
        { expr: "datum.label === target || length(datum.detail) > 0" },
        compileExpression
    );
    const run = (/** @type {string} */ target) =>
        filter.run([{ key: null, blocks: [block] }], { target }, {});

    expect(run("a")[0].blocks[0].selection).toEqual(Uint32Array.of(0, 2));
    expect(() => run("b")).toThrow(/null/);
});

test("compares labels across dictionary codes, validity, and parameter replays", () => {
    const column = dictionaryColumn(
        Uint8Array.of(0, 1, 2, 0, 3),
        ["a", "b", "a", null],
        Uint8Array.of(0b10111)
    );
    const block = {
        length: column.length,
        columns: { label: column },
        selection: Uint32Array.of(2, 4, 3, 0, 1, 2),
    };
    const filter = createFilter(
        { expr: "selected !== datum.label" },
        compileExpression
    );
    const run = (/** @type {string | null} */ selected) =>
        filter.run([{ key: null, blocks: [block] }], { selected }, {})[0]
            .blocks[0];

    expect(run("a").selection).toEqual(Uint32Array.of(4, 3, 1));
    expect(run(null).selection).toEqual(Uint32Array.of(2, 0, 1, 2));
    expect(run("absent")).toBe(block);
});

test("reports an earlier row evaluation error before a later missing field", () => {
    const block = packRows([
        { attributes: null, limit: 1 },
        { attributes: { score: 2 } },
    ]);
    const filter = createFilter(
        { expr: "datum.attributes.score > datum.limit" },
        compileExpression
    );

    expect(() => filter.run([{ key: null, blocks: [block] }], {}, {})).toThrow(
        "Cannot read properties of null (reading 'score')"
    );
});

test("observes short circuits and the identity of a nested value within a row", () => {
    const block = {
        length: 3,
        columns: {
            attributes: structColumn(3, { score: [2, 0, 5] }, [
                true,
                null,
                true,
            ]),
        },
    };
    const filter = createFilter(
        {
            expr: "datum.attributes != null && datum.attributes === datum.attributes && datum.attributes.score > 2",
        },
        compileExpression
    );

    const output = snapshot(
        filter.run([{ key: null, blocks: [block] }], {}, {}),
        1
    );
    expect(output.rowCount).toBe(1);
    expect(output.readRow(0)).toEqual({ attributes: { score: 5 } });
});

test("category filters handle dictionary aliases, nulls, and typed plain values", () => {
    const encoded = {
        length: 5,
        columns: {
            label: dictionaryColumn(
                Uint8Array.of(0, 1, 2, 0, 3),
                ["A", "B", "A", null],
                Uint8Array.of(0b10111)
            ),
        },
        selection: Uint32Array.of(3, 2, 1, 0, 4, 2),
    };
    const plain = {
        ...packRows([
            { label: 1 },
            { label: "1" },
            { label: "A" },
            { label: null },
        ]),
        selection: Uint32Array.of(3, 0, 1, 2),
    };
    /** @type {import("../table.js").Table} */
    const table = [{ key: null, blocks: [encoded, plain] }];
    const filter = createCategoryFilter("picked", ["label"], false);
    const selection = {
        type: "categories",
        component: "color",
        values: new Set(["A", 1]),
    };
    const [facet] = filter.run(table, { picked: selection }, {});

    expect(facet.blocks.map((block) => block.selection)).toEqual([
        Uint32Array.of(2, 0, 2),
        Uint32Array.of(0, 2),
    ]);
    const empty = filter.run(
        table,
        { picked: { ...selection, values: new Set() } },
        {}
    );
    expect(snapshot(empty, 1).rowCount).toBe(0);

    // A sliced block can expose fewer logical rows than dictionary entries.
    const sparse = { ...encoded, selection: Uint32Array.of(2) };
    const membership = vi.spyOn(selection.values, "has");
    const [narrow] = filter.run(
        [{ key: null, blocks: [sparse] }],
        { picked: selection },
        {}
    );
    expect(narrow.blocks[0]).toBe(sparse);
    expect(membership).toHaveBeenCalledTimes(1);
});
