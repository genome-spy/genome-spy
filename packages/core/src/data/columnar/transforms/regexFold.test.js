import { describe, expect, test } from "vitest";
import { runRows } from "../tests/fixtures.js";
import { createRegexFold } from "./regexFold.js";

describe("RegexFold", () => {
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

    test("Transform single variable", () => {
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

        const result = runRows(createRegexFold(singleGatherConfig), sampleData);

        expect(result).toEqual([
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

    test("Throws error if no columns match the regex", () => {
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
            columnRegex: "^(.*)_c$",
            asValue: "a",
        };

        expect(() =>
            runRows(createRegexFold(singleGatherConfig), sampleData)
        ).toThrowError(/No columns matching/);
    });
});
