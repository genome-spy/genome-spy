import ColumnarReadout from "../data/columnarReadout.js";
import {
    finishFilter,
    mapBlocks,
    physicalIndex,
    rowCount,
} from "../data/columnar/block.js";
import { snapshot } from "../data/columnar/collector.js";
import {
    bindField,
    locatedFieldPath,
    getDenseFlatColumn,
} from "../data/columnar/fields.js";
import { positionalChannels } from "../encoder/channels.js";
import { isIndexLikeDomainType } from "../scales/indexLikeDomainUtils.js";
import { toCoordinate } from "../utils/coordinate.js";

/** @typedef {import("../marks/mark.js").default} Mark */

/** @type {WeakMap<ColumnarReadout["snapshot"], {encoders: Mark["encoders"], readout: ColumnarReadout}>} */
const cache = new WeakMap();

/**
 * Integer vertex buffers turn missing positions into zero. Exclude these
 * occurrences before packing or drawing, while keeping the original rows for
 * search and other consumers of the view.
 * @param {Mark} mark
 */
export function getMarkReadout(mark) {
    const source = mark.unitView.getDataReadout();
    if (!(source instanceof ColumnarReadout) || !source.completed)
        return source;
    const { encoders } = mark;
    const input = source.snapshot;
    const previous = cache.get(input);
    if (previous && previous.encoders === encoders) return previous.readout;

    /** @type {import("../data/columnar/fields.js").FieldPath[]} */
    const paths = [];
    for (const channel of positionalChannels) {
        const encoder = encoders?.[channel];
        if (!isIndexLikeDomainType(encoder?.scale?.type)) continue;
        if (encoder.branches.length !== 1) continue;
        const binding = encoder.branches[0].accessor.fieldBinding;
        if (binding)
            paths.push(locatedFieldPath(binding.field, binding.diagnostic));
    }

    let readout = source;
    if (paths.length) {
        let changed = false;
        const facets = mapBlocks(input.facets, (block) => {
            const result = paths.reduce(withPositions, block);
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
    cache.set(input, { encoders, readout });
    return readout;
}

/** @param {import("../data/columnar/table.js").Block} block @param {import("../data/columnar/fields.js").FieldPath} path */
function withPositions(block, path) {
    const count = rowCount(block);
    if (!count) return block;
    const column = path.length === 1 && getDenseFlatColumn(block, path[0]);
    if (
        ArrayBuffer.isView(column) &&
        !(column instanceof Float32Array || column instanceof Float64Array)
    )
        return block;
    const read = column
        ? (/** @type {number} */ row) => column[row]
        : bindField(block, path);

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
