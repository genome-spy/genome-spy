import { splitAccessPath } from "vega-util";
import { annotateSpecError } from "../../utils/specError.js";
import { physicalIndex, rowCount } from "./block.js";
import { bindDictionaryField, isDictionaryColumn } from "./dictionaryColumn.js";
import {
    decodedStringValues,
    isLazyStringColumn,
    readLazyString,
} from "./lazyStringColumn.js";
import { hasCell, isList, isStruct, readCell } from "./nestedColumns.js";

/** @typedef {import("./block.js").Block} Block */
/** @typedef {import("../../types/embedApi.js").SpecLocation} SpecLocation */
/** @typedef {readonly string[] & {location?: SpecLocation}} FieldPath */
/** @typedef {(field: string, property: string, index?: number, declaration?: object) => FieldPath} LocateField */

const ordinaryRecord = Object.freeze({});

// A full presence check remains valid while a published column is immutable.
/** @type {WeakSet<import("./block.js").Column>} */
const denseColumns = new WeakSet();

// Each run of the given width holds one primitive value in physical row order.
/** @type {WeakMap<import("./block.js").Column, number>} */
const primitiveRuns = new WeakMap();

/** @param {import("./block.js").Column} column An immutable column with every cell present. */
export function markDenseColumn(column) {
    denseColumns.add(column);
}

/**
 * @param {import("./block.js").Column} column An immutable, fully written column.
 * @param {number} width A run width that evenly divides the column length.
 */
export function markPrimitiveRuns(column, width) {
    primitiveRuns.set(column, width);
}

/** @param {Block} block @param {readonly (readonly string[])[]} paths */
export function commonPrimitiveRunWidth(block, paths) {
    if (block.selection) return 1;
    let width;
    for (const path of paths) {
        if (path.length !== 1) return 1;
        const column = getColumn(block, path[0]);
        if (!column || column.length !== block.length) return 1;
        const current = primitiveRuns.get(column);
        if (current === undefined || (width !== undefined && current !== width))
            return 1;
        width = current;
    }
    return width ?? 1;
}

/** @param {string} field */
export function fieldPath(field) {
    return splitAccessPath(field);
}

/**
 * @param {string} field
 * @param {SpecLocation | undefined} location
 * @returns {FieldPath}
 */
export function locatedFieldPath(field, location) {
    const path = fieldPath(field);
    return location ? Object.assign(path, { location }) : path;
}

/** @param {Block} block @param {string} name */
export function getColumn(block, name) {
    return Object.hasOwn(block.columns, name) ? block.columns[name] : undefined;
}

/** @param {Block} block @param {string} name */
export function getDictionaryColumn(block, name) {
    const column = getColumn(block, name);
    return isDictionaryColumn(column) && column.length === block.length
        ? column
        : undefined;
}

/** @param {import("./block.js").Column} column @param {number} length */
function isDenseColumn(column, length) {
    return (
        column.length === length &&
        (denseColumns.has(column) ||
            ArrayBuffer.isView(column) ||
            isDictionaryColumn(column) ||
            isLazyStringColumn(column))
    );
}

/**
 * Return one entire flat column when storage guarantees every physical slot.
 * Typed arrays guarantee presence by length. Plain arrays need certification.
 * @param {Block} block
 * @param {string} name
 */
export function getDenseFlatColumn(block, name) {
    const column = getColumn(block, name);
    if (isLazyStringColumn(column)) {
        return column.length === block.length
            ? decodedStringValues(column)
            : undefined;
    }
    return column &&
        !isList(column) &&
        !isStruct(column) &&
        !isDictionaryColumn(column) &&
        isDenseColumn(column, block.length)
        ? column
        : undefined;
}

/** @param {Block} block @param {string} name @param {number} row */
function missingField(block, name, row) {
    const fields = Object.keys(block.columns).filter((key) =>
        hasCell(block.columns[key], row)
    );
    return new Error(
        `Invalid field "${name}". Available fields or properties: ${fields.join(", ")}`
    );
}

/**
 * @param {Block} block
 * @param {readonly string[]} path
 * @param {import("../../types/embedApi.js").SpecLocation} [location]
 * @returns {(row: number) => any}
 */
