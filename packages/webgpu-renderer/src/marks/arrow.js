import ArrowProgram from "./programs/arrowProgram.js";

export const ARROW_DIRECTIONS = Object.freeze({
    forward: 0,
    reverse: 1,
    both: 2,
    none: 3,
});

/**
 * @type {import("../index.d.ts").SeriesMarkDefinition<
 *   import("../index.d.ts").MarkConfig<"arrow">,
 *   Record<string, import("../index.d.ts").TypedArray>,
 *   import("../index.d.ts").ArrowMarkProperties
 * >}
 */
export const arrowMark = Object.freeze({
    type: "arrow",
    seriesLayout: ArrowProgram.seriesLayout.bind(ArrowProgram),
    createProgram(renderer, config, context) {
        return new ArrowProgram(/** @type {any} */ (renderer), config, context);
    },
});
