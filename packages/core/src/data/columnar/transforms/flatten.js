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
    return {
        /** @param {number} row @param {number} [limit] */
        expand(row, limit) {
            const slot = indexed ? indexed.slots[row] : 0;
            const source = indexed ? indexed.sources[slot] : column;
            if (isList(source)) {
                const parent = indexed ? indexed.rows[row] : row;
                const size = listSize(source, parent);
                limit ??= size;
                for (let i = 0; i < limit; i++)
                    order.push(i < size ? listIndex(source, parent, i) : -1);
            } else {
                const array = read(row);
                const size = array?.length ?? 0;
                limit ??= size;
                for (let i = 0; i < limit; i++) {
                    if (indexed) order.push(values.length);
                    values.push(i < size ? array[i] : null);
                }
            }
            if (indexed) for (let i = 0; i < limit; i++) slots.push(slot);
            return limit;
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

    const generatedFields = new Set(names);
    if (index) generatedFields.add(index);
    return {
        name: "flatten",
        generatedFields,
        inputFields(demand) {
            if (demand === "*") return "*";
            const fields = demand.difference(generatedFields);
            // All paths are read, including lists replaced under the same name.
            for (const path of paths) fields.add(path[0]);
            return fields;
        },
        run(table, _values, _sides, projection) {
            return mapBlocks(table, (block) => {
                const inputs = paths.map((path) => expansion(block, path));
                const parentRows = [];
                /** @type {number[] | undefined} */
                const childIndices = index ? [] : undefined;
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const size = inputs[0].expand(row);
                    for (let field = 1; field < inputs.length; field++)
                        inputs[field].expand(row, size);
                    for (let child = 0; child < size; child++) {
                        parentRows.push(row);
                        childIndices?.push(child);
                    }
                }
                const additions = Object.fromEntries(
                    names.map((name, i) => [name, inputs[i].finish()])
                );
                const inherited = gatherFields(
                    block.columns,
                    parentRows,
                    projection
                );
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
