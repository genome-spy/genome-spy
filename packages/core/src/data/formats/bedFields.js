/**
 * The @gmod/bed parser omits placeholders when using a schema but can keep them as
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
        const field = schema[i];
        const { name, isNumeric } = field;
        if (!isBedPlaceholder(fields[i])) continue;
        if (i === 8 && isBedItemColor(name)) {
            row[name] = null;
        } else if (isNumeric) {
            row[name] = NaN;
        } else if (isBedScalarTextField(field)) {
            row[name] = null;
        }
    }
    return row;
}

/**
 * Declared scalar text fields normalize missing placeholders to null. Strand
 * keeps its existing representation; see issue #459.
 *
 * @param {{ name: string, type: string, isNumeric: boolean, isArray: boolean }} field
 */
export function isBedScalarTextField(field) {
    return (
        !field.isNumeric &&
        !field.isArray &&
        ["char", "string", "lstring"].includes(field.type) &&
        field.name.toLowerCase() !== "strand"
    );
}

/** Column 9 can contain RGB text even when declared as uint.
 * @param {string} name
 */
export function isBedItemColor(name) {
    return ["reserved", "itemrgb"].includes(name.toLowerCase());
}

/** @param {string} value */
export function isBedPlaceholder(value) {
    return value === "." || value === "";
}
