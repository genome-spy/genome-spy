export const OUTLINE_ATLAS_OPTIONS = Object.freeze({
    tileSize: 128,
    shapePadding: 24,
    spread: 24,
    gutter: 1,
    tightPacking: true,
});

const MAX_CACHED_STRINGS = 256;

/**
 * @param {unknown} value
 * @returns {value is import("./trueTypeFont.js").TrueTypeFont}
 */
export function isTrueTypeFont(value) {
    if (typeof value !== "object" || value === null) {
        return false;
    }
    const candidate = /** @type {Record<string, unknown>} */ (value);
    return (
        typeof candidate.getGlyph === "function" &&
        typeof candidate.getPairAdjustment === "function" &&
        typeof candidate.unitsPerEm === "number"
    );
}

/**
 * @typedef {object} OutlineGlyph
 * @property {number} glyphId
 * @property {string} path
 * @property {import("./trueTypeFont.js").TrueTypeBounds} bounds
 * @property {number} tileWidth
 * @property {number} tileHeight
 */

/**
 * Build renderer-local glyph instances while preserving logical-string
 * cardinality. Empty-outline glyphs still advance the pen but emit no quad.
 *
 * @param {string[]} strings
 * @param {import("./trueTypeFont.js").TrueTypeFont} font
 * @param {{ fontSize?: number, lineHeight?: number, multiline?: import("../index.js").TextMarkOptions["multiline"], letterSpacing?: number }} [options]
 */
