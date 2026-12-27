import { expect, onTestFinished, test, vi } from "vitest";
import { compileExpression } from "../../../paramRuntime/expressionCompiler.js";
import { createBin } from "./bin.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { createCollect } from "./collect.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";
import { materializeRows } from "../block.js";
import { getDictionaryColumn } from "../fields.js";
import { createHeadlessEngine } from "../../../view/testUtils.js";
import { getTopLevelSpecView } from "../../../view/viewFactory.js";
import ColumnarReadout from "../../columnarReadout.js";

test("bounds edge storage when sorted files alternate on every row", () => {
    const blocks = [0, 1].map((file) => ({
        file,
        length: 256,
        columns: {
            x: Uint32Array.from({ length: 256 }, (_, i) => 2 * i + file),
        },
    }));
    const sorted = createCollect({ sort: { field: "x" } }).run(
        [{ key: null, blocks }],
        {},
        {}
    );
    const bin = createBin({ field: "x", step: 10 });
    const [result] = bin.run(sorted, {}, {});
    const slots = result.blocks.reduce(
        (sum, { columns }) => sum + columns.bin0.length + columns.bin1.length,
        0
    );
    const rows = Array.from(materializeRows(result.blocks));
    expect(slots).toBeLessThanOrEqual(1024);
    expect(result.blocks.map((b) => b.file)).toEqual(rows.map((_, x) => x % 2));
    expect(rows).toEqual(
        Array.from({ length: 512 }, (_, x) => {
            const bin0 = x - (x % 10);
            return { x, bin0, bin1: bin0 + 10 };
        })
    );
});

test("compaction cannot substitute the first label for a missing bin input", () => {
    const block = {
        length: 4,
        selection: Uint32Array.of(3),
        columns: { x: dictionaryColumn(Uint8Array.of(0), [19]) },
    };
    const bin = createBin({ field: "x", step: 10 });
    expect(() => bin.run([{ key: null, blocks: [block] }], {}, {})).toThrow(
        'Invalid field "x"'
    );
});

test("infers bins from selected rows across blocks, separately for each facet", () => {
    const first = {
        ...packRows([{ "a.b": 100 }, { "a.b": 1.2 }, { "a.b": 2.7 }], "first"),
        selection: Uint32Array.of(2, 1, 2),
    };
    const input = [
        {
            key: ["low"],
            blocks: [first, packRows([{ "a.b": 5 }], "second")],
        },
        { key: ["high"], blocks: [packRows([{ "a.b": 33 }, { "a.b": 47 }])] },
    ];
    const bin = createBin({ field: "a\\.b", maxbins: 2 });
    const output = bin.run(input, {}, {});
    expect(
        Array.from(
            materializeRows(output.flatMap(({ blocks }) => blocks)),
            ({ bin0, bin1 }) => [bin0, bin1]
        )
    ).toEqual([
        [2, 4],
        [0, 2],
        [2, 4],
        [4, 6],
        [30, 40],
        [40, 50],
    ]);
    const binned = output[0].blocks[0];
    expect(binned.file).toBe("first");
    expect(binned.selection).toBe(first.selection);
    expect(binned.columns["a.b"]).toBe(first.columns["a.b"]);
});

test("assigns values immediately on either side of a fractional edge", () => {
    // Include the adjacent floating-point values below 0.3 and above 0.4.
    const cases = [
        [-0.5, null, null],
        [-0.3, -0.3, -0.2],
        [-0.2, -0.2, -0.1],
        [-0, 0, 0.1],
        [0, 0, 0.1],
        [0.2, 0.2, 0.3],
        [0.29999999999999993, 0.2, 0.3],
        [0.3, 0.3, 0.4],
        [0.4, 0.3, 0.4],
        [0.4000000000000001, null, null],
        [null, null, null],
        [NaN, null, null],
        ["0.1", null, null],
    ];
    const bin = createBin({ field: "value", extent: [-0.3, 0.4], step: 0.1 });
    const output = bin.run(
        [
            {
                key: null,
                blocks: [packRows(cases.map(([value]) => ({ value })))],
            },
        ],
        {},
        {}
    );
    expect(Array.from(materializeRows(output[0].blocks))).toEqual(
        cases.map(([value, bin0, bin1]) => ({ value, bin0, bin1 }))
    );
    const [block] = output[0].blocks;
    const lower = getDictionaryColumn(block, "bin0");
    const upper = getDictionaryColumn(block, "bin1");
    expect(lower.codes).toBe(upper.codes);
});

test("keeps a wide bin grid in ordinary columns", () => {
    const bin = createBin({ field: "value", extent: [0, 300], step: 1 });
    const rows = Array.from({ length: 300 }, (_, value) => ({ value }));
    const [facet] = bin.run([{ key: null, blocks: [packRows(rows)] }], {}, {});
    expect(Array.isArray(facet.blocks[0].columns.bin0)).toBe(true);
    expect(snapshot([facet], 1).readRow(299).bin1).toBe(300);
});

