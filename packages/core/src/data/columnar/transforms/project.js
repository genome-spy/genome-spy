import { gatherColumn } from "../nestedColumns.js";
import { compactSparseBlock, mapBlocks } from "../block.js";
import { borrowColumn, fieldPath, materializeColumn } from "../fields.js";

/**
 * @param {{fields?: readonly string[], as?: readonly string[], exclude?: readonly string[]}} spec
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
export function createProject({ fields, as, exclude }, locate = fieldPath) {
    if (exclude !== undefined) {
        if (fields !== undefined || as !== undefined)
            throw new Error(
                'Project "exclude" cannot be used with "fields" or "as".'
            );
        if (
            !Array.isArray(exclude) ||
            exclude.some((name) => typeof name !== "string")
        )
            throw new Error('"exclude" requires an array of column names.');

        const excludedColumns = new Set(exclude);
        return {
            name: "project",
            inputField: (field) =>
                excludedColumns.has(field) ? undefined : field,
            run: (input) =>
                mapBlocks(input, (block) => {
                    const columns = { ...block.columns };
                    for (const name of excludedColumns) delete columns[name];
                    return { ...block, columns };
                }),
        };
    }

    if (!Array.isArray(fields))
        throw new Error('Project requires either "fields" or "exclude".');
    if (as && as.length !== fields.length) {
        throw new Error('"fields" and "as" have unequal lengths.');
    }
    const paths = fields.map((name, i) => locate(name, "fields", i));
    const names =
        as ?? paths.map((path, i) => (path.length === 1 ? path[0] : fields[i]));
    return {
        name: "project",
        inputFields: () => new Set(paths.map((p) => p[0])),
        closedFields: names,
        inputField(field) {
            const path = paths[names.lastIndexOf(field)];
            return path?.length === 1 ? path[0] : undefined;
        },
        run(input) {
            return mapBlocks(input, (block) => {
                // Budget only columns that survive the projection. Bind
                // computed fields against the original rows for diagnostics.
                let missing = 0;
                const borrowed = paths.map((path) => {
                    const column = borrowColumn(block, path);
                    if (!column) missing++;
                    return column;
                });
                const output =
                    missing && block.selection
                        ? compactSparseBlock(
                              { ...block, columns: {} },
                              missing,
                              paths.length - missing
                          )
                        : block;
                const columns = Object.create(null);
                for (let i = 0; i < paths.length; i++) {
                    const column = borrowed[i];
                    columns[names[i]] = !column
                        ? materializeColumn(block, paths[i], output)
                        : block.selection && !output.selection
                          ? gatherColumn(column, block.selection)
                          : column;
                }
                return { ...output, columns };
            });
        },
    };
}
