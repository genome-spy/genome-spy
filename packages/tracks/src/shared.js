/** @import { ExprRef } from "@genome-spy/core/spec/parameter.js" */
/** @import { UnitSpec } from "@genome-spy/core/spec/view.js" */

/** @param {string} url @param {string} source */
export function checkUrl(url, source) {
    if (typeof url !== "string" || !url.trim()) {
        throw new Error("A " + source + " URL is required.");
    }
}

/** @typedef {{subtitle: string, [key: string]: unknown}} TrackInfo */

/** @param {{title?: string, subtitle?: string, trackInfo?: TrackInfo}} options */
export function trackTitle({ title, subtitle, trackInfo } = {}) {
    return {
        ...(trackInfo && {
            params: [{ name: "trackInfo", value: trackInfo, persist: false }],
        }),
        ...(title && {
            title: {
                text: title,
                style: trackInfo ? "hub-track-title" : "track-title",
                ...(subtitle !== undefined && { subtitle }),
            },
        }),
    };
}

/** @param {string | ExprRef} text @returns {UnitSpec} */
export function zoomHint(text) {
    return {
        name: "zoomHint",
        data: { values: [{}] },
        mark: { type: "text", style: "zoom-hint", text },
    };
}

/**
 * @param {string} as
 * @param {string} expr
 * @returns {import("@genome-spy/core/spec/transform.js").FormulaParams}
 */
export function formula(as, expr) {
    return { type: "formula", expr, as };
}
