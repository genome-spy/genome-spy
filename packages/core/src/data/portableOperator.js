import * as columnar from "./columnar/index.js";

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
            return columnar.createAggregate(spec, locate);
        case "alignmentMismatches":
            return columnar.createAlignmentMismatches(spec, locate);
        case "bin":
            return columnar.createBin(spec, compile, locate);
        case "categoricalCoverage":
            return columnar.createCategoricalCoverage(spec, locate);
        case "collect":
            return columnar.createCollect(spec, locate);
        case "coverage":
            return columnar.createCoverage(spec, locate);
        case "flatten":
            return columnar.createFlatten(spec, locate);
        case "flattenCigar":
            return columnar.createFlattenCigar(spec, locate);
        case "flattenCompressedExons":
            return columnar.createFlattenCompressedExons(spec, locate);
        case "flattenDelimited":
            return columnar.createFlattenDelimited(spec, locate);
        case "flattenSequence":
            return columnar.createFlattenSequence(spec, locate);
        case "fold":
            return columnar.createFold(spec, locate);
        case "formula":
            return columnar.createFormula(spec, compile, facetBindings);
        case "joinaggregate":
            return columnar.createJoinAggregate(spec, locate);
        case "pileup":
            return columnar.createPileup(spec, locate);
        case "project":
            return columnar.createProject(spec, locate);
        case "regexExtract":
            return columnar.createRegexExtract(spec, locate);
        case "regexFold":
            return columnar.createRegexFold(spec);
        case "setIntersection":
            return columnar.createSetIntersection(spec, locate);
        case "stack":
            return columnar.createStack(spec, locate);
        case "window":
            return columnar.createWindow(spec, locate);
        default:
            void (/** @satisfies {never} */ (type));
            throw new Error(`Columnar transform "${type}" is not bound yet.`);
    }
}
