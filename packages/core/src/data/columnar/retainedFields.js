import { physicalIndex, rowCount } from "./block.js";
import { bindField, getColumn } from "./fields.js";
import { UNIQUE_ID_KEY } from "./kernels/identifierAllocator.js";
import { hasCell } from "./nestedColumns.js";
import { missingFieldError, withReadError } from "../../utils/specError.js";

/** @typedef {import("./fields.js").FieldPath} FieldPath */
/** @typedef {import("./collector.js").Snapshot} Snapshot */

/**
 * A retained field can be absent on individual sparse rows. Only nested
 * paths require reading values, using the ordinary member access diagnostics.
 * @param {Snapshot} snapshot
 * @param {FieldPath} path
 */
function checkField(snapshot, path) {
    let found = false;
    /** @type {Record<string, unknown> | undefined} */
    let parent;
    for (const { blocks } of snapshot.facets) {
        for (const block of blocks) {
            if (!rowCount(block)) continue;
            const column = getColumn(block, path[0]);
            if (!column) continue;
            if (path.length === 1) return true;
            const read = bindField(block, path.slice(0, -1), path.diagnostic);
            const hasLeaf = withReadError(
                /** @param {object} value */ (value) =>
                    Object.hasOwn(value, path.at(-1)),
                path.diagnostic
            );
            for (let i = 0, count = rowCount(block); i < count; i++) {
                const row = physicalIndex(block, i);
                if (!hasCell(column, row)) continue;
                parent = read(row);
                if (hasLeaf(parent)) found = true;
            }
        }
    }
    if (!found && parent !== undefined)
        throw missingFieldError(
            path.join("."),
            Object.keys(parent),
            path.diagnostic
        );
    return found;
}

/** @param {FieldPath[]} paths */
export function bindRetainedFields(paths) {
    return (/** @type {Snapshot} */ snapshot) => {
        for (const path of paths) {
            if (
                path[0] !== UNIQUE_ID_KEY &&
                (!snapshot.rowCount || checkField(snapshot, path))
            )
                continue;

            const available = new Set();
            for (const { blocks } of snapshot.facets) {
                for (const block of blocks) {
                    if (!rowCount(block)) continue;
                    for (const name of block.unprojectedFields ??
                        Object.keys(block.columns))
                        available.add(name);
                }
            }
            available.delete(UNIQUE_ID_KEY);
            throw missingFieldError(
                path[0],
                Array.from(available),
                path.diagnostic
            );
        }
    };
}
