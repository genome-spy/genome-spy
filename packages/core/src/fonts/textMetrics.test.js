import { describe, expect, test } from "vitest";
import { getProjectedTextExtent, measureText } from "./textMetrics.js";

function createMeasurement() {
    return /** @type {import("./textMetrics.js").FontMeasurement} */ ({
        measureWidth: (
            /** @type {string} */ text,
            /** @type {number} */ size
        ) => text.length * size,
        getHeight: (/** @type {number} */ size) => size * 0.9,
    });
}

describe("textMetrics", () => {
    test("uses the widest line and preserves empty and trailing lines", () => {
        expect(measureText(createMeasurement(), "ABC\r\n\nD\r", 10)).toEqual({
            width: 30,
            height: 45,
        });
    });

    test("measures text width and height from a measurement handle", () => {
        const size = measureText(createMeasurement(), "ABC", 10);

        expect(size).toEqual({ width: 30, height: 9 });
    });

    test("projects text extent for horizontal and vertical layout directions", () => {
        const size = { width: 100, height: 10 };

        expect(getProjectedTextExtent(size, 0, "vertical")).toBe(10);
        expect(getProjectedTextExtent(size, 90, "vertical")).toBe(100);
        expect(getProjectedTextExtent(size, 0, "horizontal")).toBe(100);
        expect(getProjectedTextExtent(size, 90, "horizontal")).toBeCloseTo(10);
    });
});
