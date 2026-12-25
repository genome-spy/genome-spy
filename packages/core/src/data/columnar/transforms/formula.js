import derivedFields from "../derivedFields.js";
import {
    compactSparseBlock,
    mapBlocks,
    rowCount,
    separateRepeatedRows,
} from "../block.js";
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
        collectorProjection: derivedFields([as], expression.datumRoots),
        fieldOrigin: (field) => (field === as ? "output" : "input"),
        parameters: expression.parameters,
        plainFields: expression.plainFields,
        run(input, values) {
            const output = mapBlocks(input, (source, facet) => {
                const block = separateRepeatedRows(
                    compactSparseBlock(source, 1)
                );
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
