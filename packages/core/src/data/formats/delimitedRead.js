import { dsvFormat } from "d3-dsv";
import { read, typeParsers } from "vega-loader";
import { stringValue } from "vega-util";
import { markDenseColumn } from "../columnar/fields.js";
import { packRows } from "../columnar/fromRows.js";

/** @typedef {import("../../spec/data.js").Parse} Parse */
/** @typedef {{type?: "csv" | "tsv", parse?: Parse | "auto" | null, header?: string[]}} DelimitedFormat */
/** @typedef {import("../columnar/block.js").Block} Block */

const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;
const UINT32_MAX = 2 ** 32 - 1;

/**
 * Read a built-in CSV or TSV response as one owned block. The fallback handles
 * parse options and headers that depend on Vega's row representation.
 * @param {string} text
 * @param {DelimitedFormat} format
 * @returns {Block}
 */
export function readDelimitedColumns(text, format) {
    const readRows = () => packRows(read(text, format));
    const auto = format.parse === "auto";
    const parse = auto ? undefined : /** @type {Parse | null} */ (format.parse);
    const parsedFields = /** @type {string[]} */ (Object.keys(parse ?? {}));
    if (parsedFields.some((name) => !Object.hasOwn(typeParsers, parse[name]))) {
        return readRows();
    }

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

    if (
        names.includes("__proto__") ||
        (auto && names.includes("")) ||
        parsedFields.some((name) => !names.includes(name))
    ) {
        return readRows();
    }
    if (!length) return { length, columns: {} };

    /** @type {Record<string, import("../columnar/block.js").Column>} */
    const columns = Object.create(null);
    for (let i = 0; i < names.length; i++) {
        const name = names[i];
        const values = tokens[i];
        const type = parse && Object.hasOwn(parse, name) ? parse[name] : null;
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
