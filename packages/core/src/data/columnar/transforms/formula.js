import { mapBlocks, rowCount, separateRepeatedRows } from "../block.js";
import {
    dictionaryBudget,
    encodeStringColumn,
    isDictionaryColumn,
} from "../dictionaryColumn.js";
import { compileColumnExpression } from "../expressions/compile.js";
import { markDenseColumn } from "../fields.js";
import { preserveOrdering } from "../ordering.js";

/**
 * @param {{expr: string, as: string}} spec
 * @param {import("../expressions/compile.js").ExpressionCompiler} compile
 * @param {Readonly<Record<string, string>>} [facetBindings]
 * @param {(field: string) => number | undefined} [dictionaryHint] Demand on the next execution.
 * @returns {import("../graph.js").Operator}
 */
export function createFormula(
    { expr, as },
    compile,
    facetBindings,
    dictionaryHint
) {
    const expression = compileColumnExpression(
        expr,
        compile,
        facetBindings,
        "formula"
    );
    const changes = { writtenFields: [as] };
    return {
        name: "formula",
        parameters: expression.parameters,
        indexedExpressionFields: expression.indexedFields,
        dictionaryOutput: as,
        run(input, values) {
            const budget =
                (dictionaryHint?.(as) ?? 0) >= 2 && dictionaryBudget(true);
            const output = mapBlocks(input, (source, facet) => {
                const block = separateRepeatedRows(source);
                const count = rowCount(block);
                const prepared = count
                    ? expression.prepareBlock(block, values, facet.metadata)
                    : undefined;
                let column;
                if (prepared?.run) {
                    column = prepared.run();
                } else {
                    column = new Array(block.length);
                    if (prepared) {
                        const { evaluate } = prepared;
                        const selection = block.selection;
                        if (selection) {
                            for (const row of selection)
                                column[row] = evaluate(row);
                        } else {
                            for (let row = 0; row < count; row++)
                                column[row] = evaluate(row);
                        }
                    }
                }
                if (!isDictionaryColumn(column)) {
                    if (!block.selection) markDenseColumn(column);
                    if (budget && count === block.length) {
                        column = encodeStringColumn(column, budget) ?? column;
                    }
                }
                return {
                    ...block,
                    columns: { ...block.columns, [as]: column },
                };
            });
            return preserveOrdering(input, output, changes);
        },
    };
}
