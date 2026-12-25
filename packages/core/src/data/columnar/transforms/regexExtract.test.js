import { describe, expect, test } from "vitest";
import { runRows } from "../tests/fixtures.js";

import { createRegexExtract } from "./regexExtract.js";

/**
 * @param {import("../../../spec/transform.js").RegexExtractParams} params
 * @param {any[]} data
 */
function transform(params, data) {
    return runRows(createRegexExtract(params), data);
}

describe("RegexExtractTransform", () => {
    /**
     * @typedef {import("../../../spec/transform.js").RegexExtractParams} RegexExtractParams
     */
    const rows = [{ a: "12-34" }, { a: "23-45" }];

    /** @type {RegexExtractParams} */
    const params = {
        type: "regexExtract",
        regex: "^(\\d+)-(\\d+)$",
        field: "a",
        as: ["b", "c"],
    };

    test("Valid config and input", () => {
        expect(transform(params, rows)).toEqual([
            { a: "12-34", b: "12", c: "34" },
            { a: "23-45", b: "23", c: "45" },
        ]);
    });

    test("rejects a capture count mismatch even when skipping invalid input", () => {
        expect(() =>
            transform({ ...params, as: "only", skipInvalidInput: true }, rows)
        ).toThrow(/number of RegEx groups/);
    });

    test("rejects malformed or non-string input by default", () => {
        expect(() => transform(params, [{ a: "12--34" }])).toThrow(
            /does not match/
        );
        expect(() => transform(params, [{ a: 123 }])).toThrow(/string field/);
    });

    test("writes undefined for every skipped capture, including overwritten fields", () => {
        const data = [
            { a: 123 },
            { a: 456, b: "stale" },
            { a: "xyzzy" },
            { a: "12-34" },
        ];
        expect(
            transform({ ...params, skipInvalidInput: true }, data)
        ).toStrictEqual([
            { a: 123, b: undefined, c: undefined },
            { a: 456, b: undefined, c: undefined },
            { a: "xyzzy", b: undefined, c: undefined },
            { a: "12-34", b: "12", c: "34" },
        ]);
    });
});
