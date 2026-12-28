import { markDenseColumn } from "../columnar/fields.js";
import { bindCellReader } from "../columnar/nestedColumns.js";

/**
 * An overlapping descriptor field must match every emitted value in its file.
 * @param {import("../columnar/table.js").Columns} columns
 * @param {string} key
 * @param {import("../../spec/channel.js").Scalar} value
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

/**
 * Attach file context to a dense, unfiltered table after type conversion.
 * @param {import("../columnar/table.js").Block} block
 * @param {NonNullable<import("./urlDescriptor.js").UrlDescriptor["fields"]>} fields
 */
export function attachDescriptorColumns(block, fields) {
    if (!block.length) return block;
    const columns = Object.assign(Object.create(null), block.columns);
    for (const [key, value] of Object.entries(fields)) {
        if (Object.hasOwn(columns, key)) {
            checkDescriptorField(columns, key, value, 0, block.length);
        } else {
            const values = new Array(block.length).fill(value);
            markDenseColumn(values);
            columns[key] = values;
        }
    }
    return { ...block, columns };
}
