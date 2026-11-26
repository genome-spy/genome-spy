import { hasCell } from "../nestedColumns.js";
import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import {
    bindField,
    fieldPath,
    findColumnPath,
    requireColumn,
} from "../fields.js";

/**
 * @param {{fields: readonly string[], as?: readonly string[]}} spec
 * @returns {import("../graph.js").Operator}
 */
export function createProject({ fields, as }) {
    if (as && as.length !== fields.length) {
        throw new Error('"fields" and "as" have unequal lengths.');
    }
    const paths = fields.map(fieldPath);
    const names =
        as ?? paths.map((path, i) => (path.length === 1 ? path[0] : fields[i]));
    return {
        name: "project",
        run(input) {
            return mapBlocks(input, (block) => {
                const columns = Object.fromEntries(
                    paths.map((path, i) => {
                        if (path.length === 1)
                            return [names[i], requireColumn(block, path[0])];

                        const existing = findColumnPath(block, path);
                        const count = rowCount(block);
                        if (existing) {
                            let complete = true;
                            for (let j = 0; j < count; j++) {
                                if (hasCell(existing, physicalIndex(block, j)))
                                    continue;
                                complete = false;
                                break;
                            }
                            if (complete) return [names[i], existing];
                        }
                        const read = bindField(block, path);
                        const column = new Array(block.length);
                        for (
                            let j = 0, count = rowCount(block);
                            j < count;
                            j++
                        ) {
                            const row = physicalIndex(block, j);
                            column[row] = read(row);
                        }
                        return [names[i], column];
                    })
                );
                return { ...block, columns };
            });
        },
    };
}
