import { bindAccessorField } from "../data/columnar/accessors.js";
import ColumnarReadout from "../data/columnarReadout.js";
import {
    finishFilter,
    mapBlocks,
    physicalIndex,
    rowCount,
} from "../data/columnar/block.js";
import { snapshot } from "../data/columnar/collector.js";
import { fieldPath, getDenseFlatColumn } from "../data/columnar/fields.js";
import { positionalChannels } from "../encoder/channels.js";
import { isIndexLikeDomainType } from "../scales/indexLikeDomainUtils.js";
import { toCoordinate } from "../utils/coordinate.js";

/** @typedef {import("../marks/mark.js").default} Mark */
/** @typedef {NonNullable<import("../types/encoder.js").Accessor["fieldBinding"]>} FieldBinding */

/** @type {WeakMap<ColumnarReadout["snapshot"], WeakMap<Mark["encoders"], ColumnarReadout>>} */
const cache = new WeakMap();

/**
 * Integer vertex buffers turn missing positions into zero. Exclude these
 * occurrences before packing or drawing, while keeping the original rows for
 * search and other consumers of the view.
 * @param {Mark} mark
 */
export function getMarkReadout(mark) {
    const source = mark.unitView.getDataReadout();
    const { encoders } = mark;
    if (!encoders || !(source instanceof ColumnarReadout) || !source.completed)
        return source;
    const input = source.snapshot;

    // Sibling layers can share a snapshot but require different rows.
    let byEncoder = cache.get(input);
    if (!byEncoder) cache.set(input, (byEncoder = new WeakMap()));
    const previous = byEncoder.get(encoders);
    if (previous) return previous;

    /** @type {FieldBinding[]} */
    const bindings = [];
    for (const channel of positionalChannels) {
        const encoder = encoders[channel];
        if (!isIndexLikeDomainType(encoder?.scale?.type)) continue;
        if (encoder.branches.length !== 1) continue;
        const binding = encoder.branches[0].accessor.fieldBinding;
        if (binding) bindings.push(binding);
    }

    let readout = source;
    if (bindings.length) {
        let changed = false;
        const facets = mapBlocks(input.facets, (block) => {
            const result = bindings.reduce(withPositions, block);
            if (result !== block) changed = true;
            return result;
        });
        if (changed) {
            readout = new ColumnarReadout();
            readout.install({
                status: "ready",
                snapshot: snapshot(facets, input.revision),
            });
        }
    }
    byEncoder.set(encoders, readout);
    return readout;
}

/** @param {import("../data/columnar/table.js").Block} block @param {FieldBinding} binding */
function withPositions(block, binding) {
    const count = rowCount(block);
    if (!count) return block;
    const path = fieldPath(binding.field);
    const column = path.length === 1 && getDenseFlatColumn(block, path[0]);
    if (
        ArrayBuffer.isView(column) &&
        !(column instanceof Float32Array || column instanceof Float64Array)
    )
        return block;
    const read =
        column && !binding.normalize
            ? (/** @type {number} */ row) => column[row]
            : bindAccessorField(block, binding);

    // Allocate a selection only after finding a missing position.
    let rows;
    let size = 0;
    for (let i = 0; i < count; i++) {
        const row = physicalIndex(block, i);
        if (Number.isFinite(toCoordinate(read(row)))) {
            if (rows) rows[size++] = row;
        } else if (!rows) {
            rows = new Uint32Array(count);
            for (; size < i; size++) rows[size] = physicalIndex(block, size);
        }
    }
    return rows ? finishFilter(block, rows, size) : block;
}
