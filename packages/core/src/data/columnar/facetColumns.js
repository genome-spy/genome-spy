import {
    gatherBlock,
    physicalIndex,
    rowCount,
    separateRepeatedRows,
} from "./block.js";
import { bindField } from "./fields.js";

/** @typedef {(path: readonly string[], factor?: number) => Float64Array} NumericReader */

/**
 * Compute numeric columns in logical row order, once per facet.
 * @param {import("./block.js").Table} table
 * @param {(count: number, numeric: NumericReader, facetIndex: number) => Record<string, Float64Array>} compute
 */
export function mapFacetColumns(table, compute) {
    return table.map((facet, facetIndex) => {
        const count = facet.blocks.reduce((n, block) => n + rowCount(block), 0);

        /** @type {NumericReader} */
        function numeric(path, factor = 1) {
            const values = new Float64Array(count);
            let offset = 0;
            for (const block of facet.blocks) {
                const read = bindField(block, path);
                for (let i = 0, n = rowCount(block); i < n; i++) {
                    values[offset++] = read(physicalIndex(block, i)) * factor;
                }
            }
            return values;
        }

        const entries = Object.entries(compute(count, numeric, facetIndex));
        for (const [name, values] of entries) {
            if (values.length !== count)
                throw new Error(`Expected ${count} values for "${name}".`);
        }

        let offset = 0;
        const blocks = facet.blocks.map((input) => {
            const block = prepareBlock(input, entries.length);
            const end = offset + rowCount(block);
            const { selection, length } = block;
            const columns = Object.assign(Object.create(null), block.columns);
            for (const [name, values] of entries) {
                if (selection) {
                    const column = new Array(length);
                    for (let i = 0; i < selection.length; i++) {
                        column[selection[i]] = values[offset + i];
                    }
                    columns[name] = column;
                } else {
                    columns[name] =
                        count === length
                            ? values
                            : values.subarray(offset, end);
                }
            }
            offset = end;
            return { ...block, columns };
        });
        return { ...facet, blocks };
    });
}

/** @param {import("./block.js").Block} block @param {number} outputs */
function prepareBlock(block, outputs) {
    const { selection, columns } = block;
    if (!selection) return block;

    // Compact if the selected cells take fewer slots than the holes in the outputs.
    const holes = (block.length - selection.length) * outputs;
    return selection.length * Object.keys(columns).length < holes
        ? gatherBlock(block, selection)
        : separateRepeatedRows(block);
}
