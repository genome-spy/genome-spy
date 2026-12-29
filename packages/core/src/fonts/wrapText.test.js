import { expect, test } from "vitest";
import { wrapText } from "./wrapText.js";

test.each([
    ["a  b\t c d", 4, "a  b\nc d"],
    ["  a b  ", 5, "  a\nb  "],
    ["chr1:123-456 foo\u00a0bar", 3, "chr1:123-456\nfoo\u00a0bar"],
    ["\r\na\rb\n", 1, "\r\na\rb\n"],
    ["\r\na b\r\n\n", 1, "\na\nb\n\n"],
    [" \t ", 1, " \t "],
    ["a\nb", 0, ""],
])("wraps %j at %i", (text, limit, expected) => {
    expect(wrapText(text, limit, (s) => s.length, 1)).toBe(expected);
});

test("fits complete candidates using the provider's spacing", () => {
    /** @param {string} s */
    const measure = (s) => (s === "a b" ? 2 : s.length);
    expect(wrapText("a b c", 2, measure, 1)).toBe("a b\nc");
});