test("re-bins published rows when the grid parameters change", async () => {
    const fetchData = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async () =>
            Response.json([1, 3, 7, 9].map((value) => ({ value })))
        );
    onTestFinished(() => fetchData.mockRestore());

    const { view } = await createHeadlessEngine({
        data: { url: "https://example.test/values.json" },
        params: [
            { name: "bounds", value: [0, 10] },
            { name: "binCount", value: 2 },
            { name: "binWidth", value: null },
        ],
        transform: [
            {
                type: "bin",
                field: "value",
                extent: { expr: "domain('x')" },
                step: { expr: "binWidth === null ? undefined : binWidth" },
                maxbins: { expr: "binCount" },
            },
            { type: "filter", expr: "isValid(datum.bin0)" },
        ],
        mark: "point",
        encoding: {
            x: {
                field: "value",
                type: "quantitative",
                scale: { domain: { expr: "bounds" }, nice: false, zero: false },
            },
        },
    });
    onTestFinished(() => view.disposeSubtree());
    const unit = getTopLevelSpecView(view);
    const readEdges = () =>
        Array.from(unit.getDataReadout().getData(), ({ bin0, bin1 }) => [
            bin0,
            bin1,
        ]);

    expect(readEdges()).toEqual([
        [0, 5],
        [0, 5],
        [5, 10],
        [5, 10],
    ]);

    view.paramRuntime.setValue("binCount", 5);
    await view.paramRuntime.whenPropagated();
    expect(readEdges()).toEqual([
        [0, 2],
        [2, 4],
        [6, 8],
        [8, 10],
    ]);

    view.paramRuntime.setValue("binWidth", 4);
    await view.paramRuntime.whenPropagated();
    expect(readEdges()).toEqual([
        [0, 4],
        [0, 4],
        [4, 8],
        [8, 12],
    ]);

    view.paramRuntime.setValue("bounds", [4, 8]);
    await view.paramRuntime.whenPropagated();
    expect(readEdges()).toEqual([[4, 8]]);

    view.paramRuntime.setValue("bounds", [0, 10]);
    await view.paramRuntime.whenPropagated();
    expect(readEdges()).toEqual([
        [0, 4],
        [0, 4],
        [4, 8],
        [8, 12],
    ]);
    expect(fetchData).toHaveBeenCalledTimes(1);
});

test.each([
    ["extent", [1, 0]],
    ["step", 0],
    ["maxbins", 1.5],
])("validates the resolved %s", (option, value) => {
    const bin = createBin(
        { field: "value", [option]: { expr: "optionValue" } },
        compileExpression
    );
    expect(() => bin.run([], { optionValue: value }, {})).toThrow(
        `Bin "${option}"`
    );
});

test("reads coded bin edges in filters, formulas and quantitative scales", async () => {
    const { view } = await createHeadlessEngine({
        data: {
            values: [-0.5, 0.05, 0.15, 0.35, 0.4, null].map((value) => ({
                value,
            })),
        },
        transform: [
            { type: "bin", field: "value", extent: [0, 0.4], step: 0.1 },
            { type: "filter", expr: "isValid(datum.bin0)" },
            { type: "formula", expr: "datum.bin1 + 1", as: "offset" },
        ],
        mark: "rect",
        encoding: {
            x: { field: "bin0", type: "quantitative" },
            x2: { field: "bin1" },
        },
    });
    try {
        const unit = getTopLevelSpecView(view);
        const readout = unit.getDataReadout();
        if (!(readout instanceof ColumnarReadout))
            throw new Error("Missing readout");
        const [block] = readout.snapshot.facets[0].blocks;
        expect(getDictionaryColumn(block, "bin0")).toBeDefined();
        expect(readout.snapshot.readRow(0).offset).toBeCloseTo(1.1);
        expect(readout.getItemCount()).toBe(4);
        expect(
            Array.from(unit.getScaleResolution("x").getDataDomain())
        ).toEqual([0, 0.4]);
    } finally {
        view.disposeSubtree();
    }
});

test("infers distinct edges for a narrow extent far from zero", () => {
    const min = 1e12;
    const max = min + 0.001;
    const middle = min + 0.0005;
    const bin = createBin({ field: "value" });
    const output = bin.run(
        [{ key: null, blocks: [packRows([{ value: min }, { value: max }])] }],
        {},
        {}
    );
    expect(Array.from(materializeRows(output[0].blocks))).toEqual([
        { value: min, bin0: min, bin1: middle },
        { value: max, bin0: middle, bin1: max },
    ]);
});

test("keeps a bin for a constant input and writes null when no extent can be inferred", () => {
    const bin = createBin({ field: "value", step: 2, as: ["start", "end"] });
    const output = bin.run(
        [
            { key: ["constant"], blocks: [packRows([{ value: 4 }])] },
            { key: ["invalid"], blocks: [packRows([{ value: Infinity }])] },
            { key: ["empty"], blocks: [] },
        ],
        {},
        {}
    );
    const result = snapshot(output, 1);
    expect(result.readRow(0)).toEqual({ value: 4, start: 4, end: 6 });
    expect(result.readRow(1)).toEqual({
        value: Infinity,
        start: null,
        end: null,
    });
});
