import { expect, test } from "vitest";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import { packRows } from "../fromRows.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { createPackLegendLabels } from "./packLegendLabels.js";
import { createWindow } from "./window.js";

test("lays out and numbers the whole facet while preserving file metadata", () => {
    const pack = createPackLegendLabels({
        type: "packLegendLabels",
        labelWidth: "width",
    });
    const first = {
        ...packRows([{ width: 99 }, { width: 10, label: "A" }], "first"),
        selection: Uint32Array.of(1),
    };
    const second = {
        ...packRows([{ width: 15, label: "B" }, { width: 20 }], "second"),
        selection: Uint32Array.of(1, 1, 0),
    };
    const layout = pack.run([{ key: null, blocks: [first, second] }], {}, {});
    expect(layout[0].blocks[0].columns.row).toBeInstanceOf(Float64Array);

    expect(layout[0].blocks.map(({ file }) => file)).toEqual([
        "first",
        "second",
    ]);
    const rowNumbers = createWindow({ type: "window", ops: ["row_number"] });
    const rows = readRows(rowNumbers.run(layout, {}, {}));
    expect(rows).toMatchObject([
        { label: "A", row: 0, row_number: 1, entryWidth: 30 },
        { row: 1, row_number: 2 },
        { row: 2, row_number: 3 },
        { label: "B", row: 3, row_number: 4 },
    ]);
    expect(rows[1]).not.toHaveProperty("label");
});

test("stacks vertical legend entries using max column width", () => {
    const operator = createPackLegendLabels({
        type: "packLegendLabels",
        labelWidth: "_labelWidth",
        direction: "vertical",
        symbolSize: 100,
        symbolStrokeWidth: 0,
        labelOffset: 4,
        fontSize: 12,
        rowPadding: 2,
    });

    const data = runRows(operator, [
        { label: "USA", _labelWidth: 18, _legendIndex: 0 },
        { label: "Europe", _labelWidth: 36, _legendIndex: 1 },
    ]);

    expect(data.map((datum) => datum.row)).toEqual([0, 1]);
    expect(data.map((datum) => datum.column)).toEqual([0, 0]);
    expect(data.map((datum) => datum.entryX)).toEqual([5, 5]);
    expect(data.map((datum) => datum.entryY)).toEqual([0, 14]);
    expect(data.map((datum) => datum.entryWidth)).toEqual([50, 50]);
    expect(data.map((datum) => datum.labelX)).toEqual([14, 14]);
    expect(data.map((datum) => datum.labelY)).toEqual([6, 20]);
});

test("packs horizontal legend entries by measured label width", () => {
    const operator = createPackLegendLabels({
        type: "packLegendLabels",
        labelWidth: "_labelWidth",
        direction: "horizontal",
        symbolSize: 100,
        symbolStrokeWidth: 0,
        labelOffset: 4,
        fontSize: 12,
        columnPadding: 10,
    });

    const data = runRows(operator, [
        { label: "A", _labelWidth: 6, _legendIndex: 0 },
        { label: "Long", _labelWidth: 24, _legendIndex: 1 },
        { label: "BB", _labelWidth: 12, _legendIndex: 2 },
    ]);

    expect(data.map((datum) => datum.entryX)).toEqual([5, 35, 83]);
    expect(data.map((datum) => datum.entryWidth)).toEqual([20, 38, 26]);
    expect(data.map((datum) => datum.labelX)).toEqual([14, 44, 92]);
    expect(data.map((datum) => datum.labelY)).toEqual([6, 6, 6]);
});

test("uses per-entry symbol sizes for row height", () => {
    const operator = createPackLegendLabels({
        type: "packLegendLabels",
        labelWidth: "_labelWidth",
        direction: "vertical",
        symbolSize: "_symbolSize",
        symbolStrokeWidth: 0,
        labelOffset: 4,
        fontSize: 10,
        rowPadding: 2,
    });

    const data = runRows(operator, [
        { label: "small", _labelWidth: 30, _symbolSize: 25 },
        { label: "large", _labelWidth: 30, _symbolSize: 400 },
    ]);

    expect(data.map((datum) => datum.entryHeight)).toEqual([10, 20]);
    expect(data.map((datum) => datum.entryY)).toEqual([0, 12]);
    expect(data.map((datum) => datum.entryX)).toEqual([10, 10]);
    expect(data.map((datum) => datum.labelX)).toEqual([24, 24]);
});

test("applies entry offsets", () => {
    const operator = createPackLegendLabels({
        type: "packLegendLabels",
        labelWidth: "_labelWidth",
        symbolSize: 100,
        labelOffset: 4,
        fontSize: 12,
        xOffset: 3,
        yOffset: 20,
        yExtent: 80,
    });

    const data = runRows(operator, [
        { label: "USA", _labelWidth: 18, _legendIndex: 0 },
    ]);

    expect(data[0]).toMatchObject({
        entryX: 8,
        entryY: 20,
        labelX: 17,
        labelY: 26,
        entryY2: 60,
        labelY2: 54,
    });
});

test("applies symbol offset without moving labels", () => {
    const operator = createPackLegendLabels({
        type: "packLegendLabels",
        labelWidth: "_labelWidth",
        symbolSize: 100,
        labelOffset: 4,
        fontSize: 12,
        symbolOffset: 3,
    });

    const data = runRows(operator, [
        { label: "USA", _labelWidth: 18, _legendIndex: 0 },
    ]);

    expect(data[0]).toMatchObject({
        symbolX: 3,
        symbolX2: 13,
        entryX: 8,
        labelX: 14,
    });
});

test("updates reversed positions when the expression-backed extent changes", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{ label: "USA", labelWidth: 18 }] },
        params: [{ name: "extent", value: 80 }],
        transform: [
            {
                type: "packLegendLabels",
                labelWidth: "labelWidth",
                fontSize: 12,
                yOffset: 20,
                yExtent: { expr: "extent" },
            },
        ],
        mark: "point",
    });
    const first = () =>
        view.getDataReadout().getData()[Symbol.iterator]().next().value;
    expect(first()).toMatchObject({ entryY2: 60, labelY2: 54 });

    view.paramRuntime.setValue("extent", 120);
    await view.paramRuntime.whenPropagated();
    expect(first()).toMatchObject({ entryY2: 100, labelY2: 94 });
});
