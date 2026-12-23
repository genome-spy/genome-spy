import { mapBlocks } from "../block.js";
import { closedSchema, fieldPath, requireColumn } from "../fields.js";

/**
 * @param {{fields?: readonly string[], as?: readonly string[], exclude?: readonly string[]}} spec
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../graph.js").Operator}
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
            fieldOrigin: (field) =>
                excludedColumns.has(field) ? "absent" : "input",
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
        outputFields: names,
        fieldOrigin: closedSchema(names),
        traceDictionaryInput(field) {
            const path = paths[names.lastIndexOf(field)];
            return path?.length === 1 ? path[0] : undefined;
        },
        run(input) {
            return mapBlocks(input, (block) => {
                const columns = Object.fromEntries(
                    paths.map((path, i) => [
                        names[i],
                        requireColumn(block, path),
                    ])
                );
                return { ...block, columns };
            });
        },
    };
}
