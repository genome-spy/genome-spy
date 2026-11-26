import { splitAccessPath } from "vega-util";
import { physicalIndex, rowCount } from "./block.js";

/** @typedef {import("./block.js").Block} Block */

const ordinaryRecord = Object.freeze({});

/** @param {string} field */
export function fieldPath(field) {
    return splitAccessPath(field);
}

/** @param {Block} block @param {string} name */
export function getColumn(block, name) {
    return Object.hasOwn(block.columns, name) ? block.columns[name] : undefined;
}

/** @param {Block} block @param {string} name @param {number} row */
function missingField(block, name, row) {
    const fields = Object.keys(block.columns).filter((key) =>
        Object.hasOwn(block.columns[key], row)
    );
    return new Error(
        `Invalid field "${name}". Available fields or properties: ${fields.join(", ")}`
    );
}

/** @param {Block} block @param {readonly string[]} path @returns {(row: number) => any} */
export function bindField(block, path) {
    const [name, ...nested] = path;
    const column = getColumn(block, name);
    return (row) => {
        let value;
        if (column && Object.hasOwn(column, row)) {
            value = column[row];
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
 * Bind a direct column after checking required fields on the selected rows.
 * Keep holes in unselected positions, and share storage for ordinary columns.
 * @param {Block} block
 * @param {string} name
 * @returns {import("./block.js").Column}
 */
export function requireColumn(block, name) {
    const column = getColumn(block, name);
    const direct = column && !(name in ordinaryRecord);
    const count = rowCount(block);
    if (direct) {
        for (let i = 0; i < count; i++) {
            const row = physicalIndex(block, i);
            if (!Object.hasOwn(column, row))
                throw missingField(block, name, row);
        }
        return column;
    }
    const read = bindField(block, [name]);
    const values = new Array(block.length);
    for (let i = 0; i < count; i++) {
        const row = physicalIndex(block, i);
        values[row] = read(row);
    }
    return values;
}
