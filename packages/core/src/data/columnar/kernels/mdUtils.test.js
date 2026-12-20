import { describe, expect, test } from "vitest";
import { parseMdTag } from "./mdUtils.js";

describe("MD tag utilities", () => {
    test("parses MD tags into mismatch and deletion events", () => {
        expect(parseMdTag("101")).toEqual([]);
        expect(parseMdTag("19A5^AZ6")).toEqual([
            { type: "mismatch", refOffset: 19, refBase: "A" },
            { type: "deletion", refOffset: 25, refBases: "AZ" },
        ]);
    });

    test("supports adjacent mismatches separated by zero-length matches", () => {
        expect(parseMdTag("0A0C10")).toEqual([
            { type: "mismatch", refOffset: 0, refBase: "A" },
            { type: "mismatch", refOffset: 1, refBase: "C" },
        ]);
    });

    test("rounds oversized match counts like decimal conversion", () => {
        const count = "123456789012345678";
        expect(parseMdTag(count + "A0")[0].refOffset).toBe(Number(count));
    });

    test.each(["", "A5", "10^5", "10A^", "10a5", "10A", "10^AC"])(
        "rejects malformed MD tag %j",
        (md) => {
            expect(() => parseMdTag(md)).toThrow(/Malformed MD tag/);
        }
    );
});
