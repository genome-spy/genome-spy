import { physicalIndex, rowCount } from "./block.js";
import { bindField, getColumn } from "./fields.js";
import { UNIQUE_ID_KEY } from "./kernels/identifierAllocator.js";
import { hasCell } from "./nestedColumns.js";
import { missingFieldError, withReadError } from "../../utils/specError.js";

/** @typedef {import("./table.js").Block} Block */
/** @typedef {import("./fields.js").FieldPath} FieldPath */
/** @typedef {import("./collector.js").Snapshot} Snapshot */

/** @param {Block} block */
function declaredFields(block) {
    return /** @type {import("../../types/flowBatch.js").FileBatch} */ (
        block.file
    )?.fieldNames;
}

/**
 * A retained field can be absent on individual sparse rows. Only nested
 * paths require reading values, using the ordinary member access diagnostics.
 * @param {Snapshot} snapshot
 * @param {FieldPath} path
 * @param {"source" | "output" | "absent" | undefined} origin
 */
function checkField(snapshot, path, origin) {
    if (origin === "absent") return false;
    if (origin === "output" && path.length === 1) return true;

    let found = false;
    /** @type {Record<string, unknown> | undefined} */
    let parent;
    let declared = false;
    for (const { blocks } of snapshot.facets) {
        for (const block of blocks) {
            const column = getColumn(block, path[0]);
            if (!column) {
                const names =
                    origin === "source" ? declaredFields(block) : undefined;
                if (!names && !snapshot.rowCount) return true;
                if (names) {
                    declared = true;
                    found ||=
                        (path.length === 1 || !snapshot.rowCount) &&
                        names.includes(path[0]);
                }
                continue;
            }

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
    return found || (!snapshot.rowCount && !declared);
}

/**
 * Trace only explicit roots once at binding time. Unknown empty schemas
 * defer validation until a later publication supplies field information.
 * @param {FieldPath[]} paths
 * @param {(field: string) => "source" | "output" | "absent" | undefined} getOrigin
 */
export function bindRetainedFields(paths, getOrigin) {
    const fields = paths.map((path) => ({
        path,
        origin: path[0] === UNIQUE_ID_KEY ? "absent" : getOrigin(path[0]),
    }));
    return (/** @type {Snapshot} */ snapshot) => {
        for (const { path, origin } of fields) {
            if (checkField(snapshot, path, origin)) continue;

            const available = new Set();
            for (const { blocks } of snapshot.facets) {
                for (const block of blocks) {
                    for (const name of declaredFields(block) ?? []) {
                        if (getOrigin(name) === "source") available.add(name);
                    }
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
