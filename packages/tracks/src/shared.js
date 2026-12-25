/** @import { ExprRef } from "@genome-spy/core/spec/parameter.js" */
/** @import { UnitSpec } from "@genome-spy/core/spec/view.js" */

/** @param {string} url @param {string} source */
export function checkUrl(url, source) {
    if (typeof url !== "string" || !url.trim()) {
        throw new Error("A " + source + " URL is required.");
    }
}

/** @param {string | undefined} title */
export function trackTitle(title) {
    return title ? { title: { text: title, style: "track-title" } } : {};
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