export function bindField(block, path, location) {
    location ??= /** @type {FieldPath} */ (path).location;
    const read = resolveField(block, path);
    if (!location) return read;
    return (row) => {
        try {
            return read(row);
        } catch (error) {
            throw annotateSpecError(error, location);
        }
    };
}

/** @param {Block} block @param {readonly string[]} path @returns {(row: number) => any} */
function resolveField(block, path) {
    const [name, ...nested] = path;
    const column = getColumn(block, name);
    const direct = nested.length ? findColumnPath(block, path) : undefined;
    if (direct) return (row) => readCell(direct, row);

    const dictionary = isDictionaryColumn(column);
    if (dictionary && !nested.length && column.length === block.length)
        return bindDictionaryField(column);

    const lazyString = isLazyStringColumn(column);
    if (lazyString && !nested.length && column.length === block.length) {
        const values = decodedStringValues(column);
        return values
            ? (row) => values[row]
            : (row) => readLazyString(column, row);
    }

    const ordinary =
        column &&
        !dictionary &&
        !lazyString &&
        !isList(column) &&
        !isStruct(column);
    const dense = ordinary && isDenseColumn(column, block.length);
    if (ordinary && !nested.length) {
        if (dense) return (row) => column[row];
        return (row) => {
            if (Object.hasOwn(column, row)) return column[row];
            if (name in ordinaryRecord)
                return Reflect.get(ordinaryRecord, name);
            throw missingField(block, name, row);
        };
    }

    return (row) => {
        let value;
        if (dense) {
            value = column[row];
        } else if (column && hasCell(column, row)) {
            value = readCell(column, row);
        } else if (name in ordinaryRecord) {
            value = Reflect.get(ordinaryRecord, name);
        } else if (!nested.length) {
            throw missingField(block, name, row);
        }
        for (const property of nested) value = value[property];
        return value;
    };
}

/**
 * Check presence in logical row order, with storage resolved once per column.
 * @param {Block} block
 * @param {import("./block.js").Column} column
 */
export function firstMissingCell(block, column) {
    if (isDenseColumn(column, block.length)) return;

    const presence =
        isList(column) || isStruct(column) ? column.presence : column;
    const checkOwn = presence && !isDictionaryColumn(column);
    const count = rowCount(block);
    for (let i = 0; i < count; i++) {
        const row = physicalIndex(block, i);
        if (checkOwn ? !Object.hasOwn(presence, row) : row >= column.length) {
            return row;
        }
    }
    if (!block.selection && count === column.length) markDenseColumn(column);
}

/**
 * Bind a direct column after checking required fields on the selected rows.
 * Keep holes in unselected positions, and share storage for ordinary columns.
 * @param {Block} block
 * @param {string} name
 * @param {SpecLocation} [location]
 * @returns {import("./block.js").Column}
 */
export function requireColumn(block, name, location) {
    const column = getColumn(block, name);
    const direct = column && !(name in ordinaryRecord);
    if (direct) {
        const row = firstMissingCell(block, column);
        if (row !== undefined)
            throw annotateSpecError(missingField(block, name, row), location);
        return column;
    }
    const read = bindField(block, [name], location);
    const values = new Array(block.length);
    for (let i = 0, count = rowCount(block); i < count; i++) {
        const row = physicalIndex(block, i);
        values[row] = read(row);
    }
    return values;
}

/**
 * A nested path can borrow a child lane while all of its parent structs are
 * present. Missing or nullable parents use ordinary member-access semantics.
 * @param {Block} block
 * @param {readonly string[]} path
 */
export function findColumnPath(block, path) {
    let column = getColumn(block, path[0]);
    for (let i = 1; i < path.length; i++) {
        if (
            !isStruct(column) ||
            column.presence ||
            !Object.hasOwn(column.fields, path[i])
        )
            return;
        column = column.fields[path[i]];
    }
    // A missing nested property can inherit from Object.prototype.
    if (
        path.length > 1 &&
        path.at(-1) in ordinaryRecord &&
        firstMissingCell(block, column) !== undefined
    ) {
        return;
    }
    return column;
}
