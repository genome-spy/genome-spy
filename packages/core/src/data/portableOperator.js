import {
    createAggregate,
    createAlignmentMismatches,
    createBin,
    createCollect,
    createCoverage,
    createFlatten,
    createFlattenCigar,
    createFlattenSequence,
    createFold,
    createFormula,
    createPileup,
    createProject,
    createStack,
    createWindow,
} from "./columnar/index.js";

/** @typedef {ReturnType<typeof import("./worker/region.js").portableTransform>} PortableSpec */

/**
 * Construct operators whose bindings are identical on the host and worker.
 * @param {Exclude<PortableSpec, {type:"filter" | "filterViewport" | "publish"}>} spec
 * @param {import("./columnar/expressions/compile.js").ExpressionCompiler} compile
 * @param {import("./columnar/fields.js").LocateField} locate
 * @param {Readonly<Record<string, string>>} [facetBindings]
 * @returns {import("./columnar/operator.js").Operator}
 */
export function createPortableOperator(spec, compile, locate, facetBindings) {
    const { type } = spec;
    switch (type) {
        case "aggregate":
            return createAggregate(spec, locate);
        case "alignmentMismatches":
            return createAlignmentMismatches(spec, locate);
        case "bin":
            return createBin(spec, compile, locate);
        case "collect":
            return createCollect(spec, locate);
        case "coverage":
            return createCoverage(spec, locate);
        case "flatten":
            return createFlatten(spec, locate);
        case "flattenCigar":
            return createFlattenCigar(spec, locate);
        case "flattenSequence":
            return createFlattenSequence(spec, locate);
        case "fold":
            return createFold(spec);
        case "formula":
            return createFormula(spec, compile, facetBindings);
        case "pileup":
            return createPileup(spec, locate);
        case "project":
            return createProject(spec, locate);
        case "stack":
            return createStack(spec, locate);
        case "window":
            return createWindow(spec, locate);
        default:
            void (/** @satisfies {never} */ (type));
            throw new Error(`Columnar transform "${type}" is not bound yet.`);
    }
}
