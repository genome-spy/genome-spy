import { physicalIndex, rowCount } from "../block.js";
import { bindScalar } from "../expressions/scalar.js";
import derivedFields from "../derivedFields.js";
import { fieldPath } from "../fields.js";
import { mapBlockField } from "../mapBlockField.js";
import { truncateText, DEFAULT_ELLIPSIS } from "../../../fonts/truncateText.js";

/** @param {import("../../../spec/transform.js").SizedTruncateTextParams} spec @param {import("./measureText.js").TextMeasure} measure @param {import("../expressions/scalar.js").ExpressionCompiler} [compile] @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
export function createTruncateText(
    { field, as = field, ellipsis = DEFAULT_ELLIPSIS, fontSize, limit },
    measure,
    compile,
    locate = fieldPath
) {
    const path = locate(field, "field");

    const size = bindScalar(fontSize, compile);
    const width = bindScalar(limit, compile);

    return {
        name: "truncateText",
        ...derivedFields([as], [path[0]]),
        parameters: [...new Set([...size.parameters, ...width.parameters])],
        run(table, values) {
            const pixels = width.read(values);
            const font = size.read(values);
            return mapBlockField(table, path, as, (block, read) => {
                const output = new Array(block.length);
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const value = read(row);
                    output[row] =
                        value == null
                            ? ""
                            : truncateText(
                                  String(value),
                                  pixels,
                                  measure,
                                  font,
                                  ellipsis
                              );
                }
                return output;
            });
        },
    };
}
