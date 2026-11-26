/**
 * Copy own enumerable data fields from plain records. Sparse columns preserve
 * absent fields. Structural cell values and file metadata are shared under the
 * same immutability convention as native input buffers.
 * @param {readonly Readonly<Record<string, unknown>>[]} rows
 * @param {unknown} [file]
 * @returns {import("./block.js").Block}
 */
export function packRows(rows, file) {
    /** @type {Record<string, unknown[]>} */
    const columns = Object.create(null);
    for (let i = 0; i < rows.length; i++) {
        const record = rows[i];
        const prototype = Object.getPrototypeOf(record);
        if (prototype !== Object.prototype && prototype !== null) {
            throw new Error("Columnar input requires plain records.");
        }
        for (const name of Object.keys(record)) {
            const descriptor = Object.getOwnPropertyDescriptor(record, name);
            if (!("value" in descriptor)) {
                throw new Error(
                    `Input field "${name}" must be a data property.`
                );
            }
            (columns[name] ??= new Array(rows.length))[i] = descriptor.value;
        }
    }
    return { length: rows.length, columns, file };
}
