import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { bindField, fieldPath } from "../fields.js";
import { pairMoments } from "../kernels/pairMoments.js";
import { createFormula } from "./formula.js";

/**
 * @param {import("../../../spec/transform.js").PairwiseParams} spec
 * @param {import("../expressions/compile.js").ExpressionCompiler} compile
 * @param {Readonly<Record<string, string>>} [facetBindings]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
 */
export function createPairwise(
    { field, as, expr },
    compile,
    facetBindings,
    locate = fieldPath
) {
    const path = locate(field, "field");
    const formula = createFormula(
        { expr, as: "value" },
        compile,
        facetBindings
    );

    return {
        name: "pairwise",
        parameters: formula.parameters,
        run(table, values) {
            return mapBlocks(table, (block, facet) => {
                const read = bindField(block, path);
                const output = new Array(block.length);
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const moments = pairMoments(read(row));
                    const input = [{ ...facet, blocks: [moments] }];
                    const result = formula.run(input, values, {})[0].blocks[0];
                    output[row] = {
                        value: result.columns.value,
                        count: moments.columns.n,
                    };
                }
                return {
                    ...block,
                    columns: { ...block.columns, [as]: output },
                };
            });
        },
    };
}
