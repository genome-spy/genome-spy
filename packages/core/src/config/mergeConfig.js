import { isObject } from "vega-util";

/**
 * @param {any} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
    // Expression references are atomic values: keep their authored identity.
    return (
        isObject(value) &&
        !Array.isArray(value) &&
        !("expr" in value && typeof value.expr === "string")
    );
}

/**
 * @param {Record<string, any>} value
 * @returns {Record<string, any>}
 */
function cloneObject(value) {
    /** @type {Record<string, any>} */
    const clone = {};
    for (const [key, entry] of Object.entries(value)) {
        clone[key] = cloneValue(entry);
    }
    return clone;
}

/**
 * @param {any} value
 * @returns {any}
 */
function cloneValue(value) {
    if (Array.isArray(value)) {
        return value.map(cloneValue);
    }

    if (isPlainObject(value)) {
        return cloneObject(value);
    }

    return value;
}

/**
 * @param {Record<string, any>} target
 * @param {Record<string, any>} source
 */
function mergeInto(target, source) {
    for (const [key, sourceValue] of Object.entries(source)) {
        if (sourceValue === undefined) {
            continue;
        }

        const targetValue = target[key];

        if (isPlainObject(sourceValue) && isPlainObject(targetValue)) {
            mergeInto(targetValue, sourceValue);
        } else {
            target[key] = cloneValue(sourceValue);
        }
    }

    return target;
}

/**
 * Deep merges configuration objects using "last scope wins" precedence.
 *
 * @param {Iterable<Record<string, any> | undefined>} scopes
 * @returns {Record<string, any>}
 */
export function mergeConfigScopes(scopes) {
    /** @type {Record<string, any>} */
    const merged = {};

    for (const scope of scopes) {
        if (!scope) {
            continue;
        }

        mergeInto(merged, scope);
    }

    return merged;
}

/** @typedef {import("../spec/config.js").GenomeSpyConfig} GenomeSpyConfig */

/**
 * A named style replaces its whole color mapping before the ordinary deep
 * merge. Other config dictionaries can use the same keys independently.
 * @param {(GenomeSpyConfig | undefined)[]} scopes
 * @returns {GenomeSpyConfig}
 */
export function mergeConfigs(scopes) {
    /** @type {GenomeSpyConfig} */
    const merged = {};
    for (const scope of scopes) {
        if (!scope) continue;
        for (const [name, style] of Object.entries(scope.style ?? {})) {
            const previous = merged.style?.[name];
            if (colorMapping(style, `style "${name}"`) && previous) {
                delete previous.range;
                delete previous.scheme;
            }
        }
        mergeInto(merged, scope);
    }
    return merged;
}

/**
 * @param {Pick<import("../spec/scale.js").Scale, "range" | "scheme">} props
 * @param {string} source
 */
export function colorMapping({ range, scheme }, source) {
    if (range !== undefined && scheme !== undefined) {
        throw new Error(`Cannot specify both range and scheme in ${source}.`);
    }
    if (range !== undefined) return { range };
    if (scheme !== undefined) return { scheme };
}
