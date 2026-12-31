import { colorMapping, mergeConfigScopes } from "./mergeConfig.js";

/** @typedef {string | string[] | null | undefined} Style */
/** @typedef {import("../spec/config.js").GenomeSpyConfig} GenomeSpyConfig */
/** @typedef {Exclude<keyof GenomeSpyConfig, "background">} ConfigBucket */

/**
 * @param {Style} style
 * @returns {string[]}
 */
export function normalizeStyle(style) {
    if (!style) return [];
    return Array.isArray(style) ? style : [style];
}

/**
 * Resolve names in the consumer's scope, keeping their contributions separate.
 * Merging a list prematurely would lose intermediate resets of nested objects.
 *
 * @param {GenomeSpyConfig[]} scopes
 * @param {Style} style
 * @param {string[]} [path]
 * @returns {Generator<Record<string, any>>}
 */
function* expandStyles(scopes, style, path = []) {
    for (const name of normalizeStyle(style)) {
        if (path.includes(name)) {
            throw new Error(
                "Circular style reference: " + [...path, name].join(" → ")
            );
        }

        const definitions = scopes.map((scope) => scope.style?.[name]);
        const parents = definitions.findLast(
            (def) => def?.style !== undefined
        )?.style;
        if (parents) yield* expandStyles(scopes, parents, [...path, name]);

        for (const definition of definitions) {
            if (definition) yield definition;
        }
    }
}

/**
 * @param {GenomeSpyConfig[]} scopes
 * @param {Style} style
 */
export function getStyleMapping(scopes, style) {
    let mapping;
    for (const layer of expandStyles(scopes, style)) {
        mapping = colorMapping(layer, "scale style") ?? mapping;
    }
    return mapping;
}

/**
 * Keep scale expressions out of marks and guides sharing the same name.
 * @param {GenomeSpyConfig[]} scopes
 * @param {Style} style
 */
export function* getStyleLayers(scopes, style) {
    for (const definition of expandStyles(scopes, style)) {
        const layer = { ...definition };
        delete layer.style;
        delete layer.range;
        delete layer.scheme;
        yield layer;
    }
}

/**
 * @param {GenomeSpyConfig[]} scopes
 * @param {Style} style
 * @returns {import("../spec/config.js").StyleConfig}
 */
export function getConfiguredStyleConfig(scopes, style) {
    return mergeConfigScopes(getStyleLayers(scopes, style));
}

/**
 * Only the last reference in a given bucket is active. Keep direct properties
 * and guide resets at their original positions relative to other buckets.
 *
 * @param {GenomeSpyConfig[]} scopes
 * @param {ConfigBucket} key
 */
export function getBucketLayers(scopes, key) {
    /** @type {(Record<string, any> | undefined)[]} */
    const layers = scopes.map((scope) => scope[key]);
    return keepLastStyle(layers);
}

/**
 * @template {Record<string, any>} T
 * @param {(T | undefined)[]} layers
 */
export function keepLastStyle(layers) {
    const active = layers.findLastIndex((layer) => layer?.style !== undefined);
    for (let i = 0; i < active; i++) {
        if (layers[i]?.style) layers[i] = { ...layers[i], style: undefined };
    }
    return layers;
}

/**
 * Resolve ordered config buckets. A reset discards earlier style references
 * before expansion (even cyclic ones), preserving ordinary bucket properties.
 *
 * @param {GenomeSpyConfig[]} scopes
 * @param {(Record<string, any> | undefined)[]} buckets
 * @param {string | string[]} [style] Additional style names after the buckets.
 */
export function mergeStyledConfigs(scopes, buckets, style) {
    const reset = buckets.findLastIndex((bucket) => bucket?.style === null);
    const layers = buckets.flatMap((bucket, index) =>
        index > reset && bucket?.style
            ? [...getStyleLayers(scopes, bucket.style), bucket]
            : [bucket]
    );
    if (style) layers.push(...getStyleLayers(scopes, style));
    return mergeConfigScopes(layers);
}

/**
 * Resolve title properties for both layout and consumers of the unabridged
 * text. Visibility and fitting only affect the rendered title.
 * @param {GenomeSpyConfig[]} scopes
 * @param {import("../spec/title.js").Title} title
 * @param {import("../spec/config.js").TitleConfig} [defaults] Facet defaults.
 * @returns {import("../spec/title.js").Title}
 */
export function getConfiguredTitle(scopes, title, defaults) {
    const config = mergeStyledConfigs(scopes, getBucketLayers(scopes, "title"));
    const fallback = config.style === undefined ? "group-title" : undefined;
    const style = getConfiguredStyleConfig(scopes, title.style ?? fallback);
    return mergeConfigScopes([config, defaults, style, title]);
}
