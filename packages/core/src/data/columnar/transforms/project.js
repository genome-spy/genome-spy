import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import {
    bindField,
    fieldPath,
    findColumnPath,
    firstMissingCell,
    requireColumn,
} from "../fields.js";

/**
 * @param {{fields: readonly string[], as?: readonly string[]}} spec
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
 */
export function createProject({ fields, as }, locate = fieldPath) {
    if (as && as.length !== fields.length) {
        throw new Error('"fields" and "as" have unequal lengths.');
    }
    const paths = fields.map((name, i) => locate(name, "fields", i));
    const names =
        as ?? paths.map((path, i) => (path.length === 1 ? path[0] : fields[i]));
    return {
        name: "project",
        inputProjection: paths,
        outputFields: names,
        traceDictionaryInput(field) {
            const path = paths[names.lastIndexOf(field)];
            return path?.length === 1 ? path[0] : undefined;
        },
        run(input) {
            return mapBlocks(input, (block) => {
                const columns = Object.fromEntries(
                    paths.map((path, i) => {
                        if (path.length === 1)
                            return [
                                names[i],
                                requireColumn(block, path[0], path.location),
                            ];

                        const existing = findColumnPath(block, path);
                        if (
                            existing &&
                            firstMissingCell(block, existing) === undefined
                        )
                            return [names[i], existing];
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
