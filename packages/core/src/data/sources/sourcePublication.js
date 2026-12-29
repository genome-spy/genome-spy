import { listColumn, rootListBlock } from "../columnar/nestedColumns.js";
import { packRows } from "../columnar/fromRows.js";
import {
    dictionaryBudget,
    encodeCategoryColumn,
} from "../columnar/dictionaryColumn.js";
import { getColumn } from "../columnar/fields.js";

/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("../dataReadout.js").Datum} Datum */
/** @typedef {import("../columnar/table.js").Block} Block */
/** @typedef {{file: FileBatch, chunks: readonly (readonly Datum[])[]} | {file: FileBatch, block: Block}} SourceFile */
/** @typedef {{length:number, accept:(file?:FileBatch,domain?:readonly number[])=>number}} ResidentBlock */
/** @typedef {{files: readonly SourceFile[]}} FileResult */
/** @typedef {FileResult | {file: FileBatch, block: Block | ResidentBlock} | {block: ResidentBlock, file?: never}} ReaderResult */
/** @typedef {import("../columnar/graph.js").Resident} Resident */
/** @typedef {{loadedDomain?: readonly number[], encodeCategories?: boolean}} FileOptions */
/** @typedef {{status: "ready"} & FileResult & FileOptions} Ready */
/** @typedef {{status: "failed", error: unknown}} Failed */
/** @typedef {Resident | Ready | {status: "pending"} | Failed} SourcePublication */

/**
 * Core supplies staged files and updates source metadata in the same transaction.
 * @typedef {FileOptions & {metadata?: import("./sourceMetadata.js").SourceMetadata}} PublicationOptions
 * @typedef {Failed | ((Resident | {status:"ready"}) & PublicationOptions)} SourceCompletion
 */

/**
 * Convert an accepted publication, preserving order and physical file identity.
 * @param {SourcePublication} publication
 * @param {ReadonlyMap<string, boolean>} [dictionaryHints]
 * @returns {import("../columnar/graph.js").SourceUpdate}
 */
export function toSourceUpdate(publication, dictionaryHints) {
    if (publication.status !== "ready") return publication;
    const { files, loadedDomain } = publication;
    const budget =
        publication.encodeCategories && dictionaryHints?.size
            ? dictionaryBudget(!!loadedDomain)
            : undefined;
    return {
        status: "ready",
        table: [
            {
                key: null,
                metadata: loadedDomain && { loadedDomain },
                blocks: files.map((file) => {
                    const block = packSourceFile(file);
                    if (!budget || block.root) return block;

                    /** @type {Record<string, import("../columnar/table.js").Column> | undefined} */
                    let columns;
                    for (const [field, encode] of dictionaryHints) {
                        if (!encode) continue;
                        const values = getColumn(block, field);
                        if (
                            !Array.isArray(values) ||
                            values.length !== block.length
                        )
                            continue;
                        const encoded = encodeCategoryColumn(values, budget);
                        if (encoded) {
                            columns ??= Object.assign(
                                Object.create(null),
                                block.columns
                            );
                            columns[field] = encoded;
                        }
                    }
                    return columns ? { ...block, columns } : block;
                }),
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

/** @param {SourceFile} file */
export function packSourceFile(file) {
    if ("block" in file) return { ...file.block, file: file.file };
    const { chunks } = file;
    return packFileRows(
        chunks.length === 1 ? chunks[0] : chunks.flat(),
        file.file
    );
}
