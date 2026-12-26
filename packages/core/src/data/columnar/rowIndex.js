import { physicalIndex, rowCount } from "./block.js";

/** @typedef {import("./table.js").Block} Block */
/** @typedef {(row: number) => any} Read */
/** @typedef {(reader: (block: Block) => Read) => Read} Bind */

/**
 * Each occurrence of a block or selected row has a distinct logical position.
 * Numeric sorts can supply their own ordinals and skip the ordinary array.
 * @param {readonly Block[]} blocks
 * @param {boolean} [includeOrdinals]
 */
export function indexBlockRows(blocks, includeOrdinals = true) {
    const length = blocks.reduce((sum, block) => sum + rowCount(block), 0);
    /** @type {number[]} */
    const rows = includeOrdinals ? new Array(length) : [];
    const blockIndices = new Uint32Array(length);
    const physicalRows = new Uint32Array(length);
    let offset = 0;
    for (let b = 0; b < blocks.length; b++) {
        const block = blocks[b];
        const count = rowCount(block);
        blockIndices.fill(b, offset, offset + count);
        for (let i = 0; i < count; i++, offset++) {
            if (includeOrdinals) rows[offset] = offset;
            physicalRows[offset] = physicalIndex(block, i);
        }
    }

    return {
        blocks,
        rows,
        blockIndices,
        physicalRows,
        /** @type {Bind} */
        bind(reader) {
            const reads = blocks.map(reader);
            return (row) => reads[blockIndices[row]](physicalRows[row]);
        },
    };
}
