import { getBucketLayers, mergeStyledConfigs } from "./styleUtils.js";
import { mergeConfigScopes } from "./mergeConfig.js";

/**
 * Resolves complete-legend region layout from the destination collector.
 * Based on Vega's orientation-specific legend layout precedence:
 * https://github.com/vega/vega/blob/master/packages/vega-view-transforms/src/layout/legend.js
 *
 * @param {import("../spec/config.js").GenomeSpyConfig[]} scopes
 * @param {import("../spec/legend.js").LegendOrient} orient
 * @returns {Required<import("../spec/legend.js").LegendRegionLayout>}
 */
export function getConfiguredLegendRegionLayout(scopes, orient) {
    const layout = /** @type {import("../spec/legend.js").LegendLayout} */ (
        mergeConfigScopes(scopes.map((scope) => scope.legend?.layout))
    );
    const orientLayout = layout[orient];

    const external = ["left", "right", "top", "bottom"].includes(orient);

    return {
        anchor: orientLayout?.anchor ?? layout.anchor ?? "start",
        direction:
            orientLayout?.direction ??
            layout.direction ??
            (orient == "left" || orient == "right" ? "vertical" : "horizontal"),
        wrap: external && (orientLayout?.wrap ?? layout.wrap ?? true),
    };
}

/**
 * @param {import("../spec/config.js").GenomeSpyConfig[]} scopes
 * @param {import("../spec/legend.js").Legend | import("../spec/legend.js").LegendConfig} [legend]
 * @param {object} [options]
 * @param {boolean} [options.track]
 * @returns {import("../spec/legend.js").LegendConfig}
 */
export function getConfiguredLegendDefaults(scopes, legend, options = {}) {
    // The built-in track preset follows legend defaults. User legends can
    // override it without having to opt out of all track styling.
    const general = getBucketLayers(scopes, "legend");
    const track = options.track && getBucketLayers(scopes, "legendTrack");
    const buckets = track
        ? general.flatMap((bucket, i) =>
              i === 0 ? [bucket, track[i]] : [track[i], bucket]
          )
        : general;

    const defaults = mergeStyledConfigs(scopes, [...buckets, legend]);
    delete defaults.layout;
    return defaults;
}
