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
    test("distinguishes escaped parts from composite key separators", () => {
        const index = new KeyIndex();
        const fields = ["a", "b"];
        const data = keyBatch([
            ["x|y", "z\\"],
            ["x", "y|z\\"],
        ]);

        expect(index.find(fields, ["x|y", "z\\"], [data])).toBe(0);
        expect(index.find(fields, ["x", "y|z\\"], [data])).toBe(1);
    });

    test("reports a key tuple with the wrong length", () => {
        const index = new KeyIndex();
        expect(() => index.find(["a", "b"], ["x"], [])).toThrow(
            "Key tuple length 1 does not match fields [a, b]"
        );
    });
});
