import { describe, expect, test } from "vitest";
import { getDenseFlatColumn } from "../fields.js";
import { dictionaryColumn, isDictionaryColumn } from "../dictionaryColumn.js";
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
        /** @type {import("../table.js").Table} */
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

    test("expands wide numeric measurements in selected row and sample order", () => {
        // Repeat and reorder physical rows in both blocks.
        const selection = Uint32Array.of(2, 0, 0, 1, 2, 1, 0, 2);
        const columns = {
            chrom: dictionaryColumn(Uint8Array.of(0, 0, 1), ["chr1", "chr2"]),
            pos: Uint32Array.of(2, 4, 6),
            ...Object.fromEntries(
                Array.from({ length: 40 }, (_, i) => [
                    "s" + i,
                    Float64Array.of(-i, NaN, i + 100),
                ])
            ),
        };
        const fold = createRegexFold({
            columnRegex: "^(s[0-9]+)$",
            asValue: "beta",
        });
        // A missing chromosome still has a non-null code in the buffer.
        const chrom = { ...columns.chrom, validity: Uint8Array.of(0b011) };
        const blocks = [
            { length: 3, selection, columns },
            { length: 3, selection, columns: { ...columns, chrom } },
        ];
        const table = fold.run([{ key: null, blocks }], {}, {});
        const [block] = table[0].blocks;
        expect(block.columns.beta).toBeInstanceOf(Float64Array);
        expect(isDictionaryColumn(block.columns.chrom)).toBe(true);
        const rows = readRows(table);
        expect(rows.slice(39, 41)).toStrictEqual([
            { chrom: "chr2", pos: 6, sample: "s39", beta: 139 },
            { chrom: "chr1", pos: 2, sample: "s0", beta: -0 },
        ]);
        expect(rows[80]).toEqual(rows[40]);
        expect(rows[120].beta).toBeNaN();
        expect(rows[block.length + 39].chrom).toBeNull();
        expect(rows[block.length + 40].chrom).toBe("chr1");
    });

    test("keeps undefined cells when a later block has short or absent samples", () => {
        const file = {};
        const columns = { s1: new Float64Array(80), s2: new Float64Array(80) };
        const blocks = [
            { file, length: 80, columns },
            {
                file,
                length: 80,
                columns: { ...columns, s1: Float64Array.of(3) },
            },
            { file, length: 80, columns: { s1: columns.s1 } },
        ];
        const fold = createRegexFold({
            columnRegex: "^(s[12])$",
            asValue: "beta",
        });
        const rows = readRows(fold.run([{ key: null, blocks }], {}, {}));
        expect(rows.slice(160, 163)).toStrictEqual([
            { sample: "s1", beta: 3 },
            { sample: "s2", beta: 0 },
            { sample: "s1", beta: undefined },
        ]);
        expect(rows[321]).toStrictEqual({ sample: "s2", beta: undefined });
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
        /** @type {import("../table.js").Table} */
        const input = [{ key: null, blocks: [packRows([{ sample1_a: 1 }])] }];
        const fields = new Set(["a"]);
        expect(() =>
            fold.run(input, {}, {}, { required: fields, retained: fields })
        ).toThrow(/No columns matching/);
    });
});
