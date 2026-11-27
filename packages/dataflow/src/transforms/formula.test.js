import { expect, test } from "vitest";
import { compileExpression } from "../../../core/src/paramRuntime/expressionCompiler.js";
import { createFormula } from "./formula.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";
import { Graph } from "../graph.js";
import { bindField } from "../fields.js";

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

test("copies a numeric prefix without evaluating rows again when the output turns mixed", () => {
    const input = [-0, 16777217, "category", NaN, undefined];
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
    const read = bindField(facet.blocks[0], ["copy"]);
    expect(read(0)).toBeUndefined();
    expect(() => read(1)).toThrow('Invalid field "copy"');
});

test("binds replacement columns and reports missing fields in authored order", () => {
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

    // The binder validates the complete first field before moving to the next.
    expect(replace(sparse)).toMatchObject({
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
