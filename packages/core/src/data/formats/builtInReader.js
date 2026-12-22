import { formats } from "vega-loader";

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
