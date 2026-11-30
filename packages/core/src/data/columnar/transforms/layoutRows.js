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
    const source = blocks.map(separateRepeatedRows);
    const ordered = Array.from(blockRows(source));
    const output = new Map(
        source.map((block) => {
            const lanes = names.map(() => new Array(block.length));
            const columns = {
                ...block.columns,
                ...Object.fromEntries(names.map((name, i) => [name, lanes[i]])),
            };
            return [block, { block: { ...block, columns }, lanes }];
        })
    );
    return {
        rows: ordered,
        /** @param {BlockRow} row @param {number} field @param {unknown} value */
        write(row, field, value) {
            output.get(row.block).lanes[field][row.index] = value;
        },
        blocks: () => source.map((block) => output.get(block).block),
        /** @param {BlockRow[]} rows */
        select: (rows) =>
            selectBlockRuns(
                rows.map(({ block, index }) => ({
                    block: output.get(block).block,
                    index,
                }))
            ),
    };
}
