import { textLines } from "./textMetrics.js";

export const DEFAULT_ELLIPSIS = "...";

/**
 * @param {string} text
 * @param {number | undefined} limit
 * @param {((text: string, fontSize?: number) => number) | undefined} measureWidth
 * @param {number} fontSize
 * @param {string} ellipsis
 * @returns {string}
 */
export function truncateText(text, limit, measureWidth, fontSize, ellipsis) {
    if (limit === undefined || !Number.isFinite(limit)) {
        return text;
    }

    if (limit <= 0) {
        return "";
    }

    const lines = textLines(text);
    if (lines)
        return lines
            .map((line) =>
                truncateText(line, limit, measureWidth, fontSize, ellipsis)
            )
            .join("\n");

    if (!measureWidth || measureWidth(text, fontSize) <= limit) {
        return text;
    }

    if (measureWidth(ellipsis, fontSize) > limit) {
        return "";
    }

    let low = 0;
    let high = text.length;
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (measureWidth(text.slice(0, mid) + ellipsis, fontSize) <= limit) {
            low = mid;
        } else {
            high = mid - 1;
        }
    }

    return text.slice(0, low) + ellipsis;
}
