import * as op from "../src/data/columnar/index.js";
import { compileExpression } from "../src/paramRuntime/expressionCompiler.js";

/** Only transforms authored by this fixture. Generated coordinate and
 * picking operators remain in the normal host view binding.
 * @param {import("../src/data/worker/region.js").WorkerSpec} spec
 * @returns {import("../src/data/columnar/graph.js").Operator}
 */
export function createPileupOperator(spec) {
    switch (spec.type) {
        case "filter":
            if ("expr" in spec) return op.createFilter(spec, compileExpression);
            break;
        case "formula":
            return op.createFormula(spec, compileExpression);
        case "identifier":
            return op.createIdentifier();
        case "collect":
            return op.createCollect(spec);
        case "pileup":
            return op.createPileup(spec);
        case "flattenCigar":
            return op.createFlattenCigar(spec);
        case "coverage":
            return op.createCoverage(spec);
        case "aggregate":
            return op.createAggregate(spec);
        case "alignmentMismatches":
            return op.createAlignmentMismatches(spec);
        case "window":
            return op.createWindow(spec);
        case "stack":
            return op.createStack(spec);
        case "lookup":
            return op.createLookup(spec, { self: spec.self });
        case "flattenSequence":
            return op.createFlattenSequence(spec);
    }
    throw Error("Unsupported pileup transform " + spec.type);
}
