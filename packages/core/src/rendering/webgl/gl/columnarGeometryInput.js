import ColumnarReadout from "../../../data/columnarReadout.js";
import { materializeRow } from "../../../data/columnar/block.js";
import { bindField, fieldPath } from "../../../data/columnar/fields.js";
import { annotateSpecError } from "../../../utils/specError.js";

/** @typedef {import("../../../data/columnar/block.js").Block} Block */
/** @typedef {import("../../../data/dataReadout.js").Datum} Datum */
/** @typedef {(index: number) => Datum} ReadRecord */
/** @typedef {(index: number) => import("../../../spec/channel.js").Scalar} ReadValue */

/** @param {import("../../../data/dataReadout.js").DataReadout} readout */
export function getGeometrySnapshot(readout) {
    return readout instanceof ColumnarReadout ? readout.snapshot : undefined;
}

/** Share a materialized record across fallback accessors for one physical row. @param {Block} block */
export function bindRecord(block) {
    let index = -1;
    /** @type {Datum} */
    let datum;
    return (/** @type {number} */ row) => {
        if (row !== index) {
            datum = materializeRow(block, row);
            index = row;
        }
        return datum;
    };
}

/**
 * @param {Block} block
 * @param {import("../../../types/encoder.js").Accessor} accessor
 * @param {ReadRecord} readRecord
 * @returns {ReadValue}
 */
export function bindGeometryAccessor(block, accessor, readRecord) {
    const binding = accessor.fieldBinding;
    if (!binding) return (i) => accessor(readRecord(i));
    const read = bindField(block, fieldPath(binding.field));
    const get = binding.normalize
        ? (/** @type {number} */ i) => binding.normalize(read(i))
        : read;
    if (!binding.location) return get;
    return (i) => {
        try {
            return get(i);
        } catch (error) {
            throw annotateSpecError(error, binding.location);
        }
    };
}

/**
 * Text uses the complete encoder for value and selection branches. A single
 * unscaled field can read its lane directly.
 * @param {Block} block
 * @param {import("../../../types/encoder.js").Encoder} encoder
 * @param {ReadRecord} readRecord
 * @returns {ReadValue}
 */
export function bindGeometryText(block, encoder, readRecord) {
    if (encoder.constant) return () => encoder(undefined);
    const accessor = encoder.branches[0]?.accessor;
    if (
        encoder.branches.length === 1 &&
        !encoder.scale &&
        accessor?.fieldBinding
    ) {
        return bindGeometryAccessor(block, accessor, readRecord);
    }
    return (i) => encoder(readRecord(i));
}
