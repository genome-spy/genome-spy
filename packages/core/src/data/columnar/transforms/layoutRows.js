import { separateRepeatedRows } from "../block.js";
import { blockRows, selectBlockRuns } from "../blockRows.js";

/** @typedef {import("../block.js").Block} Block */
/** @typedef {import("../blockRows.js").BlockRow} BlockRow */

/**
 * Prepare displacements, label visibility, or other row-specific layout
 * outputs. Scatter updates back into the original block address space.
 * @param {readonly Block[]} blocks
 * @param {readonly string[]} names
 */
export function layoutRows(blocks, names) {
    /** @type {Map<Block, {block: Block, lanes: any[][]}>} */
    const output = new Map();
    const source = blocks.map((input) => {
        let block = separateRepeatedRows(input);
        // Repeated occurrences share input columns but need distinct outputs.
        if (output.has(block)) block = { ...block };

        const lanes = names.map(() => new Array(block.length));
        const columns = {
            ...block.columns,
            ...Object.fromEntries(names.map((name, i) => [name, lanes[i]])),
        };
        output.set(block, { block: { ...block, columns }, lanes });
        return block;
    });

    return {
        rows: Array.from(blockRows(source)),
        /** @param {BlockRow} row @param {number} field @param {unknown} value */
        write(row, field, value) {
            output.get(row.block).lanes[field][row.index] = value;
        },
        /** @param {BlockRow} row @param {number} field */
        read(row, field) {
            return output.get(row.block).lanes[field][row.index];
        },
        blocks: () => source.map((block) => output.get(block).block),
        /** @param {BlockRow[]} rows */
        select: (rows) =>
            selectBlockRuns(rows, (block) => output.get(block).block),
    };
}
