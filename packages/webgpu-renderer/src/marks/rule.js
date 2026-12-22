import RuleProgram from "./programs/ruleProgram.js";

/** @type {import("../index.d.ts").SeriesMarkDefinition<import("../index.d.ts").MarkConfig<"rule">>} */
export const ruleMark = Object.freeze({
    type: "rule",
    seriesLayout: RuleProgram.seriesLayout.bind(RuleProgram),
    createProgram(renderer, config, context) {
        return new RuleProgram(/** @type {any} */ (renderer), config, context);
    },
});
