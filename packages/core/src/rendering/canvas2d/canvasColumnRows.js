import { physicalIndex, rowCount } from "../../data/columnar/block.js";
import { bindField, locatedFieldPath } from "../../data/columnar/fields.js";

/** @typedef {import("../../data/columnar/table.js").Block} Block */
/** @typedef {import("../../marks/mark.js").default} Mark */
/** @typedef {import("../../data/dataReadout.js").FacetRows} FacetRows */
/** @typedef {import("../immediate/markData.js").IndexedRows} IndexedRows */

/** @type {WeakMap<Mark["encoders"], ReturnType<typeof prepareColumns>>} */
const bindings = new WeakMap();

/**
 * Only synchronous visitors that never retain a datum can borrow a cursor.
 * Conditional order needs stable records for partitioning.
 * @param {Mark} mark
 * @param {FacetRows} facet
 */
export function getColumnRows(mark, facet) {
    if (!facet.blocks) return;
    let bind = bindings.get(mark.encoders);
    if (bind === undefined) {
        bind = prepareColumns(mark);
        bindings.set(mark.encoders, bind);
    }
    return bind?.(facet.blocks, facet.length);
}

/**
 * Give ordinary field accessors a single borrowed datum. Raw field reads
 * leave normalization and scale application to the existing encoders.
 * @param {Mark} mark
 * @returns {((blocks:readonly Block[], length:number)=>IndexedRows) | null}
 */
function prepareColumns(mark) {
    if (
        !["rect", "rule", "tick", "point", "arrow", "text"].includes(
            mark.getType()
        ) ||
        mark.getOrder?.()
    )
        return null;

    /** @type {Map<string, import("../../data/columnar/fields.js").FieldPath>} */
    const fields = new Map();
    for (const encoder of Object.values(mark.encoders)) {
        if (encoder.constant) continue;
        if (encoder.branches.length !== 1) return null;
        const binding = encoder.branches[0].accessor.fieldBinding;
        if (!binding) return null;
        const path = locatedFieldPath(binding.field, binding.diagnostic);
        if (path.length !== 1) return null;
        if (!fields.has(path[0])) fields.set(path[0], path);
    }

    /** @typedef {(index:number)=>object} ReadRow */
    /** @type {WeakMap<Block, ReadRow>} */
    const readers = new WeakMap();

    /** @param {Block} block */
    function bindBlock(block) {
        const cached = readers.get(block);
        if (cached) return cached;

        let row = 0;
        const datum = {};
        for (const [name, path] of fields) {
            const read = bindField(block, path);
            Object.defineProperty(datum, name, { get: () => read(row) });
        }

        /** @type {ReadRow} */
        const readRow = (index) => {
            row = physicalIndex(block, index);
            return datum;
        };
        readers.set(block, readRow);
        return readRow;
    }

    return (blocks, length) => ({
        length,
        createReader(start, end) {
            /** @type {ReadRow} */
            let read;
            let index = 0;
            let offset = 0;
            let limit = 0;

            return () => {
                if (start >= end) return;
                if (start >= limit) {
                    /** @type {Block} */
                    let block;
                    do {
                        block = blocks[index++];
                        offset = limit;
                        limit += rowCount(block);
                    } while (start >= limit);
                    read = bindBlock(block);
                }
                return read(start++ - offset);
            };
        },
    });
}
