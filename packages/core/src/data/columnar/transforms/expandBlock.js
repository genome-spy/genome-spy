import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import {
    gatherColumn,
    gatherFields,
    hasCell,
    isList,
    isStruct,
    readCell,
} from "../nestedColumns.js";

/** @typedef {import("../block.js").Block} Block */

/**
 * Expand selected rows into new positions. Only the output columns and parent
 * indices are created in the loop. Inherited fields gather once afterwards.
 * @param {string} name
 * @param {readonly (string | undefined)[]} names
 * @param {(block: Block) => (row: number, emit: (...values: unknown[]) => void) => void} bind
 * @param {{copyFields?: readonly string[], fixedFileShape?: boolean}} [options]
 * @returns {import("../graph.js").Operator}
 */
export function expandBlock(
    name,
    names,
    bind,
    { copyFields, fixedFileShape = false } = {}
) {
    return {
        name,
        run(table) {
            /** @type {WeakMap<import("../block.js").Facet, Map<unknown, string[]>>} */
            const shapes = new WeakMap();
            return mapBlocks(table, (block, facet) => {
                const expand = bind(block);
                /** @type {number[]} */
                const order = [];
                /** @type {unknown[][]} */
                const values = names.map(() => /** @type {unknown[]} */ ([]));
                let row = -1;
                const emit = (/** @type {unknown[]} */ ...columns) => {
                    for (let i = 0; i < columns.length; i++)
                        values[i][order.length] = columns[i];
                    order.push(row);
                };
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    row = physicalIndex(block, i);
                    expand(row, emit);
                }
                const possibleFields = copyFields ?? Object.keys(block.columns);
                let result;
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
                    result = Object.fromEntries(
                        fields.map((name) => {
                            const column = block.columns[name];
                            return [
                                name,
                                isList(column) || isStruct(column)
                                    ? gatherColumn(column, order, true)
                                    : order.map((row) => column && column[row]),
                            ];
                        })
                    );
                } else {
                    const inherited = copyFields
                        ? Object.fromEntries(
                              possibleFields
                                  .filter((name) =>
                                      Object.hasOwn(block.columns, name)
                                  )
                                  .map((name) => [name, block.columns[name]])
                          )
                        : block.columns;
                    result = { ...gatherFields(inherited, order) };
                }
                for (let i = 0; i < names.length; i++) {
                    if (names[i] !== undefined) {
                        if (
                            values[i].length ||
                            !Object.hasOwn(result, names[i])
                        ) {
                            const previous = result[names[i]];
                            const column = values[i];
                            column.length = order.length;
                            for (
                                let j = 0;
                                previous && j < column.length;
                                j++
                            ) {
                                if (
                                    !Object.hasOwn(column, j) &&
                                    hasCell(previous, j)
                                )
                                    column[j] = readCell(previous, j);
                            }
                            result[names[i]] = column;
                        }
                    }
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
