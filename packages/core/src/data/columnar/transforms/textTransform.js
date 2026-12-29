import { physicalIndex, rowCount } from "../block.js";
import { bindScalar } from "../expressions/scalar.js";
import derivedFields from "../derivedFields.js";
import { bindField, fieldPath } from "../fields.js";
import { mapBlockField } from "../mapBlockField.js";
import { truncateText } from "../../../fonts/truncateText.js";
import { wrapText } from "../../../fonts/wrapText.js";

/**
 * @param {import("../../../spec/transform.js").SizedTruncateTextParams | import("../../../spec/transform.js").SizedWrapTextParams} spec
 * @param {import("../../../fonts/textMetrics.js").FontMeasurement["measureWidth"]} measure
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
    const wrap = spec.type === "wrapText";
    const fit = wrap ? wrapText : truncateText;
    const ellipsis = wrap ? undefined : spec.ellipsis;
    const path = locate(field, "field");

    const size = bindScalar(fontSize, compile);
    const limitPath =
        typeof limit === "string" ? locate(limit, "limit") : undefined;
    const width = bindScalar(
        typeof limit === "string" ? undefined : limit,
        compile
    );

    return {
        name: spec.type,
        ...derivedFields([as], limitPath ? [path[0], limitPath[0]] : [path[0]]),
        parameters: [...new Set([...size.parameters, ...width.parameters])],
        run(table, values) {
            const sharedWidth = width.read(values);
            const font = size.read(values);
            if (wrap && !limitPath && !Number.isFinite(sharedWidth)) {
                throw new Error("wrapText requires a finite limit.");
            }

            return mapBlockField(table, path, as, (block, read) => {
                const readWidth = limitPath && bindField(block, limitPath);
                const output = new Array(block.length);
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const pixels = readWidth ? readWidth(row) : sharedWidth;
                    if (readWidth && !Number.isFinite(pixels)) {
                        throw new Error(
                            `${spec.type} requires a finite limit in field "${limit}".`
                        );
                    }
                    const text = String(read(row) ?? "");
                    output[row] =
                        text && fit(text, pixels, measure, font, ellipsis);
                }
                return output;
            });
        },
    };
}
