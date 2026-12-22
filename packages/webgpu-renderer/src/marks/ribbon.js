import RibbonProgram from "./programs/ribbonProgram.js";

/** @param {import("../index.d.ts").MarkConfig<"ribbon">} config */
function validateRibbon(config) {
    const { xEnd, x2End, yEnd, y2End } = config.channels;
    if (!(
        (xEnd && x2End && !yEnd && !y2End) ||
        (yEnd && y2End && !xEnd && !x2End)
    )) {
        throw new Error(
            "Ribbons require either xEnd and x2End or yEnd and y2End."
        );
    }
}

/**
 * @type {import("../index.d.ts").SeriesMarkDefinition<
 *   import("../index.d.ts").MarkConfig<"ribbon">,
 *   Record<string, import("../index.d.ts").TypedArray>,
 *   import("../index.d.ts").RibbonMarkProperties
 * >}
 */
export const ribbonMark = Object.freeze({
    type: "ribbon",
    seriesLayout(renderer, config) {
        validateRibbon(config);
        return RibbonProgram.seriesLayout(
            /** @type {any} */ (renderer),
            config
        );
    },
    createProgram(renderer, config, context) {
        validateRibbon(config);
        return new RibbonProgram(
            /** @type {any} */ (renderer),
            config,
            context
        );
    },
});
