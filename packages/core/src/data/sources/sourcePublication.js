import { listColumn, rootListBlock } from "../columnar/nestedColumns.js";
import { packRows } from "../columnar/fromRows.js";

/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("../dataReadout.js").Datum} Datum */
/** @typedef {import("../columnar/block.js").Block} Block */
/** @typedef {{file: FileBatch, chunks: readonly (readonly Datum[])[]} | {file: FileBatch, block: Block}} SourceFile */
/** @typedef {{status: "ready", files: readonly SourceFile[], loadedDomain?: readonly number[]} | {status: "pending"} | {status: "failed", error: unknown}} SourcePublication */

/**
 * Convert an accepted publication, preserving order and physical file identity.
 * @param {SourcePublication} publication
 * @returns {import("../columnar/graph.js").SourceUpdate}
 */
export function toSourceUpdate(publication) {
    if (publication.status !== "ready") return publication;
    const { files, loadedDomain } = publication;
    return {
        status: "ready",
        table: [
            {
                key: null,
                metadata: loadedDomain && { loadedDomain },
                blocks: files.map((file) =>
                    "block" in file
                        ? { ...file.block, file: file.file }
                        : packFileRows(
                              file.chunks.length === 1
                                  ? file.chunks[0]
                                  : file.chunks.flat(),
                              file.file
                          )
                ),
            },
        ],
    };
}

/** @param {readonly Datum[]} rows @param {FileBatch} file */
function packFileRows(rows, file) {
    if (!Array.isArray(rows[0])) return packRows(rows, file);
    const offsets = new Uint32Array(rows.length + 1);
    const values = [];
    for (let i = 0; i < rows.length; i++) {
        const list = rows[i];
        if (!Array.isArray(list)) {
            throw new Error("Expected list rows throughout the file batch.");
        }
        for (const item of list) values.push(item);
        offsets[i + 1] = values.length;
    }
    return rootListBlock(listColumn(offsets, values), file);
}
