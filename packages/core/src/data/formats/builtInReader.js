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
        if (columns.length) file.fieldNames = delimitedFields(columns, parse);
    }
    return rows;
}

/**
 * Explicit parse directives can add fields absent from a delimited header.
 * @param {string[]} columns
 * @param {Record<string,unknown>|"auto"|null} [parse]
 */
export function delimitedFields(columns, parse) {
    const extra = parse && parse !== "auto" ? Object.keys(parse) : [];
    return Array.from(new Set([...columns, ...extra]));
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
