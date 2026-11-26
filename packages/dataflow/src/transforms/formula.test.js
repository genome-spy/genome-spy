import { expect, test } from "vitest";
import { compileExpression } from "../../../core/src/paramRuntime/expressionCompiler.js";
import { createFormula } from "./formula.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";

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

test("reports a missing literal field but accepts a present undefined value", () => {
    const formula = createFormula(
        { expr: "isDefined(datum.value)", as: "defined" },
        compileExpression
    );
    const block = packRows([{ value: undefined }, {}]);
    expect(() => formula.run([{ key: null, blocks: [block] }], {}, {})).toThrow(
        'Invalid field "value"'
    );
    const selected = { ...block, selection: Uint32Array.of(0) };
    const output = snapshot(
        formula.run([{ key: null, blocks: [selected] }], {}, {}),
        1
    );
    expect(output.readRow(0)).toStrictEqual({
        value: undefined,
        defined: false,
    });
});
