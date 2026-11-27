import { expect, test } from "vitest";
import { compileExpression } from "../../../core/src/paramRuntime/expressionCompiler.js";
import { createFilter } from "./filter.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";

test("filters a selection in logical order using GenomeSpy helpers", () => {
    const block = {
        ...packRows(
            [{ value: 0 }, { value: null }, { value: 2 }, { value: 5 }],
            "values"
        ),
        selection: Uint32Array.of(3, 1, 0, 2, 3),
    };
    const filter = createFilter(
        { expr: "isValid(datum.value) && datum.value >= cutoff" },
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
    expect(snapshot(output, 1).readRow(0)).toEqual({ value: 5 });
});
