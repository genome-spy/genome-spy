import {
    bindDictionaryField,
    gatherDictionaryColumn,
    isDictionaryColumn,
    isValidCode,
} from "./dictionaryColumn.js";
import {
    decodedStringValues,
    gatherLazyStrings,
    isLazyStringColumn,
    readLazyString,
} from "./lazyStringColumn.js";

/** @typedef {import("./block.js").Column} Column */
/** @typedef {import("./block.js").Columns} Columns */
/** @typedef {ReadonlyArray<true | null | undefined>} Presence */
/** @typedef {ArrayLike<unknown> & Readonly<{kind: "struct", fields: Columns, presence?: Presence}>} Struct */
/** @typedef {ArrayLike<unknown> & Readonly<{kind: "list", offsets: Uint32Array, values: Column, indices?: Uint32Array, selection?: Uint32Array, presence?: Presence}>} List */

/** @typedef {ArrayLike<unknown> & Readonly<{kind: "indexed", length: number, sources: readonly Column[], slots: Uint32Array, rows: Uint32Array}>} Indexed */

// Published columns and selections are immutable. Only true covers every physical row.
/** @type {WeakMap<Column, true | Uint32Array>} */
const denseColumns = new WeakMap();

/**
 * @param {Column} column
 * @param {Uint32Array} [selection] Rows written, or all physical rows if omitted.
 */
export function markDenseColumn(column, selection) {
    denseColumns.set(column, selection ?? true);
}

/** @param {Column} column @param {Uint32Array} [selection] */
export function isMarkedDense(column, selection) {
    return denseColumns.get(column) === (selection ?? true);
}

/** @param {Column | undefined} column @returns {column is Indexed} */
export function isIndexed(column) {
    return /** @type {Indexed|undefined} */ (column)?.kind === "indexed";
}

/**
 * Compose through previous selections so that an indexed column always points
 * directly at its leaf columns. Padding is present even when its value is null.
 * @param {readonly Column[]} inputs
 * @param {ArrayLike<number> | undefined} owners Omitted for a single input.
 * @param {ArrayLike<number>} order
 * @param {boolean} [missingAsUndefined]
 * @returns {Indexed}
 */
export function composeColumns(
    inputs,
    owners,
    order,
    missingAsUndefined = false
) {
    const slots = new Uint32Array(order.length);
    const rows = new Uint32Array(order.length);
    /** @type {Column} */
    const padding = [null, undefined];
    /** @type {Map<Column, number>} */
    const indices = new Map();
    for (let i = 0; i < order.length; i++) {
        let column = inputs[owners ? owners[i] : 0];
        let row = order[i];
        if (row < 0 || (missingAsUndefined && !hasCell(column, row))) {
            column = padding;
            row = row < 0 ? 0 : 1;
        } else if (isIndexed(column)) {
            const source = column.sources[column.slots[row]];
            row = column.rows[row];
            column = source;
        }
        if (!indices.has(column)) indices.set(column, indices.size);
        slots[i] = indices.get(column);
        rows[i] = row;
    }
    return indexedColumn(Array.from(indices.keys()), slots, rows);
}

/** @param {Column} source @param {number} length */
export function allocateTypedColumn(source, length) {
    const Typed =
        /** @type {new(length:number)=>{[key:number]:unknown,length:number}} */ (
            source.constructor
        );
    return new Typed(length);
}

/**
 * Preserve native array storage for numeric kernels. Leave lazy strings and
 * packed children in their source columns until a consumer asks for a value.
 * @param {Column[]} sources
 * @param {Uint32Array} slots
 * @param {Uint32Array} rows
 * @returns {Column}
 */
export function combineColumns(sources, slots, rows) {
    const first = sources[0];
    const length = rows.length;
    if (sources.every(isDictionaryColumn)) {
        const encoded = gatherDictionaryColumn(sources, rows, slots);
        if (encoded) return encoded;
    }
    if (
        ArrayBuffer.isView(first) &&
        sources.every((c) => c.constructor === first.constructor)
    ) {
        const values = allocateTypedColumn(first, length);
        for (let i = 0; i < length; i++) values[i] = sources[slots[i]][rows[i]];
        return values;
    }
    if (sources.every(Array.isArray)) {
        const values = new Array(length);
        for (let i = 0; i < length; i++) {
            const source = sources[slots[i]];
            const row = rows[i];
            if (Object.hasOwn(source, row)) values[i] = source[row];
        }
        return values;
    }
    return indexedColumn(sources, slots, rows);
}

/** @param {Column[]} sources @param {Uint32Array} slots @param {Uint32Array} rows @returns {Indexed} */
function indexedColumn(sources, slots, rows) {
    if (sources.some(isIndexed)) return composeColumns(sources, slots, rows);
    return { kind: "indexed", length: rows.length, sources, slots, rows };
}

