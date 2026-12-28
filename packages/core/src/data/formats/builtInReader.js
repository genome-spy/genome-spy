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
    const { type } = format;
    const builtin = file && isBuiltInReader(type);
    const rows = read(
        content,
        builtin && formats(type).readColumns ? { ...format, file } : format
    );
    if (builtin && rows.length === 0 && isAutoParseFormat(type)) {
        const { columns } = formats(type)(content, format);
        // Explicit parse directives can add fields absent from the header.
        const extra =
            format.parse && format.parse !== "auto"
                ? Object.keys(format.parse)
                : [];
        if (columns.length)
            file.fieldNames = Array.from(new Set([...columns, ...extra]));
    }
    return rows;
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
