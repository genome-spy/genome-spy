/**
 * Measures one logical line without constructing glyph geometry.
 *
 * @param {import("./trueTypeFont.js").TrueTypeFont} font
 * @param {string} text
 * @param {number} fontSize
 * @param {{ length?: number, width?: number, lastGlyphId?: number }} [prefix]
 */
export function measureTrueTypeLineWidth(font, text, fontSize, prefix) {
    let width = prefix?.width ?? 0;
    let previous = prefix?.lastGlyphId;
    for (const character of prefix ? text.slice(prefix.length) : text) {
        const glyph = font.getGlyph(character);
        width += glyph.advanceWidth;
        if (previous !== undefined) {
            const pair = font.getPairAdjustment(previous, glyph.glyphId);
            width += pair.firstAdvance + pair.secondAdvance;
        }
        previous = glyph.glyphId;
    }

    if (prefix) {
        prefix.length = text.length;
        prefix.width = width;
        prefix.lastGlyphId = previous;
    }
    return (width * fontSize) / font.unitsPerEm;
}
