import { describe, expect, test } from "vitest";
import { getDenseFlatColumn } from "../fields.js";
import { isDictionaryColumn } from "../dictionaryColumn.js";
import { packRows } from "../fromRows.js";
import { combineColumns, listColumn } from "../nestedColumns.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { createRegexFold } from "./regexFold.js";

describe("RegexFold", () => {
    test("emits repeated schema labels as codes and shares the file vocabulary", () => {
        const file = {};
        const rows = Array.from({ length: 120 }, (_, i) => ({
            b_a: i,
            a_a: i + 1,
        }));
        /** @type {import("../block.js").Table} */
        const input = [
            { key: null, blocks: [packRows(rows, file), packRows(rows, file)] },
        ];
        const spec = { columnRegex: "^(.*)_a$", asValue: "a" };
        const encoded = createRegexFold(spec).run(input, {}, {});
        const [first, second] = encoded[0].blocks.map(
            (block) => block.columns.sample
        );
        if (!isDictionaryColumn(first) || !isDictionaryColumn(second))
            throw new Error("Expected dictionaries.");
        expect(first.dictionary).toEqual(["b", "a"]);
        expect(second.dictionary).toBe(first.dictionary);
        expect(readRows(encoded).slice(238, 242)).toEqual([
            { sample: "b", a: 119 },
            { sample: "a", a: 120 },
            { sample: "b", a: 0 },
            { sample: "a", a: 1 },
        ]);
    });

    test("fills missing inherited fields within a file", () => {
        const file = {};
        const blocks = [
            packRows([{ s_a: 1, id: "x" }, { s_a: 2 }], file),
            packRows([{ s_a: 3 }], file),
        ];
        const fold = createRegexFold({ columnRegex: "^(.*)_a$", asValue: "a" });
        expect(
            readRows(fold.run([{ key: null, blocks }], {}, {}))
        ).toStrictEqual([
            { sample: "s", a: 1, id: "x" },
            { sample: "s", a: 2, id: undefined },
            { sample: "s", a: 3, id: undefined },
        ]);
    });

    test("Throws error if the number of capture groups in columnRegex != 1", () => {
        /** @type { import("../../../spec/transform.js").RegexFoldParams } */
        const singleGatherConfig = {
            type: "regexFold",
            columnRegex: "^.+_a$",
            asValue: "a",
        };

        expect(() => createRegexFold(singleGatherConfig)).toThrowError(
            "must have one capturing group"
        );
    });

    test("reads each inherited packed list from the selected source row", () => {
        const input = {
            length: 2,
            selection: Uint32Array.of(1),
            columns: {
                sample1_a: [1, 2],
                sample2_a: [3, 4],
                inherited: combineColumns(
                    [
                        listColumn(Uint32Array.of(0, 1), [5]),
                        listColumn(Uint32Array.of(0, 2), [6, 7]),
                    ],
                    Uint32Array.of(0, 1),
                    Uint32Array.of(0, 0)
                ),
            },
        };
        const table = createRegexFold({
            columnRegex: "^(.*)_a$",
            asValue: "a",
        }).run([{ key: null, blocks: [input] }], {}, {});
        const rows = readRows(table);
        expect(rows).toEqual([
            { sample: "sample1", a: 2, inherited: [6, 7] },
            { sample: "sample2", a: 4, inherited: [6, 7] },
        ]);
        expect(rows[0].inherited).not.toBe(rows[1].inherited);
    });

    test("Folds a single variable into dense columns", () => {
        const sampleData = [
            {
                row: 1,
                sample1_a: "r1s1a",
                sample2_a: "r1s2a",
            },
            {
                row: 2,
                sample1_a: "r2s1a",
                sample2_a: "r2s2a",
            },
        ];

        /** @type { import("../../../spec/transform.js").RegexFoldParams } */
        const singleGatherConfig = {
            type: "regexFold",
            columnRegex: "^(.*)_a$",
            asValue: "a",
        };

        const table = createRegexFold(singleGatherConfig).run(
            [{ key: null, blocks: [packRows(sampleData)] }],
            {},
            {}
        );
        const [block] = table[0].blocks;
        for (const field of ["row", "sample", "a"]) {
            expect(getDenseFlatColumn(block, field)).toBe(block.columns[field]);
        }

        expect(readRows(table)).toEqual([
            {
                row: 1,
                sample: "sample1",
                a: "r1s1a",
            },
            {
                row: 1,
                sample: "sample2",
                a: "r1s2a",
            },
            {
                row: 2,
                sample: "sample1",
                a: "r2s1a",
            },
            {
                row: 2,
                sample: "sample2",
                a: "r2s2a",
            },
        ]);
    });

    test("Transform single variable and skip specific columns", () => {
        const sampleData = [
            {
                row: 1,
                sample1_a: "r1s1a",
                sample2_a: "r1s2a",
            },
            {
                row: 2,
                sample1_a: "r2s1a",
                sample2_a: "r2s2a",
            },
        ];

        /** @type { import("../../../spec/transform.js").RegexFoldParams } */
        const singleGatherConfig = {
            type: "regexFold",
            columnRegex: "^(.*)_a$",
            asValue: "a",
            skipRegex: "^row$",
        };

        const result = runRows(createRegexFold(singleGatherConfig), sampleData);

        expect(result).toEqual([
            {
                sample: "sample1",
                a: "r1s1a",
            },
            {
                sample: "sample2",
                a: "r1s2a",
            },
            {
                sample: "sample1",
                a: "r2s1a",
            },
            {
                sample: "sample2",
                a: "r2s2a",
            },
        ]);
    });

    test("Transform multiple variables", () => {
        const sampleData = [
            {
                row: 1,
                sample1_a: "r1s1a",
                sample2_a: "r1s2a",
                sample1_b: "r1s1b",
                sample2_b: "r1s2b",
            },
            {
                row: 2,
                sample1_a: "r2s1a",
                sample2_a: "r2s2a",
                sample1_b: "r2s1b",
                sample2_b: "r2s2b",
            },
        ];

        /** @type { import("../../../spec/transform.js").RegexFoldParams } */
        const singleGatherConfig = {
            type: "regexFold",
            columnRegex: ["^(.*)_a$", "^(.*)_b$"],
            asValue: ["a", "b"],
        };

        const result = runRows(createRegexFold(singleGatherConfig), sampleData);

        expect(result).toEqual([
            {
                row: 1,
                sample: "sample1",
                a: "r1s1a",
                b: "r1s1b",
            },
            {
                row: 1,
                sample: "sample2",
                a: "r1s2a",
                b: "r1s2b",
            },
            {
                row: 2,
                sample: "sample1",
                a: "r2s1a",
                b: "r2s1b",
            },
            {
                row: 2,
                sample: "sample2",
                a: "r2s2a",
                b: "r2s2b",
            },
        ]);
    });

    test("validates patterns even for unrequested measures", () => {
        const fold = createRegexFold({
            columnRegex: ["^(.*)_a$", "^(.*)_b$"],
            asValue: ["a", "b"],
        });
        /** @type {import("../block.js").Table} */
        const input = [{ key: null, blocks: [packRows([{ sample1_a: 1 }])] }];
        const fields = new Set(["a"]);
        expect(() =>
            fold.run(input, {}, {}, { required: fields, retained: fields })
        ).toThrow(/No columns matching/);
    });
});
