import { mapBlocks } from "../columnar/block.js";
import { encodeStringColumn } from "../columnar/dictionaryColumn.js";
import { isLazyStringColumn } from "../columnar/lazyStringColumn.js";
import { gatherColumn } from "../columnar/nestedColumns.js";
import { prepareTable } from "./prepareTable.js";

/** @typedef {import("../columnar/block.js").Block} Block */
/** @typedef {import("../columnar/block.js").Column} Column */
/** @typedef {import("../columnar/block.js").Table} Table */

// Avoid scanning small columns or copying almost-complete selections.
// These are transport heuristics, independent of the source and operators.
const MIN_ROWS = 512;

/**
 * Pack one reply across all changed exports. A column can appear in several
 * branches, sometimes with a different logical row order. Transfer only
 * newly allocated buffers so another request can reuse the retained graph.
 */
export function createTablePacker() {
    /** @type {ArrayBuffer[]} */
    const transfer = [];
    /** @type {Map<Uint32Array | undefined, Map<Column, Column>>} */
    const packed = new Map();

    /** @param {Column} column */
    function encode(column) {
        if (column.length < MIN_ROWS) return column;
        if (isLazyStringColumn(column) && column.selection) {
            // Preserve negative padding and the full unsigned row range.
            const selection = new Float64Array(column.selection);
            transfer.push(selection.buffer);
            return { ...column, selection };
        }
        if (!Array.isArray(column)) return column;

        const encoded = encodeStringColumn(column, {
            remaining: column.length,
        });
        if (encoded) {
            transfer.push(/** @type {ArrayBuffer} */ (encoded.codes.buffer));
            return encoded;
        }

        // Array.every would skip holes. A missing cell must stay missing.
        for (let i = 0; i < column.length; i++)
            if (typeof column[i] !== "number") return column;
        const numbers = new Float64Array(column);
        transfer.push(numbers.buffer);
        return numbers;
    }

    /** @param {Column} column @param {Uint32Array | undefined} order */
    function packColumn(column, order) {
        if (!order) return encode(column);
        // Keep narrow typed columns narrow when gathering selected rows.
        if (ArrayBuffer.isView(column)) {
            const Typed =
                /** @type {new(length:number) => {[key:number]: unknown, length:number, buffer:ArrayBuffer}} */ (
                    column.constructor
                );
            const values = new Typed(order.length);
            for (let i = 0; i < order.length; i++) values[i] = column[order[i]];
            transfer.push(values.buffer);
            return values;
        }
        return encode(gatherColumn(column, order));
    }

    /** @param {Block} block @returns {Block} */
    function packBlock(block) {
        if (block.root || block.length < MIN_ROWS) return block;
        const { selection } = block;
        const order =
            selection && selection.length * 3 < block.length * 2
                ? selection
                : undefined;
        let cache = packed.get(order);
        if (!cache) {
            cache = new Map();
            packed.set(order, cache);
        }

        const columns = Object.fromEntries(
            Object.entries(block.columns).map(([name, column]) => {
                if (!cache.has(column))
                    cache.set(column, packColumn(column, order));
                return [name, cache.get(column)];
            })
        );
        if (!order) return { ...block, columns };
        return {
            ...block,
            columns,
            length: order.length,
            selection: undefined,
        };
    }

    /** @param {Table} table */
    function pack(table) {
        return prepareTable(mapBlocks(table, packBlock));
    }

    return { pack, transfer };
}
