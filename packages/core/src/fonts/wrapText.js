import { textLines } from "./textMetrics.js";

/**
 * Greedily wrap a label at horizontal whitespace, keeping oversized words whole.
 * @param {string} text
 * @param {number} limit
 * @param {import("./textMetrics.js").FontMeasurement["measureWidth"]} measure
 * @param {number} size
 */
export function wrapText(text, limit, measure, size) {
    if (limit <= 0) return "";

    let changed = false;

    /** @param {string} line */
    function wrapLine(line) {
        if (measure(line, size) <= limit) return line;

        let result = "";
        let prefix = {};
        let start = 0;
        let end = 0;
        // Include trailing whitespace in the final candidate. The first
        // candidate starts at zero to retain any indentation.
        for (const word of line.matchAll(/[^ \t]+(?:[ \t]+$)?/g)) {
            const next = word.index + word[0].length;
            if (end && measure(line.slice(start, next), size, prefix) > limit) {
                changed = true;
                result += line.slice(start, end) + "\n";
                start = word.index;
                prefix = {};
            }
            end = next;
        }
        return result + line.slice(start);
    }

    const lines = textLines(text);
    if (!lines) return wrapLine(text);
    const wrapped = lines.map(wrapLine);
    return changed ? wrapped.join("\n") : text;
}
