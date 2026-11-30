import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { compileColumnExpression } from "../expressions/compile.js";
import { preserveOrdering } from "../ordering.js";

/**
 * @param {{expr: string}} spec
 * @param {import("../expressions/compile.js").ExpressionCompiler} compile
 * @param {Readonly<Record<string, string>>} [facetBindings]
 * @returns {import("../graph.js").Operator}
 */
export function createFilter({ expr }, compile, facetBindings) {
    const expression = compileColumnExpression(
        expr,
        compile,
        facetBindings,
        "filter"
    );
    return {
        name: "filter",
        parameters: expression.parameters,
        indexedExpressionFields: expression.indexedFields,
        run(input, values) {
            const output = mapBlocks(input, (block, facet) => {
                const count = rowCount(block);
                if (!count) return block;
                const prepared = expression.prepareBlock(
                    block,
                    values,
                    facet.metadata
                );
                let selection;
                if (prepared.run) {
                    selection = prepared.run();
                } else {
                    const positions = new Uint32Array(count);
                    let size = 0;
                    for (let i = 0; i < count; i++) {
                        const row = physicalIndex(block, i);
                        if (prepared.evaluate(row)) positions[size++] = row;
                    }
                    selection =
                        size === count
                            ? positions
                            : positions.subarray(0, size);
                }
                return selection.length === count
                    ? block
                    : { ...block, selection };
            });
            return preserveOrdering(input, output, { filtered: true });
        },
    };
}
