import { describe, expect, it } from "vitest";

import {
    BASE,
    packHighPrecisionDomain,
    packHighPrecisionU32,
} from "./highPrecision.js";

describe("packHighPrecisionDomain", () => {
    it("accepts a negative integer domain start (#901)", () => {
        // Lambda-phage label lanes use domainMin = -1 with values 0..4.
        // The split mirrors the WGSL math: hi = value - (value % BASE) and
        // lo = value % BASE, so a negative start yields a negative hi and
        // (possibly) negative lo, both representable by the f32 domain uniform.
        expect(packHighPrecisionDomain(-1, 5)).toEqual([0, -1, 6]);
    });

    it("accepts a negative fractional domain start (#901)", () => {
        const [hi, lo, extent] = packHighPrecisionDomain(-1.5, 4.25);
        expect(Number.isFinite(hi)).toBe(true);
        expect(Number.isFinite(lo)).toBe(true);
        // Reassembling hi + lo must recover the original start.
        expect(hi + lo).toBeCloseTo(-1.5, 10);
        expect(extent).toBeCloseTo(5.75, 10);
    });

    it("keeps positive and fractional starts unchanged", () => {
        expect(packHighPrecisionDomain(0, 5)).toEqual([0, 0, 5]);
        const [hi, lo, extent] = packHighPrecisionDomain(1.5, 9.75);
        expect(hi + lo).toBeCloseTo(1.5, 10);
        expect(extent).toBeCloseTo(8.25, 10);
    });

    it("reassembles large negative starts without precision loss", () => {
        const start = -(BASE * 3 + 7.5);
        const [hi, lo, extent] = packHighPrecisionDomain(start, start + 100);
        expect(hi + lo).toBeCloseTo(start, 10);
        expect(extent).toBeCloseTo(100, 10);
    });

    it("still rejects non-finite domain starts", () => {
        expect(() => packHighPrecisionDomain(NaN, 5)).toThrow(/finite/);
        expect(() => packHighPrecisionDomain(Infinity, 5)).toThrow(/finite/);
    });
});

describe("packHighPrecisionU32 (packed data indices)", () => {
    it("still rejects negative values (unsigned path unchanged)", () => {
        expect(() => packHighPrecisionU32(-1)).toThrow(/non-negative/);
    });

    it("packs non-negative integers into hi/lo u32 components", () => {
        expect(Array.from(packHighPrecisionU32(4097))).toEqual([1, 1]);
    });
});
