import { dsvFormat } from "d3-dsv";
import { read, typeParsers } from "vega-loader";
import { stringValue } from "vega-util";
import { markDenseColumn } from "../columnar/fields.js";
import { packRows } from "../columnar/fromRows.js";

/** @typedef {import("../../spec/data.js").Parse} Parse */
/** @typedef {{type?: "csv" | "tsv", parse?: Parse | "auto" | null, header?: string[]}} DelimitedFormat */
/** @typedef {import("../columnar/table.js").Block} Block */
/** @typedef {{names: string[], tokens: string[][], length: number}} DelimitedTokens */

const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;
const UINT32_MAX = 2 ** 32 - 1;

/**
 * Read a built-in CSV or TSV response as one owned block. The fallback handles
 * parse options and headers that depend on Vega's row representation.
 * @param {string} text
 * @param {DelimitedFormat} format
 * @param {import("../columnar/operator.js").HeaderProjection} [projection]
 * @param {import("../../types/flowBatch.js").FileBatch} [file]
 * @returns {Block}
 */
export function readDelimitedColumns(text, format, projection, file) {
    const readRows = () => packRows(read(text, format));
    const parse = getDelimitedColumnParse(format);
    if (parse === undefined) return readRows();

    const delimiter = format.type === "tsv" ? "\t" : ",";
    // Match the synthetic header used by the Vega reader.
    const source = format.header
        ? format.header.map(stringValue).join(delimiter) + "\n" + text
        : text;

    /** @type {string[]} */
    let names = [];
    /** @type {number[]} */
    let indices = [];
    /** @type {string[][]} */
    let tokens = [];
    let length = 0;

    dsvFormat(delimiter).parseRows(
        source,
        /** @returns {null} */ (row, index) => {
            if (index === 0) {
                // D3 uses the last cell for a repeated header name.
                const fields = new Map(row.map((name, index) => [name, index]));
                if (projection && (!parse || parse === "auto"))
                    projectHeader(fields, projection, file);
                names = Array.from(fields.keys());
                indices = Array.from(fields.values());
                tokens = names.map(/** @returns {string[]} */ () => []);
            } else {
                for (let i = 0; i < tokens.length; i++) {
                    tokens[i].push(row[indices[i]] ?? "");
                }
                length++;
            }
            return null;
        }
    );

    return (
        readDelimitedTokenColumns({ names, tokens, length }, parse) ??
        readRows()
    );
}

/**
 * Leave unknown names and special headers to the usual diagnostic and row paths.
 * @param {Map<string, number>} fields
 * @param {import("../columnar/operator.js").HeaderProjection} projection
 * @param {import("../../types/flowBatch.js").FileBatch} [file]
 */
function projectHeader(fields, { required, retained, matches }, file) {
    if (fields.has("__proto__") || fields.has("")) return;
    for (const name of required) if (!fields.has(name)) return;
    if (file) file.fieldNames = Array.from(fields.keys());
    for (const name of fields.keys()) {
        if (!retained.has(name) && !matches?.some((p) => p.test(name)))
            fields.delete(name);
    }
}

/**
 * Identify conversion rules that can be applied independently to columns.
 * @param {DelimitedFormat} format
 * @returns {Parse | "auto" | null | undefined}
 */
export function getDelimitedColumnParse(format) {
    const parse = format.parse ?? null;
    if (
        parse &&
        parse !== "auto" &&
        Object.values(parse).some((type) => !Object.hasOwn(typeParsers, type))
    ) {
        return undefined;
    }
    return parse;
}

/**
 * Convert an already tokenized file, using the same interpretation regardless
 * of how the tokens were found. Undefined requests Vega's row-based handling.
 * @param {DelimitedTokens} data
 * @param {Parse | "auto" | null} parse
 * @returns {Block | undefined}
 */
export function readDelimitedTokenColumns({ names, tokens, length }, parse) {
    const auto = parse === "auto";
    const directives = auto ? null : /** @type {Parse | null} */ (parse);
    const parsedFields = /** @type {string[]} */ (
        Object.keys(directives ?? {})
    );

    if (
        names.includes("__proto__") ||
        (auto && names.includes("")) ||
        parsedFields.some((name) => !names.includes(name))
    ) {
        return undefined;
    }
    if (!length) return { length, columns: {} };

    /** @type {Record<string, import("../columnar/table.js").Column>} */
    const columns = Object.create(null);
    for (let i = 0; i < names.length; i++) {
        const name = names[i];
        const values = tokens[i];
        const type =
            directives && Object.hasOwn(directives, name)
                ? directives[name]
                : null;
        let column;
        if (auto) {
            column = inferColumn(values);
        } else if (type === "number" || type === "integer") {
            column = readNumbers(values, false);
        } else {
            column =
                type && type !== "unknown"
                    ? convertColumn(values, type)
                    : values;
        }
        markDenseColumn(column);
        columns[name] = column;
    }

    return { length, columns };
}

/** @param {string[]} values */
function inferColumn(values) {
    if (values.every((value) => value === "true" || value === "false")) {
        return convertColumn(values, "boolean");
    }

    // A numeric candidate must be confirmed across the entire column. Retain
    // the tokens until then, since one late value can make the column textual.
    if (!Number.isNaN(+values[0])) {
        const numeric = readNumbers(values, true);
        if (numeric) return numeric;
    }

    const type = values.every((value) => !Number.isNaN(Date.parse(value)))
        ? "date"
        : "string";
    return convertColumn(values, type);
}

/** @param {string[]} values @param {string} type */
function convertColumn(values, type) {
    const convert = typeParsers[type];
    // The optional second argument to the date converter is a parser.
    return values.map((value) => convert(value));
}

/**
 * Parse each token once per numeric column. Vega uses the same converter for
 * integer and number, so the storage width depends on the converted values.
 * @param {string[]} tokens
 * @param {boolean} infer
 */
function readNumbers(tokens, infer) {
    const nullable = tokens.includes("");
    const values = nullable
        ? new Array(tokens.length)
        : new Float64Array(tokens.length);
    let integer = !nullable;
    let min = 0;
    let max = 0;

    for (let i = 0; i < tokens.length; i++) {
        const value = typeParsers.number(tokens[i]);
        if (infer && Number.isNaN(value)) return undefined;
        values[i] = value;
        if (integer) {
            integer = Number.isInteger(value) && !Object.is(value, -0);
            if (integer) {
                if (value < min) min = value;
                if (value > max) max = value;
            }
        }
    }

    if (integer && min >= INT32_MIN && max <= INT32_MAX) {
        return new Int32Array(values);
    }
    if (integer && min >= 0 && max <= UINT32_MAX) {
        return new Uint32Array(values);
    }
    return values;
}