export function buildOutlineTextLayout(strings, font, options = {}) {
    const fontSize = options.fontSize ?? 12;
    const lineHeight = options.lineHeight ?? 1;
    const letterSpacing = options.letterSpacing ?? 0;
    const unitsPerEm = font.unitsPerEm;
    const scale = fontSize / unitsPerEm;
    const letterSpacingUnits = letterSpacing / scale;
    const block = options.multiline;
    const lineAdvance =
        (font.ascender - font.descender + font.lineGap) * scale * lineHeight;
    /** @type {number[]} */
    const glyphIds = [];
    const stringIndex = [];
    /** @type {number[]} */
    const xOffset = [];
    /** @type {number[]} */
    const yOffset = [];
    const textWidth = new Float32Array(strings.length);
    const textHeight = new Float32Array(strings.length);
    /** @type {OutlineGlyph[]} */
    const outlineGlyphs = [];
    /** @type {Array<number | undefined>} */
    const pathIndexByGlyphId = new Array(font.glyphCount);
    const shapePixels =
        OUTLINE_ATLAS_OPTIONS.tileSize - OUTLINE_ATLAS_OPTIONS.shapePadding * 2;
    const atlasScale = shapePixels / unitsPerEm;

    // Each entry points to glyphs already emitted with these layout settings.
    /** @type {Map<string, {start: number, end: number, textIndex: number}> | undefined} */
    let cache = strings.length > 1 ? new Map() : undefined;
    let reused = false;
    for (let textIndex = 0; textIndex < strings.length; textIndex++) {
        const text = strings[textIndex];
        const previous = cache?.get(text);
        if (previous) {
            reused = true;
            for (let i = previous.start; i < previous.end; i++) {
                glyphIds.push(glyphIds[i]);
                stringIndex.push(textIndex);
                xOffset.push(xOffset[i]);
                yOffset.push(yOffset[i]);
            }
            textWidth[textIndex] = textWidth[previous.textIndex];
            textHeight[textIndex] = textHeight[previous.textIndex];
            continue;
        }

        const start = glyphIds.length;
        const lines = text.split("\n");
        const multiline = lines.length > 1 && block;
        const advance = multiline ? block.advance * fontSize : lineAdvance;
        const span = (lines.length - 1) * advance;
        const first = multiline ? span * block.baseline : 0;
        let maxWidth = 0;
        for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
            const lineStart = glyphIds.length;
            const glyphs = Array.from(lines[lineIndex], (character) =>
                font.getGlyph(character)
            );
            const adjustments = glyphs.map(() => ({
                placement: 0,
                advance: 0,
            }));
            for (let index = 0; index + 1 < glyphs.length; index++) {
                const pair = font.getPairAdjustment(
                    glyphs[index].glyphId,
                    glyphs[index + 1].glyphId
                );
                adjustments[index].placement += pair.firstPlacement;
                adjustments[index].advance += pair.firstAdvance;
                adjustments[index + 1].placement += pair.secondPlacement;
                adjustments[index + 1].advance += pair.secondAdvance;
            }

            let pen = 0;
            for (let index = 0; index < glyphs.length; index++) {
                const glyph = glyphs[index];
                const adjustment = adjustments[index];
                if (glyph.path !== null && glyph.bounds !== null) {
                    let pathIndex = pathIndexByGlyphId[glyph.glyphId];
                    if (pathIndex === undefined) {
                        const width = glyph.bounds.xMax - glyph.bounds.xMin;
                        const height = glyph.bounds.yMax - glyph.bounds.yMin;
                        const tileWidth = Math.max(
                            1,
                            Math.ceil(
                                width * atlasScale +
                                    OUTLINE_ATLAS_OPTIONS.shapePadding * 2
                            )
                        );
                        const tileHeight = Math.max(
                            1,
                            Math.ceil(
                                height * atlasScale +
                                    OUTLINE_ATLAS_OPTIONS.shapePadding * 2
                            )
                        );
                        pathIndex = outlineGlyphs.length;
                        outlineGlyphs.push({
                            glyphId: glyph.glyphId,
                            path: glyph.path,
                            bounds: glyph.bounds,
                            tileWidth,
                            tileHeight,
                        });
                        pathIndexByGlyphId[glyph.glyphId] = pathIndex;
                    }
                    const outline = outlineGlyphs[pathIndex];
                    const centerX =
                        (glyph.bounds.xMin + glyph.bounds.xMax) * 0.5;
                    const tileLeft =
                        centerX - (outline.tileWidth / atlasScale) * 0.5;
                    glyphIds.push(pathIndex);
                    stringIndex.push(textIndex);
                    xOffset.push(
                        (pen + adjustment.placement + tileLeft) * scale
                    );
                    yOffset.push(first - lineIndex * advance);
                }
                pen +=
                    glyph.advanceWidth +
                    adjustment.advance +
                    letterSpacingUnits;
            }
            const lineWidth =
                glyphs.length > 0 ? pen * scale - letterSpacing : 0;
            if (multiline) {
                for (let j = lineStart; j < xOffset.length; j++)
                    xOffset[j] -= lineWidth * block.align;
            }
            maxWidth = Math.max(maxWidth, lineWidth);
        }
        // The shader anchors the complete block. Align each line within it.
        if (multiline) {
            for (let j = start; j < xOffset.length; j++)
                xOffset[j] += maxWidth * block.align;
        }
        textWidth[textIndex] = maxWidth;
        textHeight[textIndex] = lineAdvance + span;

        if (cache && cache.size < MAX_CACHED_STRINGS) {
            cache.set(text, { start, end: glyphIds.length, textIndex });
            // Stop hashing labels when the cache fills without finding reuse.
            if (!reused && cache.size === MAX_CACHED_STRINGS) cache = undefined;
        }
    }

    return {
        glyphIds: Uint32Array.from(glyphIds),
        stringIndex: Uint32Array.from(stringIndex),
        xOffset: Float32Array.from(xOffset),
        yOffset: Float32Array.from(yOffset),
        textWidth,
        textHeight,
        fontSize,
        lineAdvance,
        ascent: font.ascender * scale,
        // TrueType descenders are signed, while layout descent is a positive
        // distance below the alphabetic baseline.
        descent: -font.descender * scale,
        outlineGlyphs,
    };
}
