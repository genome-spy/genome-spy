import derivedFields from "../derivedFields.js";
import {
    mapBlocks,
    physicalIndex,
    rowCount,
    prepareRowOutputs,
} from "../block.js";
import { compileColumnExpression } from "../expressions/compile.js";
import { markDenseColumn } from "../fields.js";
import { preserveOrdering } from "../ordering.js";

/**
 * @param {Pick<import("../../../spec/transform.js").FormulaParams, "expr" | "as">} spec
 * @param {import("../expressions/compile.js").ExpressionCompiler} compile
 * @param {Readonly<Record<string, string>>} [facetBindings]
 * @returns {import("../operator.js").Operator}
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
                const block = prepareRowOutputs(source, 1);
                const count = rowCount(block);
                const prepared = count
                    ? expression.prepareBlock(block, values, facet.metadata)
                    : undefined;
                let column;
                if (prepared?.run) {
                    column = prepared.run();
                } else {
                    column = new Array(block.length);
                    for (let i = 0; i < count; i++) {
                        const row = physicalIndex(block, i);
                        column[row] = prepared.evaluate(row);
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
