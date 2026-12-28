import {
    allocateTypedColumn,
    isIndexed,
    isList,
    isStruct,
} from "../columnar/nestedColumns.js";
import { isDictionaryColumn } from "../columnar/dictionaryColumn.js";
import { isLazyStringColumn } from "../columnar/lazyStringColumn.js";

/** @typedef {import("../columnar/table.js").Column} Column */
/** @typedef {import("../columnar/table.js").TypedColumn} TypedColumn */
/** @typedef {import("../columnar/table.js").Columns} Columns */
/** @typedef {import("../columnar/table.js").Block} Block */

/**
 * Structured cloning a subarray copies the whole backing buffer once per
 * message. Decide after projection and gathering across all changed exports.
 * Only rewrite the packer's private block arrays, never the retained tables.
 * @param {Block[][]} facets
 * @param {ArrayBuffer[]} transfer
 */
export function compactViews(facets, transfer) {
    /** @type {Map<ArrayBuffer, number>} */
    const bytes = new Map();
    /** @type {Map<TypedColumn, TypedColumn>} */
    const views = new Map();
    /** @type {Map<Column, Column>} */
    const columns = new Map();
    /** @type {Map<Columns, Columns>} */
    const fields = new Map();

    let copying = false;

    /** @template {ArrayLike<unknown> | Column | undefined} T @param {T} value @returns {T} */
    function view(value) {
        if (!ArrayBuffer.isView(value)) return value;
        const { buffer, byteLength } = value;
        if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 65536)
            return value;
        const array = /** @type {TypedColumn} */ (value);
        if (!copying && !views.has(array)) {
            bytes.set(buffer, (bytes.get(buffer) ?? 0) + byteLength);
            views.set(array, array);
        }
        return /** @type {T} */ (views.get(array));
    }

    /** @param {Columns} source @returns {Columns} */
    function mapFields(source) {
        if (fields.has(source)) return fields.get(source);
        const result = copying
            ? Object.fromEntries(
                  Object.entries(source).map(([name, value]) => [
                      name,
                      column(value),
                  ])
              )
            : source;
        if (!copying) Object.values(source).forEach(column);
        fields.set(source, result);
        return result;
    }

    /** @param {Column} source @returns {Column} */
    function column(source) {
        if (columns.has(source)) return columns.get(source);
        let result;
        if (isDictionaryColumn(source))
            result = {
                ...source,
                codes: view(source.codes),
                validity: view(source.validity),
            };
        else if (isList(source))
            result = {
                ...source,
                offsets: view(source.offsets),
                indices: view(source.indices),
                selection: view(source.selection),
                values: column(source.values),
            };
        else if (isIndexed(source))
            result = {
                ...source,
                slots: view(source.slots),
                rows: view(source.rows),
                sources: source.sources.map(column),
            };
        else if (isStruct(source))
            result = { ...source, fields: mapFields(source.fields) };
        else if (isLazyStringColumn(source))
            result = { ...source, selection: view(source.selection) };
        else result = view(source);
        columns.set(source, result);
        return result;
    }

    function walk() {
        for (const blocks of facets)
            for (const [i, block] of blocks.entries()) {
                const columns = mapFields(block.columns);
                const selection = view(block.selection);
                const root =
                    block.root &&
                    /** @type {Block["root"]} */ (column(block.root));
                if (copying) blocks[i] = { ...block, columns, selection, root };
            }
    }

    walk();
    for (const array of views.keys()) {
        if (
            bytes.get(/** @type {ArrayBuffer} */ (array.buffer)) * 2 >
            array.buffer.byteLength
        )
            continue;
        const copy = allocateTypedColumn(array, array.length);
        copy.set(array);
        views.set(array, copy);
        transfer.push(/** @type {ArrayBuffer} */ (copy.buffer));
        copying = true;
    }
    if (copying) {
        columns.clear();
        fields.clear();
        walk();
    }
}
