import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import {
    bindField,
    fieldPath,
    findColumnPath,
    markDenseColumn,
} from "../fields.js";
import {
    composeColumns,
    gatherColumn,
    gatherFields,
    isIndexed,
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
 * Gather child positions for packed lists. For ordinary array fields, collect
 * the values themselves. A mixed column can address both kinds of children.
 * @param {Block} block
 * @param {import("../fields.js").FieldPath} path
 */
function expansion(block, path) {
    const column = findColumnPath(block, path);
    const indexed = isIndexed(column) ? column : undefined;
    const read = bindField(block, path);
    /** @type {unknown[]} */
    const values = [];
    /** @type {number[]} */
    const order = [];
    /** @type {number[]} */
    const slots = [];
    /** @type {import("../nestedColumns.js").List | undefined} */
    let list;
    let slot = 0;
    let parent = 0;
    let size = 0;
    /** @type {ArrayLike<unknown>} */
    let array;

    return {
        /** @param {number} row */
        select(row) {
            slot = indexed ? indexed.slots[row] : 0;
            parent = indexed ? indexed.rows[row] : row;
            const source = indexed ? indexed.sources[slot] : column;
            list = isList(source) ? source : undefined;
            if (list) size = listSize(list, parent);
            else {
                array = read(row);
                size = array?.length ?? 0;
            }
            return size;
        },
        /** @param {number} child */
        append(child) {
            if (indexed) slots.push(slot);
            if (list) {
                order.push(child < size ? listIndex(list, parent, child) : -1);
            } else {
                if (indexed) order.push(values.length);
                values.push(child < size ? array[child] : null);
            }
        },
        finish() {
            if (indexed) {
                const children = indexed.sources.map((source) =>
                    isList(source) ? source.values : values
                );
                return composeColumns(children, slots, order);
            }
            if (isList(column)) return gatherColumn(column.values, order);
            markDenseColumn(values);
            return values;
        },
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
                const inputs = paths.map((path) => expansion(block, path));
                const parentRows = [];
                /** @type {number[] | undefined} */
                const childIndices = index ? [] : undefined;
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const size = inputs[0].select(row);
                    for (let field = 1; field < inputs.length; field++)
                        inputs[field].select(row);
                    for (let child = 0; child < size; child++) {
                        parentRows.push(row);
                        childIndices?.push(child);
                        for (const input of inputs) input.append(child);
                    }
                }
                const additions = Object.fromEntries(
                    names.map((name, i) => [name, inputs[i].finish()])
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
