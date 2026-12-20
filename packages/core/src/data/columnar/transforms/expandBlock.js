import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { markDenseColumn } from "../fields.js";
import {
    gatherColumn,
    gatherFields,
    hasCell,
    readCell,
} from "../nestedColumns.js";

/** @typedef {import("../block.js").Block} Block */
/** @typedef {{copyFields?: readonly string[], fixedFileShape?: boolean}} ExpansionOptions */

/**
 * Expand selected rows into new positions. Only the output columns and parent
 * indices are created in the loop. Inherited fields gather once afterwards.
 * @param {string} name
 * @param {readonly (string | undefined)[]} names
 * @param {(block: Block) => (row: number, emit: (...values: unknown[]) => void) => void} bind
 * @param {ExpansionOptions} [options]
 * @returns {import("../graph.js").Operator}
 */
export function expandBlock(name, names, bind, options = {}) {
    return {
        name,
        run(table) {
            const gather = createFieldGatherer(options);
            return mapBlocks(table, (block, facet) => {
                const expand = bind(block);
                /** @type {number[]} */
                const order = [];
                /** @type {unknown[][]} */
                const values = names.map(() => /** @type {unknown[]} */ ([]));
                // Optional trailing fields, such as baseQuality, can be absent
                // on some rows. Only the common prefix is guaranteed dense.
                let denseCount = names.length;
                let row = -1;
                const emit = (/** @type {unknown[]} */ ...columns) => {
                    denseCount = Math.min(denseCount, columns.length);
                    for (let i = 0; i < columns.length; i++)
                        values[i][order.length] = columns[i];
                    order.push(row);
                };
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    row = physicalIndex(block, i);
                    expand(row, emit);
                }
                const result = gather(block, facet, order);
                for (let i = 0; i < names.length; i++) {
                    const field = names[i];
                    if (field === undefined) continue;
                    const column = values[i];
                    if (!column.length && Object.hasOwn(result, field))
                        continue;

                    if (i < denseCount) {
                        markDenseColumn(column);
                    } else {
                        const previous = result[field];
                        column.length = order.length;
                        for (let j = 0; previous && j < column.length; j++) {
                            if (
                                !Object.hasOwn(column, j) &&
                                hasCell(previous, j)
                            )
                                column[j] = readCell(previous, j);
                        }
                    }
                    result[field] = column;
                }
                return {
                    length: order.length,
                    columns: result,
                    file: block.file,
                };
            });
        },
    };
}

/**
 * The first emitted parent determines the inherited fields for a fixed-shape
 * file. Reuse that choice across blocks within the same facet and run.
 * @param {ExpansionOptions} options
 */
export function createFieldGatherer({ copyFields, fixedFileShape }) {
    /** @type {WeakMap<import("../block.js").Facet, Map<unknown, string[]>>} */
    const shapes = new WeakMap();
    /**
     * @param {Block} block
     * @param {import("../block.js").Facet} facet
     * @param {ArrayLike<number>} order
     * @returns {Record<string, import("../block.js").Column>}
     */
    return (block, facet, order) => {
        const possibleFields = copyFields ?? Object.keys(block.columns);
        if (fixedFileShape && order.length) {
            let files = shapes.get(facet);
            if (!files) shapes.set(facet, (files = new Map()));
            let fields = files.get(block.file);
            if (!fields) {
                fields = possibleFields.filter(
                    (name) =>
                        Object.hasOwn(block.columns, name) &&
                        hasCell(block.columns[name], order[0])
                );
                files.set(block.file, fields);
            }
            return Object.fromEntries(
                fields.map((name) => {
                    const column = block.columns[name];
                    const copied = column
                        ? gatherColumn(column, order, true)
                        : new Array(order.length).fill(undefined);
                    if (Array.isArray(copied)) markDenseColumn(copied);
                    return [name, copied];
                })
            );
        }
        const inherited = copyFields
            ? Object.fromEntries(
                  possibleFields
                      .filter((name) => Object.hasOwn(block.columns, name))
                      .map((name) => [name, block.columns[name]])
              )
            : block.columns;
        return { ...gatherFields(inherited, order) };
    };
}
