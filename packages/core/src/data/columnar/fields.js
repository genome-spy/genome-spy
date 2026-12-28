import { splitAccessPath } from "vega-util";
import { missingFieldError, withReadError } from "../../utils/specError.js";
import { physicalIndex, rowCount } from "./block.js";
import {
    dictionaryLevelLimit,
    isDictionaryColumn,
    isValidCode,
} from "./dictionaryColumn.js";
import { decodedStringValues, isLazyStringColumn } from "./lazyStringColumn.js";
import {
    bindCellReader,
    hasCell,
    isMarkedDense,
    markDenseColumn,
    readCell,
    structField,
} from "./nestedColumns.js";

export { markDenseColumn };

/** @typedef {import("./table.js").Block} Block */
/** @typedef {import("../../utils/specError.js").ErrorContext} ErrorContext */
/** @typedef {readonly string[] & {diagnostic?: ErrorContext}} FieldPath */
/** @typedef {(field: string, property: string, index?: number, declaration?: string) => FieldPath} LocateField */

const ordinaryRecord = Object.freeze({});

// Each run of the given width holds one primitive value in physical row order.
/** @type {WeakMap<import("./table.js").Column, number>} */
const primitiveRuns = new WeakMap();

/**
 * @param {import("./table.js").Column} column An immutable, fully written column.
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
 * @param {ErrorContext | undefined} diagnostic
 * @returns {FieldPath}
 */
