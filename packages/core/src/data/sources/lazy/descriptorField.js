import { bindCellReader } from "../../columnar/nestedColumns.js";

/**
 * An overlapping descriptor field must match every emitted value in its file.
 * @param {import("../../columnar/block.js").Columns} columns
 * @param {string} key
 * @param {import("../../../spec/channel.js").Scalar} value
 * @param {number} first
 * @param {number} end
 */
export function checkDescriptorField(columns, key, value, first, end) {
    const read = Object.hasOwn(columns, key) && bindCellReader(columns[key]);
    for (let i = first; i < end; i++) {
        if (!read || read(i) !== value) {
            throw new Error(
                'Descriptor field "' + key + '" conflicts with loaded datum.'
            );
        }
    }
}
