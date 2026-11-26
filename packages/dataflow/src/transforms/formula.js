import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { compileColumnExpression } from "../expressions/compile.js";

/**
 * @param {{expr: string, as: string}} spec
 * @param {import("../expressions/compile.js").ExpressionCompiler} compile
 * @returns {import("../graph.js").Operator}
 */
export function createFormula({ expr, as }, compile) {
    const expression = compileColumnExpression(expr, compile);
    return {
        name: "formula",
        parameters: expression.parameters,
        run(input, values) {
            return mapBlocks(input, (block) => {
                const count = rowCount(block);
                const column = new Array(block.length);
                if (count) {
                    const evaluate = expression.bind(block, values);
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
        },
    };
}
