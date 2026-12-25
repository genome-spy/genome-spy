import { expect, test } from "vitest";
import ascending from "./ascending.js";

test("orders missing values, invalid dates and numbers while preserving peers", () => {
    const invalid = new Date(NaN);
    expect(ascending(undefined, null)).toBe(0);
    expect(ascending(null, NaN)).toBeLessThan(0);
    expect(ascending(invalid, NaN)).toBe(0);
    expect(ascending(invalid, -Infinity)).toBeLessThan(0);
    expect(ascending(new Date(10), 10)).toBe(0);
    expect(ascending("10", "2")).toBeLessThan(0);
    expect(ascending("10", 2)).toBeGreaterThan(0);
});
