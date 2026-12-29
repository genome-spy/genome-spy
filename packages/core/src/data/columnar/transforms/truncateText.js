import { physicalIndex, rowCount } from "../block.js";
import derivedFields from "../derivedFields.js";
import { fieldPath } from "../fields.js";
import { mapBlockField } from "../mapBlockField.js";
import { truncateText, DEFAULT_ELLIPSIS } from "../../../fonts/truncateText.js";

/** @param {import("../../../spec/transform.js").TruncateTextParams} spec @param {import("./measureText.js").TextMeasure} measure @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
export function createTruncateText(
    { field, as = field, ellipsis = DEFAULT_ELLIPSIS, fontSize, limit },
    measure,
    locate = fieldPath
) {
    const path = locate(field, "field");

    /** @param {unknown} text */
    const truncate = (text) =>
        text == null
            ? ""
            : truncateText(String(text), limit, measure, fontSize, ellipsis);

    return {
        name: "truncateText",
        ...derivedFields([as], [path[0]]),
        run(table) {
            return mapBlockField(table, path, as, (block, read) => {
                const output = new Array(block.length);
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    output[row] = truncate(read(row));
                }
                return output;
            });
        },
    };
}
