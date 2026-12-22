/**
 * @gmod/bed omits placeholders when using a schema but can keep them as
 * literal strings in shorter BED records. Preserve the difference between
 * a missing value and a column the file doesn't have.
 *
 * @param {import("@gmod/bed").default} parser
 * @param {string[]} fields
 * @param {boolean} [hasAutoSql]
 */
export function parseBedRow(parser, fields, hasAutoSql = false) {
    /** @type {Record<string, any>} */
    const row = parser.parseLine(fields);
    // Without a schema, columns after score have positional names unless
    // the parser recognized a BED12 record.
    const schema = parser.autoSql.fields;
    const end = hasAutoSql || row.blockSizes ? schema.length : 5;
    for (let i = 3; i < end && i < fields.length; i++) {
        const { name, isNumeric } = schema[i];
        if ((name === "name" || isNumeric) && isBedPlaceholder(fields[i])) {
            row[name] = null;
        }
    }
    return row;
}

/** @param {string} value */
export function isBedPlaceholder(value) {
    return value === "." || value === "";
}
