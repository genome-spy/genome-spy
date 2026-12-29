import { mergeStyledConfigs, normalizeStyle } from "./styleUtils.js";

/**
 * @param {import("../spec/config.js").GenomeSpyConfig[]} scopes
 * @param {import("../spec/mark.js").MarkType} markType
 * @param {string | string[] | undefined} style
 * @returns {Record<string, any>}
 */
export function getConfiguredMarkDefaults(scopes, markType, style) {
    // Match Vega-Lite-like behavior: mark-type style (e.g. "point") is always
    // part of style resolution, and explicit mark.style entries augment it.
    const styles = [markType, ...normalizeStyle(style)];

    return mergeStyledConfigs(
        scopes,
        [
            ...scopes.map((scope) => scope.mark),
            ...scopes.map((scope) => scope[markType]),
        ],
        styles
    );
}
