import {
    compactSparseBlock,
    mapBlocks,
    physicalIndex,
    rowCount,
} from "../block.js";
import { bindField, fieldPath } from "../fields.js";
import { bindScalar } from "../expressions/scalar.js";

/** @typedef {(text: string, fontSize?: number) => number} TextMeasure */
/** @param {import("../../../spec/transform.js").SizedMeasureTextParams} spec @param {TextMeasure} measure @param {import("../expressions/scalar.js").ExpressionCompiler} [compile] @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
export function createMeasureText(
    { field, fontSize, as },
    measure,
    compile,
    locate = fieldPath
) {
    const size = bindScalar(fontSize, compile);
    const path = locate(field, "field");
    return {
        name: "measureText",
        parameters: size.parameters,
        run(table, values) {
            const font = size.read(values);
            return mapBlocks(table, (input) => {
                const block = compactSparseBlock(input, 1);
                const text = bindField(block, path);
                const lengths = new Float64Array(block.length);
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const value = text(row);
                    lengths[row] = value == null ? 0 : measure(value, font);
                }
                return {
                    ...block,
                    columns: { ...block.columns, [as]: lengths },
                };
            });
        },
    };
}
