import { formats, read } from "vega-loader";
import { isAutoParseFormat } from "../sources/dataUtils.js";

/**
 * Vega strips DSV column names after parsing. Recover them only for an
 * empty built-in read, when there is no first row to describe the fields.
 * @param {unknown} content
 * @param {{type?: string, parse?:import("../../spec/data.js").Parse|"auto"|null}} format
 * @param {import("../../types/flowBatch.js").FileBatch} [file]
 */
export function readFileRows(content, format, file) {
    const { type, parse } = format;
    if (!file || !isBuiltInReader(type)) return read(content, format);
    const reader = formats(type);
    if (reader.readColumns) return read(content, { ...format, file });

    const rows = read(content, format);
    if (rows.length === 0 && isAutoParseFormat(type)) {
        const { columns } = reader(content, format);
        const fields = parse === "auto" ? undefined : parse;
        if (columns.length) file.fieldNames = extendFieldNames(columns, fields);
    }
    return rows;
}

/**
 * Parse directives and URL descriptors can add fields to a known schema.
 * @param {readonly string[]} names
 * @param {Record<string,unknown>} [fields]
 */
export function extendFieldNames(names, fields) {
    return fields
        ? Array.from(new Set([...names, ...Object.keys(fields)]))
        : names;
}

// Capture Vega's defaults when Core loads. A replacement registered by an
// embedder exists only in the main thread's registry.
const readers = new Map(
    ["csv", "tsv", "dsv", "json", "topojson"].map((type) => [
        type,
        formats(type),
    ])
);

/** @param {string} type @param {Parameters<typeof formats>[1]} reader */
export function registerReader(type, reader) {
    readers.set(type, reader);
    formats(type, reader);
}

/** @param {string} type */
export function isBuiltInReader(type) {
    return readers.has(type) && readers.get(type) === formats(type);
}
