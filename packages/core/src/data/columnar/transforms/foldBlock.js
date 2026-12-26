import { physicalIndex, rowCount } from "../block.js";
import { repeatedDictionary } from "../dictionaryColumn.js";
import { isFlatColumn, markDenseColumn } from "../fields.js";
import { allocateTypedColumn, bindCellReader } from "../nestedColumns.js";
import { repeatPattern, repeatValues } from "./repeatFields.js";

/**
 * One output row per label in each selected input row. Measures are
 * aligned by label. A missing input column produces undefined.
 * @param {import("../table.js").Block} block
 * @param {readonly string[]} labels
 * @param {(import("../table.js").Column | undefined)[][]} inputs
 * @param {boolean} encodeKey
 */
export function foldBlock(block, labels, inputs, encodeKey) {
    const count = rowCount(block);
    const width = labels.length;
    const length = count * width;
    const encoded = encodeKey && repeatedDictionary(length, labels);
    if (encoded) {
        for (let k = 0; k < width; k++) encoded.codes[k] = k;
        repeatPattern(encoded.codes, width);
    }
    const keys = encoded || repeatValues(labels, length);

    const values = inputs.map((sources) => {
        // Short inputs need undefined. Mixing typed and plain outputs in the
        // same multi-measure loop also slows down WebKit.
        const first = sources[0];
        const column =
            inputs.length === 1 &&
            ArrayBuffer.isView(first) &&
            sources.every(
                (c) =>
                    c?.constructor === first.constructor &&
                    c.length === block.length
            )
                ? allocateTypedColumn(first, length)
                : new Array(length);

        const flat = sources.every(isFlatColumn) ? sources : undefined;
        const readers = flat ? [] : sources.map(bindCellReader);
        let out = 0;
        for (let i = 0; i < count; i++) {
            const row = physicalIndex(block, i);
            if (flat) {
                for (let k = 0; k < width; k++) column[out++] = flat[k][row];
            } else {
                for (let k = 0; k < width; k++) column[out++] = readers[k](row);
            }
        }
        markDenseColumn(column);
        return column;
    });
    return { length, keys, values };
}
