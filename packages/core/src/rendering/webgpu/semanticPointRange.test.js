import { expect, test } from "vitest";
import { resolveSemanticPointRange } from "./semanticPointRange.js";

test("narrows sorted scores in either direction with inclusive f32 ties", () => {
    /** @type {[number, number]} */
    const range = [0, 0];
    const ascending = new Float32Array([0, 0.1, 0.1, 1]);
    const descending = ascending.toReversed();
    const cutoff = ascending[1] + 1e-10;

    expect(resolveSemanticPointRange(ascending, cutoff, range)).toBe(true);
    expect(range).toEqual([1, 4]);
    expect(resolveSemanticPointRange(descending, cutoff, range)).toBe(true);
    expect(range).toEqual([0, 3]);
    expect(resolveSemanticPointRange(descending, Infinity, range)).toBe(true);
    expect(range).toEqual([0, 0]);
    expect(resolveSemanticPointRange(ascending, -Infinity, range)).toBe(true);
    expect(range).toEqual([0, 4]);
});

test("leaves unordered scores and exceptional f32 values to shader visibility", () => {
    expect(
        resolveSemanticPointRange(new Float32Array([0, 1, 0]), 0.5, [0, 0])
    ).toBe(false);
    expect(
        resolveSemanticPointRange(new Float32Array([0, NaN, 1]), 0.5, [0, 0])
    ).toBe(false);
    const subnormal = 2 ** -149;
    expect(
        resolveSemanticPointRange(
            new Float32Array([0, subnormal, 1]),
            0.5,
            [0, 0]
        )
    ).toBe(false);
    expect(
        resolveSemanticPointRange(new Float32Array([0, 1]), subnormal, [0, 0])
    ).toBe(false);
});