/**
 * An omitted presence array means every entry is valid. Sparse entries are
 * absent, and present null or undefined entries retain their distinct values.
 * @param {number} length
 * @param {Columns} fields
 * @param {Presence} [presence]
 * @returns {Struct}
 */
export function structColumn(length, fields, presence) {
    if (
        Object.values(fields).some((field) => field.length !== length) ||
        (presence && presence.length !== length)
    ) {
        throw new Error("Struct column lengths must align.");
    }
    return { kind: "struct", length, fields, presence };
}

/**
 * A list can refer to a shared child through its indices.
 * @param {Uint32Array} offsets
 * @param {Column} values
 * @param {{indices?: Uint32Array, presence?: Presence}} [options]
 * @returns {List}
 */
export function listColumn(offsets, values, { indices, presence } = {}) {
    const length = offsets.length - 1;
    const limit = indices?.length ?? values.length;
    if (
        length < 0 ||
        offsets[length] > limit ||
        (presence && presence.length !== length)
    ) {
        throw new Error("List offsets must be within their values.");
    }
    for (let row = 0; row < length; row++) {
        if (offsets[row] > offsets[row + 1])
            throw new Error("List offsets must be nondecreasing.");
    }
    if (indices) {
        for (let i = offsets[0]; i < offsets[length]; i++) {
            if (indices[i] >= values.length)
                throw new Error("List indices must be within their values.");
        }
    }
    return { kind: "list", length, values, offsets, indices, presence };
}

/** @param {List} root @param {unknown} [file] @returns {import("./block.js").Block} */
export function rootListBlock(root, file) {
    return { length: root.length, columns: {}, root, file };
}

/** @param {Column} column @returns {column is List} */
export function isList(column) {
    return /** @type {List | undefined} */ (column)?.kind === "list";
}

/** @param {Column} column @returns {column is Struct} */
export function isStruct(column) {
    return /** @type {Struct | undefined} */ (column)?.kind === "struct";
}

/** @param {Column} column @param {string} name @returns {Column | undefined} */
export function structField(column, name) {
    if (isIndexed(column)) {
        const fields = column.sources.map((source) =>
            structField(source, name)
        );
        if (fields.every((field) => field !== undefined))
            return indexedColumn(fields, column.slots, column.rows);
    } else if (
        isStruct(column) &&
        !column.presence &&
        Object.hasOwn(column.fields, name)
    )
        return column.fields[name];
}

/**
 * Packed records and lists produce a fresh object on every read.
 * @param {Column} column
 * @returns {boolean}
 */
export function hasNestedValues(column) {
    return isIndexed(column)
        ? column.sources.some(hasNestedValues)
        : isList(column) || isStruct(column);
}

/** @param {Column} column @param {number} row @returns {boolean} */
export function hasCell(column, row) {
    if (isIndexed(column))
        return (
            row >= 0 &&
            row < column.length &&
            hasCell(column.sources[column.slots[row]], column.rows[row])
        );

    if (isDictionaryColumn(column) || isLazyStringColumn(column))
        return row >= 0 && row < column.length;
    if (isList(column) || isStruct(column)) {
        return column.presence
            ? Object.hasOwn(column.presence, row)
            : row >= 0 && row < column.length;
    }
    return Object.hasOwn(column, row);
}

/** @param {List} list @param {number} row */
export function listSize(list, row) {
    const parent = list.selection?.[row] ?? row;
    return !list.presence || list.presence[row] === true
        ? list.offsets[parent + 1] - list.offsets[parent]
        : 0;
}

/** @param {List} list @param {number} row @param {number} position */
export function listIndex(list, row, position) {
    const index = list.offsets[list.selection?.[row] ?? row] + position;
    return list.indices?.[index] ?? index;
}

/** @param {Column} list @param {number} row @param {number} position @returns {unknown} */
export function readListElement(list, row, position) {
    if (isIndexed(list))
        return readListElement(
            list.sources[list.slots[row]],
            list.rows[row],
            position
        );
    if (!isList(list)) {
        const value = readCell(list, row);
        return Array.isArray(value) ? value[position] : undefined;
    }
    if (position < 0 || position >= listSize(list, row)) return undefined;
    const index = listIndex(list, row, position);
    return hasCell(list.values, index)
        ? readCell(list.values, index)
        : undefined;
}

/** @param {readonly [string, Column][]} entries @param {number} row */
export function readFields(entries, row) {
    /** @type {[string, unknown][]} */
    const fields = [];
    for (const [name, column] of entries) {
        if (hasCell(column, row)) fields.push([name, readCell(column, row)]);
    }
    return Object.fromEntries(fields);
}

/** @param {Column | undefined} column @returns {(row: number) => unknown} */
export function bindCellReader(column) {
    if (!column) return () => undefined;
    if (isDictionaryColumn(column)) return bindDictionaryField(column);
    if (isLazyStringColumn(column)) {
        const values = decodedStringValues(column);
        return values
            ? (row) => values[row]
            : (row) => readLazyString(column, row);
    }
    if (isIndexed(column) || isList(column) || isStruct(column))
        return (row) => readCell(column, row);
    return (row) => column[row];
}

