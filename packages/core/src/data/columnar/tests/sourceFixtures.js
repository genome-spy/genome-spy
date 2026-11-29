import { toSourceUpdate } from "../../sources/sourcePublication.js";
import { readRows } from "./fixtures.js";

/** @param {import("../../sources/dataSource.js").default} source */
export function captureSource(source) {
    /** @type {import("../../sources/sourcePublication.js").SourcePublication[]} */
    const publications = [];
    source.connectPublication((publication) => publications.push(publication));
    return publications;
}

/** @param {import("../../sources/sourcePublication.js").SourcePublication[]} publications */
export function readSourceRows(publications) {
    const update = toSourceUpdate(publications.at(-1));
    if (update.status !== "ready")
        throw new Error("Expected a ready publication.");
    return readRows(update.table);
}
