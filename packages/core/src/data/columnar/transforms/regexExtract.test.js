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

    test("Invalid config", () => {
        /** @type {RegexExtractParams} */
        const config2 = {
            type: "regexExtract",
            regex: "^(\\d+)-(\\d+)$",
            field: "a",
            as: ["b", "c", "d"],
        };

        expect(() => transform(config2, rows)).toThrow();
    });

    test("Invalid data", () => {
        const rows2 = [{ a: "12--34" }];

        expect(() => transform(params, rows2)).toThrow();
    });

    test("Invalid, non-string data", () => {
        const rows2 = [{ a: 123 }];

        expect(() => transform(params, rows2)).toThrow();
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
