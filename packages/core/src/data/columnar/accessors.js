import { bindRowMaterializer } from "./block.js";
import { bindField, fieldPath } from "./fields.js";

/** @typedef {import("./block.js").Block} Block */
/** @typedef {import("../dataReadout.js").Datum} Datum */
/** @typedef {(index: number) => Datum} ReadRecord */
/** @typedef {(index: number) => import("../../spec/channel.js").Scalar} ReadValue */

/** Share a materialized record across fallback accessors for one physical row. @param {Block} block */
export function bindRecord(block) {
    let index = -1;
    /** @type {Datum} */
    let datum;
    /** @type {ReadRecord | undefined} */
    let read;
    return (/** @type {number} */ row) => {
        if (row !== index) {
            datum = (read ??= bindRowMaterializer(block))(row);
            index = row;
        }
        return datum;
    };
}

/**
 * @param {Block} block
 * @param {import("../../types/encoder.js").Accessor} accessor
 * @param {ReadRecord} readRecord
 * @returns {ReadValue}
 */
export function bindColumnarAccessor(block, accessor, readRecord) {
    const binding = accessor.fieldBinding;
    if (!binding) return (i) => accessor(readRecord(i));
    return bindAccessorField(block, binding);
}

/**
 * @param {Block} block
 * @param {NonNullable<import("../../types/encoder.js").Accessor["fieldBinding"]>} binding
 * @returns {ReadValue}
 */
export function bindAccessorField(block, binding) {
    const read = bindField(block, fieldPath(binding.field), binding.diagnostic);
    return binding.normalize
        ? (/** @type {number} */ i) => binding.normalize(read(i))
        : read;
}
