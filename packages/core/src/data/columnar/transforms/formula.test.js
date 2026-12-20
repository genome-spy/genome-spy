import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import { expect, test, vi } from "vitest";
import { compileExpression } from "../../../paramRuntime/expressionCompiler.js";
import { createFormula } from "./formula.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";
import { Graph } from "../graph.js";
import { bindField, getDictionaryColumn, requireColumn } from "../fields.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { structColumn } from "../nestedColumns.js";

test("replaces one column without changing the input and preserves numeric precision", () => {
    const block = packRows([{ value: 16777217, untouched: true }]);
    const formula = createFormula(
        { expr: 'datum["value"] + offset', as: "value" },
        compileExpression
    );
    const output = formula.run(
        [{ key: null, blocks: [block] }],
        { offset: 0.25 },
        {}
    );
    expect(output[0].blocks[0].columns.untouched).toBe(block.columns.untouched);
    expect(output[0].blocks[0].columns.value).toBeInstanceOf(Float64Array);
    expect(snapshot(output, 1).readRow(0)).toEqual({
        value: 16777217.25,
        untouched: true,
    });
    expect(block.columns.value[0]).toBe(16777217);
});

test("remaps a full string dictionary and writes only the selected cells of a slice", () => {
    const codes = Uint8Array.of(0, 1, 2, 0, 1, 2);
    const labels = ["heart", "HEART", null];
    const block = {
        length: codes.length,
        columns: { label: dictionaryColumn(codes, labels) },
    };
    const formula = createFormula(
        { expr: "upper(datum.label)", as: "name" },
        compileExpression
    );
    const run = (/** @type {import("../block.js").Block} */ input) =>
        formula.run([{ key: null, blocks: [input] }], {}, {})[0].blocks[0];

    const encoded = run(block);
    expect(getDictionaryColumn(encoded, "name").codes).toBe(codes);
    const read = bindField(encoded, ["name"]);
    expect([read(0), read(1), read(2)]).toEqual(["HEART", "HEART", "NULL"]);

    const selected = run({
        ...block,
        columns: {
            label: dictionaryColumn(codes, labels, Uint8Array.of(0b110111)),
        },
        selection: Uint32Array.of(1, 2, 3),
    });
    const slice = bindField(selected, ["name"]);
    expect([slice(1), slice(2), slice(3)]).toEqual(["HEART", "NULL", "NULL"]);
    expect(() => slice(0)).toThrow('Invalid field "name"');
});

test("rebinds mixed dictionary and plain fields across formula blocks", () => {
    const formula = createFormula(
        {
            expr: "datum[key] == null ? -1 : datum[key] + datum.extra",
            as: "sum",
        },
        compileExpression
    );
    // The middle code is invalid. The next batch is plain and the last
    // batch assigns different values to the same codes.
    const blocks = [
        {
            length: 3,
            columns: {
                value: dictionaryColumn(
                    Uint8Array.of(0, 255, 1),
                    [2, 3],
                    Uint8Array.of(0b101)
                ),
                extra: dictionaryColumn(Uint8Array.of(1, 1, 0), [10, 20]),
            },
        },
        {
            length: 3,
            columns: { value: [5, 6, 7], extra: Float64Array.of(1, 2, 3) },
        },
        {
            length: 3,
            columns: {
                value: dictionaryColumn(Uint8Array.of(1, 0, 0), [10, 20]),
                extra: [4, 5, 6],
            },
        },
    ];
    const [facet] = formula.run([{ key: null, blocks }], { key: "value" }, {});
    expect(facet.blocks.map((b) => b.columns.sum)).toStrictEqual([
        Float64Array.of(22, -1, 13),
        Float64Array.of(6, 8, 10),
        Float64Array.of(24, 15, 16),
    ]);
});

