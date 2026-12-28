import { field } from "vega-util";
import { materializeRows } from "../columnar/block.js";
import {
    convertValues,
    parseFields,
    readDelimitedColumns,
} from "./delimitedRead.js";

/** @typedef {import("../columnar/table.js").Block} Block */
/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("../../spec/data.js").Parse} Parse */
/** @typedef {import("./delimitedRead.js").DelimitedFormat & {property?:string}} ReadFormat */
/** @typedef {import("../columnar/operator.js").HeaderProjection} HeaderProjection */

/**
 * Table readers apply the requested conversions while building a dense block.
 * Binary readers take their types from the file schema.
 * @typedef {(content: any, format: ReadFormat, projection: HeaderProjection | undefined, file: FileBatch) => Block | Promise<Block>} TableReader
 * @typedef {import("../dataReadout.js").Datum[]} Rows
 * @typedef {(content: any, format: any) => Rows | Promise<Rows>} RowReader
 * @typedef {(RowReader | {readTable: TableReader}) & import("../sources/urlFiles.js").ColumnarFormat & {
 *   readTable?: TableReader, responseType?: string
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

/**
 * @param {string} type
 * @param {ReadFormat["parse"]} [parse]
 */
export function getReader(type, parse) {
    const reader = readers.get(type);
    if (reader?.readColumns && parse != null) {
        throw new Error(
            `format.parse is not supported for ${type}. Remove it or use a formula transform to convert values.`
        );
    }
    return reader;
}

/** @param {any} content @param {{property?:string}} format */
function json(content, format) {
    const value = typeof content === "string" ? JSON.parse(content) : content;
    return format.property ? field(format.property)(value) : value;
}
json.responseType = "json";
registerReader("json", json);

const delimited = { readTable: readDelimitedColumns };
for (const type of ["csv", "tsv", "dsv"]) registerReader(type, delimited);

/** @param {string} type */
export function isDelimitedFormat(type) {
    return getReader(type) === delimited;
}

/**
 * Read records for callers outside the columnar graph and row-based formats.
 * @param {any} content
 * @param {ReadFormat} format
 * @param {FileBatch} [file]
 */
export function readFileRows(content, format, file) {
    const { type = "json", parse } = format;
    const reader = getReader(type, parse);
    if (reader?.readTable) {
        const block = reader.readTable(
            content,
            format,
            undefined,
            file ?? { type: "file" }
        );
        return block instanceof Promise ? block.then(toRows) : toRows(block);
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

/** @param {Block} block */
function toRows(block) {
    return Array.from(materializeRows([block]));
}

/**
 * @param {Record<string, any>[]} rows
 * @param {Parse | "auto"} parse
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
