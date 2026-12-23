import { physicalIndex, rowCount } from "./block.js";
import { bindField, getColumn } from "./fields.js";
import { UNIQUE_ID_KEY } from "./kernels/identifierAllocator.js";
import { hasCell } from "./nestedColumns.js";
import { missingFieldError } from "../../utils/specError.js";

/** @typedef {import("./block.js").Block} Block */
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
 * @param {boolean} inherited Whether file declarations still apply to this field.
 */
function checkField(snapshot, path, inherited) {
    let found = false;
    let sawDeclaration = false;
    let complete = inherited;
    for (const { blocks } of snapshot.facets) {
        for (const block of blocks) {
            const column = getColumn(block, path[0]);
            if (column) {
                if (path.length === 1) return true;
                found = true;
                const read = bindField(block, path);
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    if (hasCell(column, row)) read(row);
                }
            } else if (inherited) {
                const fields = declaredFields(block);
                if (fields) {
                    sawDeclaration = true;
                    if (fields.includes(path[0])) found = true;
                } else {
                    complete = false;
                }
            }
        }
    }
    return found || (!snapshot.rowCount && !(sawDeclaration && complete));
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
            if (origin === "output" && path.length === 1) continue;
            if (
                origin !== "absent" &&
                checkField(snapshot, path, origin === "source")
            )
                continue;

            const available = new Set();
            for (const { blocks } of snapshot.facets) {
                for (const block of blocks) {
                    for (const name of declaredFields(block) ?? []) {
                        if (getOrigin(name) === "source") available.add(name);
                    }
                    for (const name of Object.keys(block.columns))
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