test("copies a numeric prefix without evaluating rows again when the output turns mixed", () => {
    const input = [-0, 16777217, "category", NaN, undefined];
    /** @type {number[]} */
    const read = [];
    const column = input.slice();
    for (let row = 0; row < input.length; row++) {
        Object.defineProperty(column, row, {
            get() {
                read.push(row);
                return input[row];
            },
        });
    }
    const block = { length: column.length, columns: { value: column } };
    const formula = createFormula(
        { expr: "datum.value", as: "copy" },
        compileExpression
    );
    const [facet] = formula.run([{ key: null, blocks: [block] }], {}, {});
    expect(facet.blocks[0].columns.copy).toStrictEqual(input);
    expect(read).toEqual([0, 1, 2, 3, 4]);
});

test("lets expressions observe the whole record and a computed field", () => {
    const block = packRows([{ value: 3 }, { value: undefined, optional: 5 }]);
    const formula = createFormula(
        {
            expr: '[isObject(datum), "optional" in datum, datum[key]]',
            as: "observed",
        },
        compileExpression
    );
    const output = snapshot(
        formula.run([{ key: null, blocks: [block] }], { key: "optional" }, {}),
        1
    );
    expect(output.readRow(0).observed).toEqual([true, false, undefined]);
    expect(output.readRow(1).observed).toEqual([true, true, 5]);
});

test("rebinds a parameter-selected field and preserves missing computed values", () => {
    const graph = new Graph();
    const source = graph.source("input");
    const key = graph.parameter("key", "first");
    const formula = createFormula(
        { expr: "datum[key]", as: "value" },
        compileExpression
    );
    const output = graph.collect(
        graph.transform(source, formula, { parameters: { key } }),
        "output"
    );
    const block = packRows([{ first: 1, second: 2 }, { first: 3 }]);
    graph.settle({
        sources: new Map([
            [
                source,
                {
                    status: "ready",
                    table: [{ key: null, blocks: [block] }],
                },
            ],
        ]),
    });

    const values = () => {
        const result = graph.read(output);
        if (result.status !== "ready")
            throw new Error("Expected Formula output.");
        return [
            result.snapshot.readRow(0).value,
            result.snapshot.readRow(1).value,
        ];
    };

    expect(values()).toEqual([1, 3]);
    graph.settle({ parameters: new Map([[key, "second"]]) });
    expect(values()).toEqual([2, undefined]);
    graph.settle({ parameters: new Map([[key, "absent"]]) });
    expect(values()).toEqual([undefined, undefined]);
});

test("preserves inherited properties in sparse nested records", () => {
    const ownProperties = new Array(2);
    ownProperties[1] = null;
    const block = {
        length: 2,
        columns: {
            payload: structColumn(2, {
                toString: ownProperties,
            }),
        },
    };
    const formula = createFormula(
        { expr: "datum.payload.toString != null", as: "hasToString" },
        compileExpression
    );
    const [facet] = formula.run([{ key: null, blocks: [block] }], {}, {});
    expect(facet.blocks[0].columns.hasToString).toEqual([true, false]);
});

test("preserves holes outside the rows written by a selected Formula", () => {
    const block = {
        ...packRows([{ value: undefined }, { value: 1 }]),
        selection: Uint32Array.of(0),
    };
    const formula = createFormula(
        { expr: "datum.value", as: "copy" },
        compileExpression
    );
    const [facet] = formula.run([{ key: null, blocks: [block] }], {}, {});
    const output = facet.blocks[0];
    const read = bindField(output, ["copy"]);
    expect(read(0)).toBeUndefined();
    expect(() => read(1)).toThrow('Invalid field "copy"');

    // A different selection of the same size can expose an unwritten row.
    const changed = { ...output, selection: Uint32Array.of(1) };
    expect(() => requireColumn(changed, ["copy"])).toThrow(
        'Invalid field "copy"'
    );
});

