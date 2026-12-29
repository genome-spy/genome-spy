/**
 * @typedef {import("../spec/font.js").FontStyle} FontStyle
 * @typedef {import("../spec/font.js").FontWeight} FontWeight
 * @typedef {{
 *     font?: string,
 *     fontStyle?: FontStyle,
 *     fontWeight?: FontWeight,
 * }} FontConfig
 * @typedef {{
 *     measureWidth: (text: string, fontSize: number) => number,
 *     getHeight: (fontSize: number) => number,
 * }} FontMeasurement
 * @typedef {{
 *     requestFont: (config: FontConfig) => FontMeasurement,
 *     waitUntilReady: () => Promise<void>,
 * }} TextMetricsProvider
 */

/**
 * Requests a font entry and registers asynchronous loading for custom fonts.
 *
 * @param {TextMetricsProvider} provider
 * @param {FontConfig} config
 */
export function requestFont(provider, config) {
    return provider.requestFont(config);
}

/**
 * @param {FontMeasurement} measurement
 * @param {string} text
 * @param {number} fontSize
 */
export function measureText(measurement, text, fontSize) {
    const lines = textLines(text);
    return {
        width: measureWidth(measurement, lines ?? text, fontSize),
        height: measurement.getHeight(fontSize) + extraHeight(lines, fontSize),
    };
}

/**
 * Returns the projected text extent along a layout direction after rotation.
 *
 * @param {{ width: number, height: number }} size
 * @param {number} angle
 * @param {"horizontal" | "vertical"} direction
 */
export function getProjectedTextExtent(size, angle, direction) {
    const radians = (angle * Math.PI) / 180;
    const absSin = Math.abs(Math.sin(radians));
    const absCos = Math.abs(Math.cos(radians));

    return direction == "vertical"
        ? size.width * absSin + size.height * absCos
        : size.width * absCos + size.height * absSin;
}

export const LINE_ADVANCE = 1.2;
export const LINE_BREAK = /[\r\n]/;

/** Keep the common case free of arrays. @param {string} text @param {boolean} [logo] */
export function textLines(text, logo = false) {
    if (!LINE_BREAK.test(text)) return;
    if (logo)
        throw new Error("Multiline text is unsupported with logoLetters.");
    return text.split(/\r\n?|\n/);
}

/** @param {string[] | undefined} lines @param {number} size */
export function extraHeight(lines, size) {
    return lines ? (lines.length - 1) * LINE_ADVANCE * size : 0;
}

/** @param {import("../spec/font.js").Baseline} baseline @param {number} span */
export function firstLineOffset(baseline, span) {
    return baseline === "top" ? 0 : baseline === "middle" ? -span / 2 : -span;
}

/** @param {FontMeasurement} font @param {string | string[]} text @param {number} size */
export function measureWidth(font, text, size) {
    if (!Array.isArray(text)) return font.measureWidth(text, size);
    let width = 0;
    for (const line of text)
        width = Math.max(width, font.measureWidth(line, size));
    return width;
}

/** Additional space beyond the consumer's existing one-line height.
 * @param {unknown} label @param {number} size
 */
export function labelSpan(label, size) {
    return typeof label === "string" ? extraHeight(textLines(label), size) : 0;
}
