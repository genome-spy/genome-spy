// @ts-expect-error Node types are intentionally absent from the browser package.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import { createTrueTypeFont } from "./trueTypeFont.js";
import { buildOutlineTextLayout } from "./outlineTextLayout.js";

const DEFAULT_FONT = new URL("./DefaultFont.ttf", import.meta.url);

describe("outline text layout", () => {
    test("keeps spaces logical and applies pair positioning", () => {
        const font = createTrueTypeFont(readFileSync(DEFAULT_FONT));
        const kerned = buildOutlineTextLayout(["AV A"], font, {
            fontSize: 1000,
        });
        const unkerned = buildOutlineTextLayout(
            ["AV A"],
            {
                ...font,
                getPairAdjustment: () => ({
                    firstPlacement: 0,
                    firstAdvance: 0,
                    secondPlacement: 0,
                    secondAdvance: 0,
                }),
            },
            { fontSize: 1000 }
        );

        expect(kerned.glyphIds).toHaveLength(3);
        expect(kerned.outlineGlyphs).toHaveLength(2);
        expect(kerned.xOffset[1]).toBeLessThan(unkerned.xOffset[1]);
        expect(kerned.textWidth[0]).toBeLessThan(unkerned.textWidth[0]);
    });

    test("tracks multiline offsets at logical-string cardinality", () => {
        const font = createTrueTypeFont(readFileSync(DEFAULT_FONT));
        const layout = buildOutlineTextLayout(["A\nV", "X"], font, {
            fontSize: 20,
        });

        expect(layout.textWidth).toHaveLength(2);
        expect(layout.stringIndex).toEqual(new Uint32Array([0, 0, 1]));
        expect(layout.yOffset[1]).toBeCloseTo(-layout.lineAdvance);
        expect(layout.textHeight[0]).toBeCloseTo(layout.lineAdvance * 2);
        expect(layout.descent).toBeCloseTo(
            (-font.descender * 20) / font.unitsPerEm
        );
    });

    test("keeps separate logical labels when their glyph layout repeats", () => {
        const font = createTrueTypeFont(readFileSync(DEFAULT_FONT));
        const label = "AV\nA ";
        const layout = buildOutlineTextLayout(
            [label, "", "X", label, ""],
            font,
            { fontSize: 20, lineHeight: 1.5, letterSpacing: 1 }
        );

        expect(layout.stringIndex).toEqual(
            new Uint32Array([0, 0, 0, 2, 3, 3, 3])
        );
        expect(layout.glyphIds.slice(4)).toEqual(layout.glyphIds.slice(0, 3));
        expect(layout.xOffset.slice(4)).toEqual(layout.xOffset.slice(0, 3));
        expect(layout.yOffset.slice(4)).toEqual(layout.yOffset.slice(0, 3));
        expect(layout.textWidth[3]).toBe(layout.textWidth[0]);
        expect(layout.textHeight[3]).toBe(layout.textHeight[0]);
        expect(layout.textWidth[4]).toBe(0);
        expect(layout.textHeight[4]).toBeCloseTo(layout.lineAdvance);
    });
});

test("aligns unequal lines inside one centered block", () => {
    const font = createTrueTypeFont(readFileSync(DEFAULT_FONT));
    const layout = buildOutlineTextLayout(["HH\nH", "H"], font, {
        fontSize: 10,
        multiline: { advance: 1.2, align: 0.5, baseline: 0.5 },
    });
    expect(layout.yOffset).toEqual(new Float32Array([6, 6, -6, 0]));
    expect(layout.xOffset[2] - layout.xOffset[3]).toBeCloseTo(
        (layout.textWidth[0] - layout.textWidth[1]) / 2
    );
    expect(layout.textHeight[0] - layout.textHeight[1]).toBeCloseTo(12);
});