export function locatedFieldPath(field, diagnostic) {
    const path = fieldPath(field);
    return diagnostic ? Object.assign(path, { diagnostic }) : path;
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

/**
 * Small lookup tables are cheap. For wider ones, check that enough rows
 * still share each label after filtering to justify per-label work.
 * @param {Block} block
 * @param {string} name
 */
export function getRepeatedDictionaryColumn(block, name) {
    const column = getDictionaryColumn(block, name);
    if (!column) return;
    const levels = column.dictionary.length;
    const count = rowCount(block);
    const limit = levels <= 256 ? count : dictionaryLevelLimit(count);
    if (levels <= limit) return column;
}

/**
 * Resolve repeated labels once per block. The returned reader takes a physical
 * row and has the same miss and null-key semantics as Map.get.
 * @template T
 * @param {Block} block
 * @param {FieldPath} path
 * @param {Pick<ReadonlyMap<import("./table.js").DictionaryValue, T>, "get">} index
 * @returns {((row: number) => T | undefined) | undefined}
 */
export function bindDictionaryMatch(block, path, index) {
    const column =
        path.length === 1 && getRepeatedDictionaryColumn(block, path[0]);
    // Even small dictionaries need enough reuse to offset the extra table.
    if (!column || column.dictionary.length * 2 > rowCount(block)) return;

    const { codes, dictionary, validity } = column;
    const matches = dictionary.map((label) => index.get(label));
    if (!validity) return (row) => matches[codes[row]];
    const nullMatch = index.get(null);
    return (row) =>
        isValidCode(validity, row) ? matches[codes[row]] : nullMatch;
}

/** @param {import("./table.js").Column | undefined} column @returns {column is import("./table.js").FlatColumn} */
export function isFlatColumn(column) {
    return !!column && column.kind === undefined;
}

/** @param {import("./table.js").Column} column @param {number} length */
function isDenseColumn(column, length) {
    return (
        column.length === length &&
        (isMarkedDense(column) ||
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
 * @returns {import("./table.js").FlatColumn | undefined}
 */
export function getDenseFlatColumn(block, name) {
    const column = getColumn(block, name);
    if (isLazyStringColumn(column)) {
        return column.length === block.length
            ? decodedStringValues(column)
            : undefined;
    }
    return isFlatColumn(column) && isDenseColumn(column, block.length)
        ? column
        : undefined;
}

/**
 * @param {Block} block
 * @param {string} name
 * @param {number} row
 * @param {ErrorContext} [diagnostic]
 */
function missingField(block, name, row, diagnostic) {
    const fields = Object.keys(block.columns).filter((key) =>
        hasCell(block.columns[key], row)
    );
    return missingFieldError(name, fields, diagnostic);
}

/**
 * @param {Block} block
 * @param {FieldPath} path
 * @param {ErrorContext} [diagnostic]
 * @returns {(row: number) => any}
 */
export function bindField(block, path, diagnostic = path.diagnostic) {
    const wrapError = typeof diagnostic === "function" ? diagnostic : undefined;
    const read = resolveField(block, path, wrapError);
    return diagnostic && !wrapError ? withReadError(read, diagnostic) : read;
}

/**
 * @param {Block} block
 * @param {readonly string[]} path
 * @param {import("../../utils/specError.js").ErrorDecorator} [wrapError]
 * @returns {(row: number) => any}
 */
function resolveField(block, path, wrapError) {
    const [name, ...nested] = path;
    const column = getColumn(block, name);
    const direct = nested.length ? rawColumnAtPath(block, path) : undefined;
    if (direct) {
        // Readers can be shared across selections. Check inheritance on the
        // physical row being read, without materializing the parent struct.
        const key = nested.at(-1);
        if (!(key in ordinaryRecord)) return bindCellReader(direct);
        const inherited = Reflect.get(ordinaryRecord, key);
        return (row) =>
            hasCell(direct, row) ? readCell(direct, row) : inherited;
    }

    const specialized =
        isDictionaryColumn(column) || isLazyStringColumn(column);
    if (specialized && !nested.length && column.length === block.length)
        return bindCellReader(column);

    const ordinary = isFlatColumn(column);
    const dense = ordinary && isDenseColumn(column, block.length);
    if (ordinary && !nested.length) {
        if (dense) return (row) => column[row];
        return (row) => {
            if (Object.hasOwn(column, row)) return column[row];
            if (name in ordinaryRecord)
                return Reflect.get(ordinaryRecord, name);
            throw missingField(block, name, row, wrapError);
        };
    }

    const read = (/** @type {number} */ row) => {
        let value;
        if (dense) {
            value = column[row];
        } else if (column && hasCell(column, row)) {
            value = readCell(column, row);
        } else if (name in ordinaryRecord) {
            value = Reflect.get(ordinaryRecord, name);
        } else if (!nested.length) {
            throw missingField(block, name, row, wrapError);
        }
        for (const property of nested) value = value[property];
        return value;
    };
    return nested.length && wrapError ? withReadError(read, wrapError) : read;
}

/**
 * Check presence in logical row order, with storage resolved once per column.
 * @param {Block} block
 * @param {import("./table.js").Column} column
 */
export function firstMissingCell(block, column) {
    if (isDenseColumn(column, block.length)) return;
    if (block.selection && isMarkedDense(column, block.selection)) return;

    const count = rowCount(block);
    for (let i = 0; i < count; i++) {
        const row = physicalIndex(block, i);
        if (!hasCell(column, row)) return row;
    }
    if (!block.selection && count === column.length) markDenseColumn(column);
}

/**
 * Keep every alternative for row-specific diagnostics when a requested
 * root is absent or sparse.
 * @param {Block} block
 * @param {ReadonlySet<string>} fields
 */
export function hasCompleteFields(block, fields) {
    for (const name of fields) {
        const column = getColumn(block, name);
        if (!column || firstMissingCell(block, column) !== undefined)
            return false;
    }
    return true;
}

/** @param {Block} block @param {import("./operator.js").ColumnProjection} [projection] */
export function completeProjection(block, projection) {
    if (projection && hasCompleteFields(block, projection.required))
        return projection.retained;
}

/** @param {Block} block @param {FieldPath} path */
export function borrowColumn(block, path) {
    const flat = path.length === 1;
    const column = rawColumnAtPath(block, path);
    if (column && !(flat && path[0] in ordinaryRecord)) {
        const row = firstMissingCell(block, column);
        if (row === undefined) return column;
    }
}

/**
 * Borrow a complete column or materialize the selected rows. Missing top-level
 * fields are errors, while nested reads follow member-access semantics.
 * @param {Block} block
 * @param {FieldPath} path
 * @returns {import("./table.js").Column}
 */
export function requireColumn(block, path) {
    return borrowColumn(block, path) ?? materializeColumn(block, path);
}

/** @param {Block} block @param {FieldPath} path @param {Block} [output] */
export function materializeColumn(block, path, output = block) {
    const read = bindField(block, path);
    const values = new Array(output.length);
    for (let i = 0, count = rowCount(block); i < count; i++) {
        const row = physicalIndex(block, i);
        values[physicalIndex(output, i)] = read(row);
    }
    markDenseColumn(values, output.selection);
    return values;
}

/** @param {Block} block @param {readonly string[]} path */
function rawColumnAtPath(block, path) {
    let column = getColumn(block, path[0]);
    for (let i = 1; i < path.length; i++) {
        column = structField(column, path[i]);
        if (!column) return;
    }
    return column;
}

/**
 * Borrow a column only when its values match member access for this selection.
 * Readers shared between selections must check inheritance per row instead.
 * @param {Block} block
 * @param {readonly string[]} path
 */
export function findColumnPath(block, path) {
    const column = rawColumnAtPath(block, path);
    if (!column) return;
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
