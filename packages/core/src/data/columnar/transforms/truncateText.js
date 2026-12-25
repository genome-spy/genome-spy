import {
    compactSparseBlock,
    mapBlocks,
    physicalIndex,
    rowCount,
} from "../block.js";
import { bindField, fieldPath } from "../fields.js";
import { truncateText, DEFAULT_ELLIPSIS } from "../kernels/truncateText.js";

/** @param {import("../../../spec/transform.js").TruncateTextParams} spec @param {import("./measureText.js").TextMeasure} measure @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
export function createTruncateText(
    { field, as = field, ellipsis = DEFAULT_ELLIPSIS, fontSize, limit },
    measure,
    locate = fieldPath
) {
    const path = locate(field, "field");
    return {
        name: "truncateText",
        run(table) {
            return mapBlocks(table, (input) => {
                const block = compactSparseBlock(input, 1);
                const read = bindField(block, path);
                const output = new Array(block.length);
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const text = read(row);
                    output[row] =
                        text == null
                            ? ""
                            : truncateText(
                                  String(text),
                                  limit,
                                  measure,
                                  fontSize,
                                  ellipsis
                              );
                }
                return {
                    ...block,
                    columns: { ...block.columns, [as]: output },
                };
            });
        },
    };
}