test.each(["generated", "scalar"])(
    "writes each repeated logical row independently with the %s evaluator",
    (mode) => {
        const block = {
            ...packRows([{ value: "shared" }], "source"),
            selection: Uint32Array.of(0, 0),
        };
        const formula = createFormula(
            { expr: "random()", as: "draw" },
            (expr) =>
                mode === "generated"
                    ? compileExpression(expr)
                    : {
                          ...compileExpression(expr),
                          createBlockEvaluator: undefined,
                      }
        );
        const random = vi
            .spyOn(Math, "random")
            .mockReturnValueOnce(0.1)
            .mockReturnValueOnce(0.2);
        try {
            const table = formula.run([{ key: null, blocks: [block] }], {}, {});
            const output = snapshot(table, 1);
            expect(output.readRow(0)).toEqual({ value: "shared", draw: 0.1 });
            expect(output.readRow(1)).toEqual({ value: "shared", draw: 0.2 });
            expect(table[0].blocks[0].file).toBe("source");
            expect(random).toHaveBeenCalledTimes(2);
        } finally {
            random.mockRestore();
        }
    }
);

test("binds replacement columns and reports missing fields in logical row order", () => {
    const formula = createFormula(
        { expr: "true ? datum.value + 1 : datum.required", as: "derived" },
        compileExpression
    );
    const graph = new Graph();
    const source = graph.source("input");
    const transform = graph.transform(source, formula);
    const output = graph.collect(transform, "output");

    /** @param {import("../block.js").Block} block */
    function replace(block) {
        graph.settle({
            sources: new Map([
                [
                    source,
                    {
                        status: "ready",
                        table: [{ key: null, blocks: [block] }],
                    },
                ],
            ]),
        });
        return graph.read(output);
    }

    const initial = replace(packRows([{ value: 3, required: true }]));
    if (initial.status !== "ready") throw new Error("Expected numeric output.");

    const sparse = packRows([
        { value: undefined, required: true },
        { value: "x", required: true },
        { value: 7 },
        { required: true },
    ]);
    const selected = replace({ ...sparse, selection: Uint32Array.of(1, 0) });
    if (selected.status !== "ready")
        throw new Error("Expected selected output.");
    expect(selected.snapshot.readRow(0).derived).toBe("x1");
    expect(selected.snapshot.readRow(1).derived).toBeNaN();

    expect(replace(sparse)).toMatchObject({
        status: "failed",
        origin: transform,
        error: {
            message:
                'Invalid field "required". Available fields or properties: value',
        },
    });
    expect(
        replace({ ...sparse, selection: Uint32Array.of(3, 2) })
    ).toMatchObject({
        status: "failed",
        origin: transform,
        error: {
            message:
                'Invalid field "value". Available fields or properties: required',
        },
    });

    expect(replace(packRows([{ value: 9 }]))).toMatchObject({
        status: "failed",
        origin: transform,
        error: {
            message:
                'Invalid field "required". Available fields or properties: value',
        },
    });
    expect(initial.snapshot.readRow(0)).toEqual({
        value: 3,
        required: true,
        derived: 4,
    });
});

test("validates fields after upstream transforms produce them", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{ label: "abc" }] },
        transform: [
            { type: "formula", expr: "length(datum.label)", as: "labelWidth" },
            {
                type: "formula",
                expr: "datum.labelWidth + 10",
                as: "collisionWidth",
            },
        ],
        mark: "point",
    });
    expect(Array.from(view.getDataReadout().getData())).toMatchObject([
        { labelWidth: 3, collisionWidth: 13 },
    ]);
    view.disposeSubtree();
});

test.each([
    "regexp(datum.pattern)",
    "isObject(datum) && regexp(datum.pattern)",
])("reports the authored Formula and direct cause for %s", async (expr) => {
    await expect(
        createHeadlessEngine({
            data: { values: [{ pattern: "[" }] },
            transform: [{ type: "formula", expr, as: "parsed" }],
            mark: "point",
        })
    ).rejects.toMatchObject({
        message: expect.stringContaining(
            `Error evaluating expression: ${expr}, Invalid regular expression`
        ),
        cause: expect.any(SyntaxError),
    });
});
