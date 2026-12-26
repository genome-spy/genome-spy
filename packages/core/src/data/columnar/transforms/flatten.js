import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import {
    bindField,
    completeProjection,
    fieldPath,
    findColumnPath,
    markDenseColumn,
    requireColumn,
} from "../fields.js";
import {
    bindCellReader,
    composeColumns,
    gatherColumn,
    gatherFields,
    isIndexed,
    isList,
    isStruct,
    listIndex,
    listSize,
    readCell,
} from "../nestedColumns.js";
import { packRows } from "../fromRows.js";
import { expansionFields } from "./expandBlock.js";

/** @typedef {import("../table.js").Block} Block */

/** @param {Block} block @param {string | undefined} index */
function flattenRoot(block, index) {
    const { root } = block;
    if (!root && !block.length) return block;
    if (!root) throw new Error("Root Flatten requires list rows.");

    const childRows = [];
    /** @type {number[]} */
    const childIndices = index ? [] : undefined;
    for (let i = 0, count = rowCount(block); i < count; i++) {
        const row = physicalIndex(block, i);
        for (let j = 0, length = listSize(root, row); j < length; j++) {
            childRows.push(listIndex(root, row, j));
            childIndices?.push(j);
        }
    }

    const { values } = root;
    /** @param {number} row */
    const record = (row) =>
        /** @type {Record<string, unknown>} */ (readCell(values, row));
    const columns =
        isStruct(values) && !values.presence
            ? gatherFields(values.fields, childRows)
            : packRows(childRows.map(record)).columns;
    return {
        length: childRows.length,
        file: block.file,
        columns: index ? { ...columns, [index]: childIndices } : columns,
    };
}

/**
 * @param {Block} block
 * @param {import("../fields.js").FieldPath} path
 * @param {boolean} first
 */
function bindLists(block, path, first) {
    // Missing lists in a known column are empty. Resolve a nested fallback
    // once when both the sizing and copying passes need it.
    const column =
        findColumnPath(block, path) ??
        (first ? requireColumn(block, path) : undefined);
    const read = column ? bindCellReader(column) : bindField(block, path);
    return { column, indexed: isIndexed(column) ? column : undefined, read };
}

/**
 * Gather packed children by position and copy ordinary arrays into their
 * final slots. Mixed sources can address both kinds of children.
 * @param {Block} block
 * @param {ReturnType<typeof bindLists>} input
 * @param {Uint32Array} sizes
 * @param {number} length
 */
function expand(block, { column, indexed, read }, sizes, length) {
    // Preallocate ordinary lists so holes can stay unwritten. Mixed columns
    // store only the ordinary children alongside references to packed ones.
    /** @type {unknown[]} */
    const values = indexed || isList(column) ? [] : new Array(length);
    let next = 0;
    let dense = true;
    const order = indexed || isList(column) ? new Array(length) : undefined;
    const slots = indexed ? new Uint32Array(length) : undefined;
    for (let j = 0, out = 0; j < sizes.length; j++) {
        const row = physicalIndex(block, j);
        const slot = indexed ? indexed.slots[row] : 0;
        const source = indexed ? indexed.sources[slot] : column;
        const limit = sizes[j];
        if (indexed) for (let i = 0; i < limit; i++) slots[out + i] = slot;

        if (isList(source)) {
            const parent = indexed ? indexed.rows[row] : row;
            const size = listSize(source, parent);
            for (let i = 0; i < limit; i++)
                order[out + i] = i < size ? listIndex(source, parent, i) : -1;
        } else {
            const array = read(row);
            const size = array?.length ?? 0;
            for (let i = 0; i < limit; i++) {
                if (indexed) order[out + i] = next;
                if (i >= size) values[next] = null;
                else if (Object.hasOwn(array, i)) values[next] = array[i];
                else dense = false;
                next++;
            }
        }

        out += limit;
    }
    if (indexed) {
        values.length = next;
        const children = indexed.sources.map((source) =>
            isList(source) ? source.values : values
        );
        return composeColumns(children, slots, order);
    }
    if (isList(column)) return gatherColumn(column.values, order);
    if (dense) markDenseColumn(values);
    return values;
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
        ...expansionFields(generatedFields, paths),
        run(table, _values, _sides, projection) {
            return mapBlocks(table, (block) => {
                const inputs = paths.map((path, i) =>
                    bindLists(block, path, i === 0)
                );
                const { column, indexed, read } = inputs[0];
                const count = rowCount(block);
                const sizes = new Uint32Array(count);
                let length = 0;
                for (let i = 0; i < count; i++) {
                    const row = physicalIndex(block, i);
                    const source = indexed
                        ? indexed.sources[indexed.slots[row]]
                        : column;
                    const size = isList(source)
                        ? listSize(source, indexed ? indexed.rows[row] : row)
                        : (read(row)?.length ?? 0);
                    sizes[i] = size;
                    if (sizes[i] !== size)
                        throw new Error("Invalid Flatten list length.");
                    length += size;
                }

                const fields = completeProjection(block, projection);
                /** @type {Record<string, import("../table.js").Column>} */
                const columns = Object.create(null);
                const indices = index ? new Uint32Array(length) : undefined;
                if (fields?.size !== 0 || indices) {
                    const order = new Uint32Array(length);
                    for (let i = 0, out = 0; i < count; i++) {
                        const row = physicalIndex(block, i);
                        for (let child = 0; child < sizes[i]; child++, out++) {
                            order[out] = row;
                            if (indices) indices[out] = child;
                        }
                    }

                    // Keep overwritten keys in place without gathering their old values.
                    for (const name of Object.keys(block.columns)) {
                        if (fields && !fields.has(name)) continue;
                        const source = block.columns[name];
                        columns[name] = generatedFields.has(name)
                            ? source
                            : gatherColumn(source, order);
                    }
                }

                for (let i = 0; i < inputs.length; i++)
                    columns[names[i]] = expand(block, inputs[i], sizes, length);
                if (index) columns[index] = indices;
                return { length, file: block.file, columns };
            });
        },
    };
}