/** @param {Column} column @param {number} row @returns {unknown} */
export function readCell(column, row) {
    if (isIndexed(column))
        return row >= 0 && row < column.length
            ? readCell(column.sources[column.slots[row]], column.rows[row])
            : undefined;

    if (isLazyStringColumn(column)) return readLazyString(column, row);
    if (isDictionaryColumn(column)) {
        return !column.validity || isValidCode(column.validity, row)
            ? column.dictionary[column.codes[row]]
            : null;
    }
    if (isList(column)) {
        if (column.presence && column.presence[row] !== true)
            return column.presence[row];
        const parent = column.selection?.[row] ?? row;
        const start = column.offsets[parent];
        const result = new Array(column.offsets[parent + 1] - start);
        const { indices, values } = column;
        if (!indices && ArrayBuffer.isView(values)) {
            for (let i = 0; i < result.length; i++)
                result[i] = values[start + i];
            return result;
        }
        for (let i = 0; i < result.length; i++) {
            const index = indices?.[start + i] ?? start + i;
            if (hasCell(values, index)) result[i] = readCell(values, index);
        }
        return result;
    }
    if (isStruct(column)) {
        return column.presence && column.presence[row] !== true
            ? column.presence[row]
            : readFields(Object.entries(column.fields), row);
    }
    return column[row];
}

/**
 * Gather logical positions and represent the -1 padding marker as null.
 * Selected packed lists share the backing offsets and children. The selection
 * addresses backing rows directly, and presence describes logical output rows.
 * @param {Column} column
 * @param {ArrayLike<number>} order
 * @param {boolean} [missingAsUndefined] Fill absent cells in the gathered field.
 * @returns {Column}
 */
export function gatherColumn(column, order, missingAsUndefined = false) {
    if (isIndexed(column))
        return composeColumns([column], undefined, order, missingAsUndefined);
    if (isLazyStringColumn(column)) return gatherLazyStrings(column, order);
    if (isDictionaryColumn(column))
        return gatherDictionaryColumn([column], order);
    if (isList(column) || isStruct(column)) {
        /** @type {(true | null | undefined)[] | undefined} */
        let presence;
        for (let i = 0; i < order.length; i++) {
            const row = order[i];
            if (row < 0 || (column.presence && column.presence[row] !== true)) {
                presence ??= new Array(order.length).fill(true);
                if (row < 0) presence[i] = null;
                else if (missingAsUndefined || hasCell(column, row))
                    presence[i] = column.presence[row];
                else delete presence[i];
            }
        }
        if (isStruct(column)) {
            return structColumn(
                order.length,
                gatherFields(column.fields, order),
                presence
            );
        }
        const selection = Uint32Array.from(order, (row) =>
            row < 0 ? 0 : (column.selection?.[row] ?? row)
        );
        /** @type {List} */
        const list = { ...column, length: order.length, selection, presence };
        return list;
    }
    if (ArrayBuffer.isView(column)) {
        const values = allocateTypedColumn(column, order.length);
        for (let i = 0; i < order.length; i++) {
            const value = column[order[i]];
            // Typed arrays cannot represent padding or missing cells.
            if (value === undefined)
                return gatherArray(column, order, missingAsUndefined);
            values[i] = value;
        }
        return values;
    }
    return gatherArray(column, order, missingAsUndefined);
}

/** @param {Column} column @param {ArrayLike<number>} order @param {boolean} missingAsUndefined */
function gatherArray(column, order, missingAsUndefined) {
    const values = new Array(order.length);
    let dense = true;
    for (let i = 0; i < order.length; i++) {
        const row = order[i];
        if (row < 0) values[i] = null;
        else if (missingAsUndefined || Object.hasOwn(column, row))
            values[i] = column[row];
        else dense = false;
    }
    if (dense) markDenseColumn(values);
    return values;
}

/**
 * Keep the original shape for diagnostics if a requested field is missing.
 * @param {string[]} fields
 * @param {import("./graph.js").ColumnProjection} [projection]
 * @param {string} [optional] A generated field that can inherit missing cells.
 */
export function projectFields(fields, projection, optional) {
    if (!projection) return fields;
    const available = new Set(fields);
    if (optional !== undefined) available.add(optional);
    return projection.required.isSubsetOf(available)
        ? fields.filter((name) => projection.retained.has(name))
        : fields;
}

/** @param {Columns} columns @param {ArrayLike<number>} order @param {ReadonlySet<string>} [projection] @returns {Columns} */
export function gatherFields(columns, order, projection) {
    const names = Object.keys(columns);
    const selected = projection
        ? names.filter((name) => projection.has(name))
        : names;
    return Object.fromEntries(
        selected.map((name) => [name, gatherColumn(columns[name], order)])
    );
}
