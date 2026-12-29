import { mergeConfigScopes } from "./mergeConfig.js";
import { getStyleLayers } from "./styleUtils.js";

/**
 * @param {import("../spec/config.js").GenomeSpyConfig[]} scopes
 * @param {import("../spec/view.js").ViewBackground} [explicitViewBackground]
 * @returns {import("../spec/view.js").ViewBackground}
 */
export function getConfiguredViewBackground(scopes, explicitViewBackground) {
    // Apply the active preset at its declaration. Earlier cell properties
    // outrank the preset but remain subject to nearer view defaults.
    const cells = scopes.map((scope) => scope.style?.cell);
    const active = cells.findLastIndex((cell) => cell?.style !== undefined);
    const layers = [];
    for (const [index, scope] of scopes.entries()) {
        layers.push(scope.view);
        if (index === active) {
            const preset = mergeConfigScopes(
                getStyleLayers(scopes, cells[index].style)
            );
            const inherited = mergeConfigScopes(cells.slice(0, index));
            for (const key of Object.keys(inherited)) delete preset[key];
            layers.push(preset);
        }
        if (cells[index]) layers.push({ ...cells[index], style: undefined });
    }

    return mergeConfigScopes([
        ...layers,
        ...getStyleLayers(scopes, explicitViewBackground?.style),
        explicitViewBackground,
    ]);
}
