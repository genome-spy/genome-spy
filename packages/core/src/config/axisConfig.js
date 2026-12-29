import { getBucketLayers, mergeStyledConfigs } from "./styleUtils.js";

/** @type {Record<import("../spec/channel.js").PrimaryPositionalChannel, keyof import("../spec/config.js").GenomeSpyConfig>} */
const CHANNEL_BUCKETS = {
    x: "axisX",
    y: "axisY",
};

/** @type {Record<import("../spec/axis.js").AxisOrient, keyof import("../spec/config.js").GenomeSpyConfig>} */
const ORIENT_BUCKETS = {
    top: "axisTop",
    bottom: "axisBottom",
    left: "axisLeft",
    right: "axisRight",
};

/** @type {Partial<Record<import("../spec/channel.js").Type, keyof import("../spec/config.js").GenomeSpyConfig>>} */
const TYPE_BUCKETS = {
    nominal: "axisNominal",
    ordinal: "axisOrdinal",
    quantitative: "axisQuantitative",
    index: "axisIndex",
    locus: "axisLocus",
};

/**
 * @param {import("../spec/config.js").GenomeSpyConfig[]} scopes
 * @param {object} options
 * @param {import("../spec/channel.js").PrimaryPositionalChannel} options.channel
 * @param {import("../spec/axis.js").AxisOrient} [options.orient]
 * @param {import("../spec/channel.js").Type} [options.type]
 * @param {string | string[] | null} [options.style]
 * @returns {import("../spec/config.js").AxisConfig}
 */
export function getConfiguredAxisDefaults(
    scopes,
    { channel, orient, type, style }
) {
    const general = getBucketLayers(scopes, "axis");
    const channels = getBucketLayers(scopes, CHANNEL_BUCKETS[channel]);
    const orientations =
        orient && getBucketLayers(scopes, ORIENT_BUCKETS[orient]);
    const types = type && getBucketLayers(scopes, TYPE_BUCKETS[type]);
    const buckets = scopes.flatMap((_, i) => [
        general[i],
        channels[i],
        orientations?.[i],
        types?.[i],
    ]);

    return mergeStyledConfigs(scopes, [...buckets, { style }]);
}
