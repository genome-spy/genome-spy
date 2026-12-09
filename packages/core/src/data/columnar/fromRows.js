import { markDenseColumn } from "./fields.js";

/**
 * Copy own enumerable data fields from records. Sparse columns preserve
 * absent fields. Structural cell values and file metadata are shared under the
 * same immutability convention as native input buffers.
 * @param {readonly Readonly<Record<string, unknown>>[]} rows
 * @param {unknown} [file]
 * @returns {import("./block.js").Block}
 */
export function packRows(rows, file) {
    /** @type {Record<string, {values: unknown[], present: number}>} */
    const fields = Object.create(null);
    for (let i = 0; i < rows.length; i++) {
        const record = rows[i];
        if (
            typeof record !== "object" ||
            record === null ||
            Array.isArray(record)
        ) {
            throw new Error("Columnar input requires record objects.");
        }
        for (const name of Object.keys(record)) {
            const descriptor = Object.getOwnPropertyDescriptor(record, name);
            if (!("value" in descriptor)) {
                throw new Error(
                    `Input field "${name}" must be a data property.`
                );
            }
            const field = (fields[name] ??= {
                values: new Array(rows.length),
                present: 0,
            });
            field.values[i] = descriptor.value;
            field.present++;
        }
    }
    /** @type {Record<string, unknown[]>} */
    const columns = Object.create(null);
    for (const name of Object.keys(fields)) {
        const { values, present } = fields[name];
        if (present === rows.length) markDenseColumn(values);
        columns[name] = values;
    }
    return { length: rows.length, columns, file };
}
