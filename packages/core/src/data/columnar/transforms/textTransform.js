import { physicalIndex, rowCount } from "../block.js";
import { bindScalar } from "../expressions/scalar.js";
import derivedFields from "../derivedFields.js";
import { fieldPath } from "../fields.js";
import { mapBlockField } from "../mapBlockField.js";
import { truncateText, DEFAULT_ELLIPSIS } from "../../../fonts/truncateText.js";
import { wrapText } from "../../../fonts/wrapText.js";

/**
 * @param {import("../../../spec/transform.js").SizedTruncateTextParams | import("../../../spec/transform.js").SizedWrapTextParams} spec
 * @param {import("./measureText.js").TextMeasure} measure
 * @param {import("../expressions/scalar.js").ExpressionCompiler} [compile]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
export function createTextTransform(
    spec,
    measure,
    compile,
    locate = fieldPath
) {
    const { field, as = field, fontSize, limit } = spec;
    const path = locate(field, "field");

    const size = bindScalar(fontSize, compile);
    const width = bindScalar(limit, compile);

    return {
        name: spec.type,
        ...derivedFields([as], [path[0]]),
        parameters: [...new Set([...size.parameters, ...width.parameters])],
        run(table, values) {
            const pixels = width.read(values);
            const font = size.read(values);
            if (spec.type === "wrapText" && !Number.isFinite(pixels)) {
                throw new Error("wrapText requires a finite limit.");
            }
            /** @type {(text: string) => string} */
            const fit =
                spec.type === "wrapText"
                    ? (text) => wrapText(text, pixels, measure, font)
                    : (text) =>
                          truncateText(
                              text,
                              pixels,
                              measure,
                              font,
                              spec.ellipsis ?? DEFAULT_ELLIPSIS
                          );

            return mapBlockField(table, path, as, (block, read) => {
                const output = new Array(block.length);
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const value = read(row);
                    output[row] = value == null ? "" : fit(String(value));
                }
                return output;
            });
        },
    };
}
