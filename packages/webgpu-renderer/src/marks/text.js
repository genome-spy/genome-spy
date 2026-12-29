import TextProgram from "./programs/textProgram.js";
import { isTrueTypeFont } from "../fonts/outlineTextLayout.js";
import { resolveTextEffectFlags } from "./programs/textRenderItems.js";

/** @type {WeakMap<object, number>} */
const fontIds = new WeakMap();
let nextFontId = 0;

/** @param {import("../index.d.ts").MarkConfig<"text">} config */
function getOutlineProgramKey(config) {
    if (!isTrueTypeFont(config.font)) {
        throw new TypeError("Text marks require a TrueType outline font.");
    }
    const { font, channels, multiline } = config;
    let id = fontIds.get(font);
    if (id === undefined) {
        id = nextFontId++;
        fontIds.set(font, id);
    }
    // Layout is baked into the glyphs. Do not retain a key per slider value.
    const key = `${id}:${resolveTextEffectFlags(channels)}`;
    return multiline
        ? `${key}:${multiline.advance}:${multiline.align}:${multiline.baseline}`
        : key;
}

/**
 * @type {import("../index.d.ts").MarkDefinition<
 *   import("../index.d.ts").MarkConfig<"text">,
 *   import("../index.d.ts").TextSeries,
 *   import("../index.d.ts").TextMarkProperties
 * >}
 */
export const textMark = Object.freeze({
    type: "text",
    getProgramKey: getOutlineProgramKey,
    createProgram(renderer, config, context) {
        return new TextProgram(/** @type {any} */ (renderer), config, context);
    },
});
