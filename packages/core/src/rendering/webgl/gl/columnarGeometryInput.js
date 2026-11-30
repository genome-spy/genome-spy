import ColumnarReadout from "../../../data/columnarReadout.js";
import { bindColumnarAccessor } from "../../../data/columnar/accessors.js";

/** @param {import("../../../data/dataReadout.js").DataReadout} readout */
export function getGeometrySnapshot(readout) {
    if (!(readout instanceof ColumnarReadout))
        throw new Error("WebGL geometry requires a columnar readout.");
    return readout.snapshot;
}

/**
 * Text uses the complete encoder for value and selection branches. A single
 * unscaled field can read its lane directly.
 * @param {import("../../../data/columnar/block.js").Block} block
 * @param {import("../../../types/encoder.js").Encoder} encoder
 * @param {import("../../../data/columnar/accessors.js").ReadRecord} readRecord
 * @returns {import("../../../data/columnar/accessors.js").ReadValue}
 */
export function bindGeometryText(block, encoder, readRecord) {
    if (encoder.constant) return () => encoder(undefined);
    const accessor = encoder.branches[0]?.accessor;
    if (
        encoder.branches.length === 1 &&
        !encoder.scale &&
        accessor?.fieldBinding
    ) {
        return bindColumnarAccessor(block, accessor, readRecord);
    }
    return (i) => encoder(readRecord(i));
}
