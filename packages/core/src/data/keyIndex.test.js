import { describe, expect, test } from "vitest";
import KeyIndex from "./keyIndex.js";

/** @param {string[][]} parts @returns {import("./keyIndex.js").KeyBatch<number>} */
function keyBatch(parts) {
    return {
        length: parts.length,
        readPart: (row, field) => parts[row][field],
        readValue: (row) => row,
    };
}

describe("KeyIndex", () => {
    test("keeps composite key boundaries even when strings contain delimiters", () => {
        const index = new KeyIndex();
        const fields = ["a", "b"];
        const keys = [
            ["x|y", "z\\"],
            ["x", "y|z\\"],
            ["a:b", "c"],
            ["a", "b:c"],
        ];
        const data = keyBatch(keys);

        for (const [i, key] of keys.entries()) {
            expect(index.find(fields, key, [data])).toBe(i);
        }
    });

    test("reports a key tuple with the wrong length", () => {
        const index = new KeyIndex();
        expect(() => index.find(["a", "b"], ["x"], [])).toThrow(
            "Key tuple length 1 does not match fields [a, b]"
        );
    });
});
