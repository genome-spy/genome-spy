import { annotateSpecError } from "../utils/specError.js";
import { getSpecLocation } from "../utils/specOrigin.js";
import { mergeConfigScopes } from "./mergeConfig.js";
import { INTERNAL_DEFAULT_CONFIG } from "./defaultConfig.js";
import { DEFAULT_THEME_NAME, resolveThemeSelection } from "./themes.js";

/**
 * @param {object} options
 * @param {import("../spec/config.js").GenomeSpyConfig} options.defaultConfig
 * @param {import("../spec/config.js").GenomeSpyConfig} [options.builtInTheme]
 * @param {import("../spec/config.js").GenomeSpyConfig} [options.theme]
 * @returns {import("../spec/config.js").GenomeSpyConfig[]}
 */
export function resolveBaseConfig({ defaultConfig, builtInTheme, theme }) {
    // Merging fallbacks into authored buckets makes their defaults look
    // explicit and masks properties supplied by the bucket's style.
    const base = mergeConfigScopes([defaultConfig, builtInTheme]);
    return theme ? [base, theme] : [base];
}

/**
 * @param {import("../spec/root.js").RootConfig["theme"]} [theme]
 * @param {import("../spec/config.js").GenomeSpyConfig} [overrides]
 */
export function resolveCoreBaseConfig(theme, overrides) {
    const selected = resolveThemeSelection(theme);
    return resolveBaseConfig({
        defaultConfig: INTERNAL_DEFAULT_CONFIG,
        builtInTheme: resolveThemeSelection(DEFAULT_THEME_NAME),
        theme:
            overrides && selected
                ? mergeConfigScopes([overrides, selected])
                : (selected ?? overrides),
    });
}

/** @typedef {{config?: import("../spec/config.js").ConfigSpec}} ConfigOwner */
/** @typedef {Pick<import("../types/viewContext.js").default, "namedConfigs" | "getSpecOrigin">} ConfigContext */

/**
 * An array contributes one scope, just like the equivalent object.
 * @param {ConfigOwner} spec
 * @param {ConfigContext} context
 * @returns {import("../spec/config.js").GenomeSpyConfig | undefined}
 */
export function normalizeConfig(spec, context) {
    const { config } = spec;
    if (config === undefined) return;

    /**
     * @param {string | import("../spec/config.js").GenomeSpyConfig} entry
     * @param {number} [index]
     */
    function resolve(entry, index) {
        if (typeof entry !== "string") return entry;
        const value = context.namedConfigs.get(entry);
        if (!value) {
            const path = index === undefined ? ["config"] : ["config", index];
            throw annotateSpecError(
                new Error(
                    `Unknown configuration "${entry}". Register it with the configs option.`
                ),
                getSpecLocation(spec, context.getSpecOrigin, path)
            );
        }
        return value;
    }

    return Array.isArray(config)
        ? mergeConfigScopes(config.map(resolve))
        : resolve(config);
}

/**
 * Normalize each side separately so each array represents one config.
 * @param {ConfigOwner} site
 * @param {ConfigOwner} imported
 * @param {ConfigContext} context
 * @returns {import("../spec/config.js").GenomeSpyConfig | undefined}
 */
export function resolveImportedSpecConfig(site, imported, context) {
    if (site.config === undefined && imported.config === undefined)
        return undefined;
    return mergeConfigScopes([
        normalizeConfig(imported, context),
        normalizeConfig(site, context),
    ]);
}
