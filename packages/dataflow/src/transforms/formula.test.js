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
    expect(snapshot(output, 1).readRow(0)).toEqual({
        value: 16777217.25,
        untouched: true,
    });
    expect(block.columns.value[0]).toBe(16777217);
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

test.each([1, 2])("rejects missing replacement cell %s", (missing) => {
    const formula = createFormula(
        { expr: "isDefined(datum.value)", as: "defined" },
        compileExpression
    );
    const graph = new Graph();
    const source = graph.source("input");
    const output = graph.collect(graph.transform(source, formula), "output");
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

    const initial = replace(packRows([{ value: 3 }, { value: 4 }]));
    if (initial.status !== "ready")
        throw new Error("Expected the initial output.");
    const sparse = packRows(
        Array.from({ length: 3 }, (_, row) =>
            row === missing ? {} : { value: undefined }
        )
    );
    const selected = replace({ ...sparse, selection: Uint32Array.of(0) });
    if (selected.status !== "ready")
        throw new Error("Expected the selected output.");
    expect(selected.snapshot.readRow(0)).toStrictEqual({
        value: undefined,
        defined: false,
    });

    const failed = replace(sparse);
    expect(failed).toMatchObject({
        status: "failed",
        error: {
            message: expect.stringContaining('Invalid field "value"'),
        },
    });
    expect(initial.snapshot.readRow(0)).toEqual({
        value: 3,
        defined: true,
    });
});
