import { mapBlocks, rowCount, separateRepeatedRows } from "../block.js";
import { compileColumnExpression } from "../expressions/compile.js";
import { markDenseColumn } from "../fields.js";
import { preserveOrdering } from "../ordering.js";

/**
 * @param {{expr: string, as: string}} spec
 * @param {import("../expressions/compile.js").ExpressionCompiler} compile
 * @param {Readonly<Record<string, string>>} [facetBindings]
 * @returns {import("../graph.js").Operator}
 */
export function createFormula({ expr, as }, compile, facetBindings) {
    const expression = compileColumnExpression(
        expr,
        compile,
        facetBindings,
        "formula"
    );
    const changes = { writtenFields: [as] };
    return {
        name: "formula",
        collectorProjection: {
            inputFields(demand) {
                if (demand === "*" || !expression.datumRoots) return "*";
                return demand
                    .difference(new Set([as]))
                    .union(expression.datumRoots);
            },
        },
        fieldOrigin: (field) => (field === as ? "output" : "input"),
        parameters: expression.parameters,
        indexedExpressionFields: expression.indexedFields,
        run(input, values) {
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

                if (Array.isArray(column))
                    markDenseColumn(column, block.selection);

                return {
                    ...block,
                    columns: { ...block.columns, [as]: column },
                };
            });
            return preserveOrdering(input, output, changes);
        },
    };
}
