import RectProgram from "./programs/rectProgram.js";

/** @type {import("../index.d.ts").SeriesMarkDefinition<import("../index.d.ts").MarkConfig<"rect">>} */
export const rectMark = Object.freeze({
    type: "rect",
    seriesLayout: RectProgram.seriesLayout.bind(RectProgram),
    createProgram(renderer, config, context) {
        return new RectProgram(/** @type {any} */ (renderer), config, context);
    },
});
