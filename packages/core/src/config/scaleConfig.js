import {
    isColorChannel,
    isDiscreteChannel,
    isPositionalChannel,
} from "../encoder/channels.js";
import { getStyleMapping, keepLastStyle } from "./styleUtils.js";
import { mergeConfigScopes } from "./mergeConfig.js";

/** @type {Record<string, keyof import("../spec/config.js").ScaleConfig>} */
const COLOR_SCHEME_KEYS = {
    nominal: "nominalColorScheme",
    ordinal: "ordinalColorScheme",
    quantitative: "quantitativeColorScheme",
};

const HEATMAP_MARK_TYPES = new Set(["rect"]);
const NAMED_RANGE_KEYS = new Set([
    "shape",
    "size",
    "angle",
    "heatmap",
    "ramp",
    "diverging",
]);

/**
 * @param {unknown} scheme
 * @returns {scheme is import("../spec/scale.js").SchemeParams | string}
 */
function isConfiguredScheme(scheme) {
    return (
        typeof scheme == "string" ||
        (scheme != null && typeof scheme == "object")
    );
}

/**
 * @param {string} rangeName
 * @returns {rangeName is keyof import("../spec/config.js").RangeConfig}
 */
export function isConfigRangeName(rangeName) {
    return NAMED_RANGE_KEYS.has(rangeName);
}

/**
 * @param {import("../spec/config.js").GenomeSpyConfig[]} scopes
 * @param {string} rangeName
 * @returns {import("../spec/config.js").RangeConfig[keyof import("../spec/config.js").RangeConfig] | undefined}
 */
export function getConfiguredNamedRange(scopes, rangeName) {
    if (!isConfigRangeName(rangeName)) {
        return undefined;
    }

    const rangeConfig = getConfiguredRangeConfig(scopes);
    return rangeConfig[rangeName];
}

/** @param {import("../spec/config.js").ScaleConfig} scaleConfig */
function getBaseScaleConfig(scaleConfig) {
    const base = /** @type {Record<string, any>} */ ({ ...scaleConfig });
    for (const key of [
        "style",
        "nominal",
        "ordinal",
        "quantitative",
        "index",
        "locus",
        "nominalColorScheme",
        "ordinalColorScheme",
        "quantitativeColorScheme",
        // Deprecated aliases kept out of the resolved base scale object.
        "indexColorScheme",
        "locusColorScheme",
    ]) {
        delete base[key];
    }

    return base;
}

/**
 * @param {import("../spec/config.js").GenomeSpyConfig[]} scopes
 * @param {(import("../spec/scale.js").Scale | undefined)[]} buckets
 */
function defaultStyleMapping(scopes, buckets) {
    let mapping;
    for (const bucket of buckets) {
        if (!bucket) continue;
        // A later direct mapping restores normal direct-property resolution.
        if (bucket.range !== undefined || bucket.scheme !== undefined)
            mapping = undefined;
        else if (bucket.style)
            mapping = getStyleMapping(scopes, bucket.style) ?? mapping;
    }
    return mapping;
}

/**
 * @param {import("../spec/config.js").GenomeSpyConfig[]} scopes
 * @returns {import("../spec/config.js").RangeConfig}
 */
export function getConfiguredRangeConfig(scopes) {
    return mergeConfigScopes(scopes.map((scope) => scope.range));
}

/**
 * @param {import("../spec/config.js").GenomeSpyConfig[]} scopes
 * @param {object} options
 * @param {import("../spec/channel.js").Channel} options.channel
 * @param {import("../spec/channel.js").Type} options.dataType
 * @param {boolean} options.isExplicitDomain
 * @param {import("../spec/mark.js").MarkType[]} [options.markTypes]
 * @param {import("../spec/scale.js").Scale} [options.declaration]
 * @param {string[]} [options.style]
 * @returns {import("../spec/scale.js").Scale}
 */
export function getConfiguredScaleDefaults(
    scopes,
    { channel, dataType, isExplicitDomain, markTypes, declaration = {}, style }
) {
    // Preserve each active reference's scope before flattening direct properties.
    const general = keepLastStyle(scopes.map((scope) => scope.scale));
    const typed = keepLastStyle(scopes.map((scope) => scope.scale?.[dataType]));
    const buckets = general.flatMap((scale, i) => [scale, typed[i]]);
    /** @type {import("../spec/config.js").ScaleConfig} */
    const scaleConfig = mergeConfigScopes(buckets);
    const props = getBaseScaleConfig(scaleConfig);

    if (isExplicitDomain) props.zero = false;
    if (isPositionalChannel(channel) && props.nice === undefined)
        props.nice = !isExplicitDomain;

    if (
        isColorChannel(channel) &&
        declaration.range === undefined &&
        declaration.scheme === undefined
    ) {
        const mapping =
            (style && getStyleMapping(scopes, style)) ??
            defaultStyleMapping(scopes, buckets);
        if (mapping) {
            delete props.range;
            delete props.scheme;
            return Object.assign(props, mapping);
        }
    }

    const rangeConfig = getConfiguredRangeConfig(scopes);
    if (isColorChannel(channel) && props.scheme === undefined) {
        const schemeKey =
            COLOR_SCHEME_KEYS[dataType] ?? COLOR_SCHEME_KEYS.quantitative;
        let scheme = scaleConfig[schemeKey];
        if (dataType == "quantitative") {
            const useDiverging =
                declaration.domainMid !== undefined ||
                scaleConfig.domainMid !== undefined;

            // Mirror Vega-Lite defaults for quantitative color scales:
            // domainMid -> diverging, rect-like marks -> heatmap, others -> ramp.
            const rangeScheme = useDiverging
                ? rangeConfig.diverging
                : markTypes?.length &&
                    markTypes.every((markType) =>
                        HEATMAP_MARK_TYPES.has(markType)
                    )
                  ? rangeConfig.heatmap
                  : rangeConfig.ramp;

            if (isConfiguredScheme(rangeScheme)) scheme = rangeScheme;
        }
        if (isConfiguredScheme(scheme)) props.scheme = scheme;
    } else if (isDiscreteChannel(channel) && props.range === undefined) {
        if (channel == "shape") {
            props.range = rangeConfig.shape ?? [];
        } else if (channel == "direction") {
            props.range = ["forward", "reverse"];
        } else {
            props.range = [];
        }
    } else if (channel == "size" && props.range === undefined) {
        props.range = rangeConfig.size;
    } else if (channel == "angle" && props.range === undefined) {
        props.range = rangeConfig.angle;
    }

    return props;
}
