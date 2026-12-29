import { describe, expect, test, vi } from "vitest";
import NativeTextMetricsProvider, {
    measureLogoInkBounds,
} from "./nativeTextMetrics.js";

/** @param {FontFaceSet} [fontFaceSet] */
function createFixture(fontFaceSet) {
    const measureText = vi.fn((/** @type {string} */ text) => ({
        width: text.length * 10,
        actualBoundingBoxAscent: 7,
        actualBoundingBoxDescent: 2,
        actualBoundingBoxLeft: 1,
        actualBoundingBoxRight: text.length * 10 - 1,
    }));
    const context = /** @type {CanvasRenderingContext2D} */ (
        /** @type {unknown} */ ({
            font: "",
            fontKerning: "auto",
            direction: "inherit",
            textAlign: "start",
            textBaseline: "alphabetic",
            measureText,
        })
    );
    const provider = new NativeTextMetricsProvider(context, fontFaceSet);
    return { provider, measureText };
}

describe("NativeTextMetricsProvider", () => {
    test("caches ASCII widths for the current size", () => {
        const { provider, measureText } = createFixture();
        const measurement = provider.requestFont({});

        expect(measurement.measureWidth("A", 11)).toBe(10);
        expect(measurement.measureWidth("A", 11)).toBe(10);
        expect(measureText).toHaveBeenCalledOnce();

        measurement.measureWidth("A", 12);
        expect(measureText).toHaveBeenCalledTimes(2);
    });

    test("does not cache non-ASCII or multi-character strings", () => {
        const { provider, measureText } = createFixture();
        const measurement = provider.requestFont({});

        measurement.measureWidth("Å", 11);
        measurement.measureWidth("Å", 11);
        measurement.measureWidth("AC", 11);
        measurement.measureWidth("AC", 11);

        expect(measureText).toHaveBeenCalledTimes(4);
    });

    test("uses representative native ascent and descent for height", () => {
        const { provider } = createFixture();
        const measurement = provider.requestFont({});

        expect(measurement.getHeight(11)).toBe(9);
        expect(measurement.getHeight(11)).toBe(9);
    });

    test("loads requested faces and invalidates measurements when ready", async () => {
        /** @type {(value?: unknown) => void} */
        let resolveLoading;
        const load = vi.fn(
            () =>
                new Promise((resolve) => {
                    resolveLoading = resolve;
                })
        );
        const { provider, measureText } = createFixture(
            /** @type {FontFaceSet} */ (/** @type {unknown} */ ({ load }))
        );
        const measurement = provider.requestFont({ font: "Open Sans" });

        measurement.measureWidth("A", 11);
        expect(load).toHaveBeenCalledWith(
            expect.stringContaining("16px 'Open Sans'")
        );

        resolveLoading();
        await provider.waitUntilReady();
        measurement.measureWidth("A", 11);

        expect(measureText).toHaveBeenCalledTimes(2);
    });

    test("caches fixed-size ASCII logo ink bounds", () => {
        const { provider, measureText } = createFixture();
        const font = provider.requestFont({});

        expect(measureLogoInkBounds(font, "A")).toEqual({
            xMin: -1,
            xMax: 9,
            yMin: -7,
            yMax: 2,
        });
        expect(measureLogoInkBounds(font, "A")).toEqual({
            xMin: -1,
            xMax: 9,
            yMin: -7,
            yMax: 2,
        });
        expect(measureText).toHaveBeenCalledOnce();
        expect(measureText.mock.calls[0][0]).toBe("A");
    });

    test("does not cache non-ASCII or multi-character logo bounds", () => {
        const { provider, measureText } = createFixture();
        const font = provider.requestFont({});

        measureLogoInkBounds(font, "Å");
        measureLogoInkBounds(font, "Å");
        measureLogoInkBounds(font, "AC");
        measureLogoInkBounds(font, "AC");

        expect(measureText).toHaveBeenCalledTimes(4);
    });

    test("skips and caches zero-area ASCII logo glyphs", () => {
        const { provider, measureText } = createFixture();
        measureText.mockReturnValue({
            width: 5,
            actualBoundingBoxAscent: 0,
            actualBoundingBoxDescent: 0,
            actualBoundingBoxLeft: 0,
            actualBoundingBoxRight: 0,
        });
        const font = provider.requestFont({});

        expect(measureLogoInkBounds(font, " ")).toBeNull();
        expect(measureLogoInkBounds(font, " ")).toBeNull();
        expect(measureText).toHaveBeenCalledOnce();
    });
});
