import RibbonProgram from "./programs/ribbonProgram.js";

/**
 * @type {import("../index.d.ts").MarkDefinition<
 *   import("../index.d.ts").MarkConfig<"ribbon">,
 *   Record<string, import("../index.d.ts").TypedArray>,
 *   import("../index.d.ts").RibbonMarkProperties
 * >}
 */
export const ribbonMark = Object.freeze({
    type: "ribbon",
    createProgram(renderer, config, context) {
        const { xEnd, x2End, yEnd, y2End } = config.channels;
        if (!(
            (xEnd && x2End && !yEnd && !y2End) ||
            (yEnd && y2End && !xEnd && !x2End)
        )) {
            throw new Error(
                "Ribbons require either xEnd and x2End or yEnd and y2End."
            );
        }
        return new RibbonProgram(
            /** @type {any} */ (renderer),
            config,
            context
        );
    },
});
