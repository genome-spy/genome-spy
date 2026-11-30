import { expect, test } from "vitest";
import { compileExpression } from "../../../paramRuntime/expressionCompiler.js";
import { createFilter } from "./filter.js";
import { packRows } from "../fromRows.js";
import { snapshot } from "../collector.js";
import { dictionaryColumn } from "../dictionaryColumn.js";
import { structColumn } from "../nestedColumns.js";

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
