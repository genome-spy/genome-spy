import { field } from "vega-util";
import { materializeRows } from "../columnar/block.js";
import {
    convertValues,
    parseFields,
    readDelimitedColumns,
} from "./delimitedRead.js";

/** @typedef {import("../columnar/table.js").Block} Block */
/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("../../spec/data.js").DataFormat} DataFormat */
/** @typedef {import("../columnar/operator.js").HeaderProjection} HeaderProjection */

/**
 * Table readers apply the requested conversions while building a dense block.
 * Binary readers can supply raw columns only when no conversions are requested.
 * @typedef {(content: any, format: DataFormat, projection: HeaderProjection | undefined, file: FileBatch) => Block | Promise<Block>} TableReader
 * @typedef {((content: any, format: any) => any) & import("../sources/urlFiles.js").ColumnarFormat} RowReader
 * @typedef {(RowReader | {readTable: TableReader}) & import("../sources/urlFiles.js").ColumnarFormat & {
 *   readTable?: TableReader, responseType?: string, autoParse?: boolean
 * }} Reader
 */

/** @type {Map<string,Reader>} */
const readers = new Map();

/**
 * Register a built-in format when its module is imported in this runtime.
 * @param {string} type
 * @param {Reader} reader
 */
export function registerReader(type, reader) {
    if (readers.has(type)) throw new Error("Duplicate data format: " + type);
    readers.set(type, reader);
}

/** @param {string} type */
export function getReader(type) {
    return readers.get(type);
}

/** @param {any} content @param {{property?:string}} format */
function json(content, format) {
    const value = typeof content === "string" ? JSON.parse(content) : content;
    return format.property ? field(format.property)(value) : value;
}
json.responseType = "json";
registerReader("json", json);

const delimited = {
    autoParse: true,
    /** @type {typeof readDelimitedColumns} */
    readTable: (text, format, projection, file) =>
        readDelimitedColumns(text, format, projection, file),
};
for (const type of ["csv", "tsv", "dsv"]) registerReader(type, delimited);

/** @param {string} type */
export function isDelimitedFormat(type) {
    return getReader(type) === delimited;
}

/**
 * Read records for callers outside the columnar graph and row-based formats.
 * @param {any} content
 * @param {{type?: string, parse?: import("../../spec/data.js").Parse | "auto" | null}} format
 * @param {FileBatch} [file]
 */
export function readFileRows(content, format, file) {
    const { type = "json", parse } = format;
    const reader = getReader(type);
    if (reader === delimited) {
        const block = readDelimitedColumns(content, format, undefined, file);
        return Array.from(materializeRows([block]));
    }
    if (typeof reader !== "function") {
        throw new Error("No row reader for format: " + type);
    }

    const options = file && reader.readColumns ? { ...format, file } : format;
    const rows = reader(content, options);
    if (!parse) return rows;
    return rows instanceof Promise
        ? rows.then((data) => parseRows(data, parse, file))
        : parseRows(rows, parse, file);
}

/**
 * @param {Record<string, any>[]} rows
 * @param {import("../../spec/data.js").Parse | "auto"} parse
 * @param {FileBatch} [file]
 */
function parseRows(rows, parse, file) {
    const names =
        parse === "auto" ? Object.keys(rows[0] ?? {}) : parseFields(parse);
    if (!rows.length) {
        if (file?.fieldNames)
            file.fieldNames = extendFieldNames(file.fieldNames, names);
        return rows;
    }
    for (const name of names) {
        const values = rows.map((row) => row[name]);
        const converted = convertValues(
            values,
            name,
            parse === "auto" ? undefined : parse[name]
        );
        for (let i = 0; i < rows.length; i++) rows[i][name] = converted[i];
    }
    return rows;
}

/**
 * Parse directives and URL descriptors can add fields to a known schema.
 * @param {readonly string[]} names
 * @param {string[]} fields
 */
export function extendFieldNames(names, fields) {
    return fields.length ? Array.from(new Set([...names, ...fields])) : names;
}
