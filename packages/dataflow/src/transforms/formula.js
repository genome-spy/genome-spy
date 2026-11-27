import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { compileColumnExpression } from "../expressions/compile.js";
import { preserveOrdering } from "../ordering.js";

/**
 * @param {{expr: string, as: string}} spec
 * @param {import("../expressions/compile.js").ExpressionCompiler} compile
 * @param {Readonly<Record<string, string>>} [facetBindings]
 * @returns {import("../graph.js").Operator}
 */
export function createFormula({ expr, as }, compile, facetBindings) {
    const expression = compileColumnExpression(expr, compile, facetBindings);
    return {
        name: "formula",
        parameters: expression.parameters,
        run(input, values) {
            const output = mapBlocks(input, (block, facet) => {
                const count = rowCount(block);
                const column = new Array(block.length);
                if (count) {
                    const evaluate = expression.bind(
                        block,
                        values,
                        facet.metadata
                    );
                    for (let i = 0; i < count; i++) {
                        const row = physicalIndex(block, i);
                        column[row] = evaluate(row);
                    }
                }
                return {
                    ...block,
                    columns: { ...block.columns, [as]: column },
                };
            });
            return preserveOrdering(input, output, as);
        },
    };
}
