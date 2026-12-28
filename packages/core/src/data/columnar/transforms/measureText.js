import { physicalIndex, rowCount } from "../block.js";
import derivedFields from "../derivedFields.js";
import { fieldPath } from "../fields.js";
import { mapBlockField } from "../mapBlockField.js";
import { bindScalar } from "../expressions/scalar.js";

/** @typedef {(text: string, fontSize?: number) => number} TextMeasure */
/** @param {import("../../../spec/transform.js").SizedMeasureTextParams} spec @param {TextMeasure} measure @param {import("../expressions/scalar.js").ExpressionCompiler} [compile] @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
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
        ...derivedFields([as], [path[0]]),
        parameters: size.parameters,
        run(table, values) {
            const font = size.read(values);
            return mapBlockField(table, path, as, (block, text) => {
                const lengths = new Float64Array(block.length);
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const value = text(row);
                    lengths[row] = value == null ? 0 : measure(value, font);
                }
                return lengths;
            });
        },
    };
}
