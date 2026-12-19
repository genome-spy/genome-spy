import {
    createFilter,
    createBin,
    createPublish,
    createAggregate,
} from "../src/data/columnar/index.js";
import {
    makeSelectionTestExpression,
    isSelectionActive,
    isIntervalSelection,
} from "../src/selection/selection.js";
import { compileExpression } from "../src/paramRuntime/expressionCompiler.js";
import { buildRunner } from "./region.js";

/** Only the two-dimensional brush demos use this operator set.
 * @param {ReturnType<typeof import("./region.js").workerRecipe>} recipe
 * @param {unknown[]} initial
 */
export function buildBrushRunner(recipe, initial) {
    return buildRunner(recipe, (spec, slots) => {
        switch (spec.type) {
            case "bin":
                return createBin(spec);
            case "publish":
                return createPublish(spec);
            case "aggregate":
                return createAggregate(spec);
            case "filter": {
                if (!("param" in spec)) break;
                // The first capture supplies the selection shape. Later invocations
                // read the live value from this filter's own parameter slot.
                const brush =
                    /** @type {import("../src/types/selectionTypes.js").Selection} */ (
                        initial[slots[spec.param]]
                    );
                if (!isIntervalSelection(brush)) break;
                return createFilter(
                    {
                        expr: makeSelectionTestExpression(spec, brush),
                        interval: spec,
                        acceptsAllRows: (values) =>
                            (spec.empty ?? true) &&
                            !isSelectionActive(
                                /** @type {typeof brush} */ (values[spec.param])
                            ),
                    },
                    compileExpression
                );
            }
        }
        throw Error("Unsupported brush operation " + spec.type);
    });
}
