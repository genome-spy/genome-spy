import { mergeConfigScopes } from "./mergeConfig.js";
import { INTERNAL_DEFAULT_CONFIG } from "./defaultConfig.js";
import { DEFAULT_THEME_NAME, resolveThemeSelection } from "./themes.js";

/**
 * @param {object} options
 * @param {import("../spec/config.js").GenomeSpyConfig} options.defaultConfig
 * @param {import("../spec/config.js").GenomeSpyConfig} [options.builtInTheme]
 * @param {import("../spec/config.js").GenomeSpyConfig} [options.theme]
 * @returns {import("../spec/config.js").GenomeSpyConfig}
 */
export function resolveBaseConfig({ defaultConfig, builtInTheme, theme }) {
    return /** @type {import("../spec/config.js").GenomeSpyConfig} */ (
        mergeConfigScopes([defaultConfig, builtInTheme, theme])
    );
}

/**
 * @param {import("../spec/root.js").RootConfig["theme"]} [theme]
 * @param {import("../spec/config.js").GenomeSpyConfig} [overrides]
 */
export function resolveCoreBaseConfig(theme, overrides) {
    return resolveBaseConfig({
        defaultConfig: INTERNAL_DEFAULT_CONFIG,
        builtInTheme: resolveThemeSelection(DEFAULT_THEME_NAME),
        theme: mergeConfigScopes([overrides, resolveThemeSelection(theme)]),
    });
}

/**
 * An array contributes one scope, just like the equivalent object.
 * @param {import("../spec/config.js").ConfigSpec} [config]
 * @returns {import("../spec/config.js").GenomeSpyConfig | undefined}
 */
export function normalizeConfig(config) {
    return Array.isArray(config) ? mergeConfigScopes(config) : config;
}

/**
 * Merges import-site config with imported root config.
 * Imported config has higher precedence.
 *
 * @param {import("../spec/config.js").ConfigSpec} [importConfig]
 * @param {import("../spec/config.js").ConfigSpec} [importedConfig]
 * @returns {import("../spec/config.js").GenomeSpyConfig | undefined}
 */
export function resolveImportedSpecConfig(importConfig, importedConfig) {
    if (!importConfig && !importedConfig) {
        return undefined;
    }

    return /** @type {import("../spec/config.js").GenomeSpyConfig} */ (
        mergeConfigScopes([
            normalizeConfig(importConfig),
            normalizeConfig(importedConfig),
        ])
    );
}
