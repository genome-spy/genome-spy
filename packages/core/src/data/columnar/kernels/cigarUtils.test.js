import { describe, expect, test, vi } from "vitest";
import { createCigarWalker } from "./cigarUtils.js";

/**
 * @param {string} cigar
 * @param {number} start
 * @param {ReturnType<typeof createCigarWalker>} [walk]
 */
function collectOperations(cigar, start, walk = createCigarWalker()) {
    /** @type {Parameters<import("./cigarUtils.js").EmitCigarOperation>[]} */
    const operations = [];
    walk(cigar, start, (...operation) => operations.push(operation));
    return operations;
}

describe("CIGAR utilities", () => {
    test("parses unavailable CIGAR as no operations", () => {
        expect(collectOperations("*", 100)).toEqual([]);
    });

    test.each(["", "M10", "10Q", "10M2", "10M0", "2MI", "1M0D2M"])(
        "rejects malformed CIGAR string %j",
        (cigar) => {
            expect(() => collectOperations(cigar, 100)).toThrow(
                /Malformed CIGAR/
            );
        }
    );

    test("walks query and reference cursors using SAM CIGAR consumption rules", () => {
        expect(collectOperations("5S10M2I4M3D6M1S", 100)).toEqual([
            ["S", 100, 100, 5, 0, 5, "softClip"],
            ["M", 100, 110, 10, 5, 15, "aligned"],
            ["I", 110, 110, 2, 15, 17, "insertion"],
            ["M", 110, 114, 4, 17, 21, "aligned"],
            ["D", 114, 117, 3, 21, 21, "deletion"],
            ["M", 117, 123, 6, 21, 27, "aligned"],
            ["S", 123, 123, 1, 27, 28, "softClip"],
        ]);
    });

    test("walks skipped, hard-clipped, padding, match, and mismatch operations", () => {
        expect(collectOperations("8M100N12M", 50)).toEqual([
            ["M", 50, 58, 8, 0, 8, "aligned"],
            ["N", 58, 158, 100, 8, 8, "skip"],
            ["M", 158, 170, 12, 8, 20, "aligned"],
        ]);

        expect(collectOperations("3H5S10M2P4=1X", 10)).toEqual([
            ["H", 10, 10, 3, 0, 0, "hardClip"],
            ["S", 10, 10, 5, 0, 5, "softClip"],
            ["M", 10, 20, 10, 5, 15, "aligned"],
            ["P", 20, 20, 2, 15, 15, "padding"],
            ["=", 20, 24, 4, 15, 19, "aligned"],
            ["X", 24, 25, 1, 19, 20, "aligned"],
        ]);
    });

    test("resets coordinates for each read, including hard-clipped matches", () => {
        const walk = createCigarWalker();
        collectOperations("1H2M", 10, walk);
        expect(collectOperations("1H2M", 40, walk)).toEqual([
            ["H", 40, 40, 1, 0, 0, "hardClip"],
            ["M", 40, 42, 2, 0, 2, "aligned"],
        ]);
        expect(collectOperations("1D", 10, walk)).toEqual([
            ["D", 10, 11, 1, 0, 0, "deletion"],
        ]);
    });

    test("validates the full CIGAR before emitting any operation", () => {
        const walk = createCigarWalker();
        const emit = vi.fn();
        walk("10M", 100, emit);
        emit.mockClear();

        expect(() => walk("10M0D", 100, emit)).toThrow(/Malformed CIGAR/);
        expect(emit).not.toHaveBeenCalled();
        expect(collectOperations("10M", 40, walk)).toEqual([
            ["M", 40, 50, 10, 0, 10, "aligned"],
        ]);
    });
});
