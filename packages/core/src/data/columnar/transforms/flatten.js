import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import {
    bindField,
    fieldPath,
    findColumnPath,
    markDenseColumn,
} from "../fields.js";
import {
    gatherColumn,
    gatherFields,
    isList,
    isStruct,
    listIndex,
    listSize,
    readCell,
    structColumn,
} from "../nestedColumns.js";
import { packRows } from "../fromRows.js";

/** @typedef {import("../block.js").Block} Block */

/** @param {Block} block @param {string | undefined} index */
function flattenRoot(block, index) {
    const { root } = block;
    if (!root && !block.length) return block;
    if (!root) throw new Error("Root Flatten requires list rows.");
    const childRows = [];
    const childIndices = [];
    for (let i = 0, count = rowCount(block); i < count; i++) {
        const row = physicalIndex(block, i);
        for (let j = 0, length = listSize(root, row); j < length; j++) {
            childRows.push(listIndex(root, row, j));
            childIndices.push(j);
        }
    }
    const packed =
        isStruct(root.values) && !root.values.presence
            ? root.values
            : structColumn(
                  childRows.length,
                  packRows(
                      childRows.map(
                          (row) =>
                              /** @type {Record<string, unknown>} */ (
                                  readCell(root.values, row)
                              )
                      )
                  ).columns
              );
    const columns =
        packed === root.values
            ? gatherFields(packed.fields, childRows)
            : packed.fields;
    return {
        length: childRows.length,
        file: block.file,
        columns: index ? { ...columns, [index]: childIndices } : columns,
    };
}

/**
 * Both raw arrays and packed lists contribute lengths and child positions to
 * the same expansion loop. The first field determines output cardinality.
 * @param {{fields?: string | string[], as?: string | string[], index?: string}} spec
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
 */
export function createFlatten(
    { fields, as = fields, index },
    locate = fieldPath
) {
    if (!fields)
        return {
            name: "flatten",
            run: (table) =>
                mapBlocks(table, (block) => flattenRoot(block, index)),
        };
    const paths = [fields].flat().map((name, i) => locate(name, "fields", i));
    const names = [as].flat();
    if (!paths.length || names.length !== paths.length)
        throw new Error(
            'Flatten "fields" and "as" must have the same nonzero length.'
        );

    return {
        name: "flatten",
        run(table) {
            return mapBlocks(table, (block) => {
                /** @type {{column?: import("../nestedColumns.js").List, read?: (row: number) => any}[]} */
                const inputs = paths.map((path) => {
                    const column = findColumnPath(block, path);
                    if (isList(column)) return { column };
                    return { read: bindField(block, path) };
                });
                /** @type {unknown[][]} */
                const childValues = inputs.map(
                    () => /** @type {unknown[]} */ ([])
                );
                const parentRows = [];
                /** @type {number[] | undefined} */
                const childIndices = index ? [] : undefined;
                const arrays = new Array(inputs.length);
                const sizes = new Array(inputs.length);
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    for (let field = 0; field < inputs.length; field++) {
                        const { column, read } = inputs[field];
                        if (column) {
                            sizes[field] = listSize(column, row);
                        } else {
                            const array = read(row);
                            arrays[field] = array;
                            sizes[field] = array?.length ?? 0;
                        }
                    }
                    for (let child = 0; child < sizes[0]; child++) {
                        parentRows.push(row);
                        childIndices?.push(child);
                        for (let field = 0; field < inputs.length; field++) {
                            const { column } = inputs[field];
                            const present = child < sizes[field];
                            childValues[field].push(
                                column
                                    ? present
                                        ? listIndex(column, row, child)
                                        : -1
                                    : present
                                      ? arrays[field][child]
                                      : null
                            );
                        }
                    }
                }
                const additions = Object.fromEntries(
                    names.map((name, i) => {
                        const { column } = inputs[i];
                        if (!column) markDenseColumn(childValues[i]);
                        return [
                            name,
                            column
                                ? gatherColumn(
                                      column.values,
                                      /** @type {number[]} */ (childValues[i])
                                  )
                                : childValues[i],
                        ];
                    })
                );
                const inherited = gatherFields(block.columns, parentRows);
                return {
                    length: parentRows.length,
                    file: block.file,
                    columns: {
                        ...inherited,
                        ...additions,
                        ...(index ? { [index]: childIndices } : {}),
                    },
                };
            });
        },
    };
}
