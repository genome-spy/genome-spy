import LinkProgram from "./programs/linkProgram.js";

/**
 * @type {import("../index.d.ts").SeriesMarkDefinition<
 *   import("../index.d.ts").MarkConfig<"link">,
 *   Record<string, import("../index.d.ts").TypedArray>,
 *   import("../index.d.ts").LinkMarkProperties
 * >}
 */
export const linkMark = Object.freeze({
    type: "link",
    seriesLayout: LinkProgram.seriesLayout.bind(LinkProgram),
    createProgram(renderer, config, context) {
        return new LinkProgram(/** @type {any} */ (renderer), config, context);
    },
});
