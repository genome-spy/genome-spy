import { listColumn, rootListBlock } from "../columnar/nestedColumns.js";
import { packRows } from "../columnar/fromRows.js";
import {
    dictionaryBudget,
    encodeStringColumn,
} from "../columnar/dictionaryColumn.js";
import { getColumn } from "../columnar/fields.js";

/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("../dataReadout.js").Datum} Datum */
/** @typedef {import("../columnar/block.js").Block} Block */
/** @typedef {{file: FileBatch, chunks: readonly (readonly Datum[])[]} | {file: FileBatch, block: Block}} SourceFile */
/** @typedef {{length:number, accept:(file:FileBatch,domain:readonly number[])=>number}} ResidentBlock */
/** @typedef {import("../columnar/graph.js").Resident | {status: "ready", files: readonly SourceFile[], loadedDomain?: readonly number[], encodeCategories?: boolean} | {status: "pending"} | {status: "failed", error: unknown}} SourcePublication */

/**
 * Convert an accepted publication, preserving order and physical file identity.
 * @param {SourcePublication} publication
 * @param {ReadonlyMap<string, number>} [dictionaryHints] Positive weights nominate fields.
 * @returns {import("../columnar/graph.js").SourceUpdate}
 */
export function toSourceUpdate(publication, dictionaryHints) {
    if (publication.status !== "ready") return publication;
    const { files, loadedDomain } = publication;
    const fields =
        publication.encodeCategories &&
        dictionaryHints &&
        [...dictionaryHints.entries().filter(([, uses]) => uses > 0)].sort(
            (a, b) => b[1] - a[1]
        );
    const budget = fields?.length
        ? dictionaryBudget(!!loadedDomain)
        : undefined;
    return {
        status: "ready",
        table: [
            {
                key: null,
                metadata: loadedDomain && { loadedDomain },
                blocks: files.map((file) => {
                    const block =
                        "block" in file
                            ? { ...file.block, file: file.file }
                            : packFileRows(
                                  file.chunks.length === 1
                                      ? file.chunks[0]
                                      : file.chunks.flat(),
                                  file.file
                              );
                    if (!budget || block.root) return block;

                    /** @type {Record<string, import("../columnar/block.js").Column> | undefined} */
                    let columns;
                    for (const [field] of fields) {
                        const values = getColumn(block, field);
                        if (values?.length !== block.length) continue;
                        const encoded = encodeStringColumn(values, budget);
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
