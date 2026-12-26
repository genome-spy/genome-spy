import { mapBlocks } from "../block.js";
import {
    completeProjection,
    fieldPath,
    getColumn,
    requireColumn,
} from "../fields.js";
import { UNIQUE_ID_KEY } from "../kernels/identifierAllocator.js";
import { expansionFields } from "./expandBlock.js";
import { foldBlock } from "./foldBlock.js";
import { repeatFields } from "./repeatFields.js";

/** @param {string[]} names */
function validNames(names) {
    if (!Array.isArray(names)) return false;
    for (const name of names)
        if (typeof name !== "string" || !name) return false;
    return true;
}

/**
 * @param {Pick<import("../../../spec/transform.js").FoldParams, "fields" | "as">} spec
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
export function createFold(
    { fields, as = ["key", "value"] },
    locate = fieldPath
) {
    if (!validNames(fields) || !fields.length)
        throw new Error(
            'Fold "fields" requires a nonempty list of field names.'
        );
    if (
        !validNames(as) ||
        as.length !== 2 ||
        as.includes(UNIQUE_ID_KEY) ||
        as.includes("__proto__")
    )
        throw new Error('Fold "as" requires two non-reserved column names.');

    const paths = fields.map((name, i) => locate(name, "fields", i));
    if (paths.some((path) => !path.length))
        throw new Error('Fold "fields" cannot contain an empty field path.');

    const labels = Object.freeze(
        paths.map((path, i) => (path.length === 1 ? path[0] : fields[i]))
    );

    // Repeated labels must not become distinct dictionary levels.
    const unique = new Set(labels).size === labels.length;
    const generatedFields = new Set(as);

    return {
        name: "fold",
        fieldOrigin: (field) => (as.includes(field) ? "output" : "input"),
        // An explicit project can narrow the expansion under either public field policy.
        generatedFields,
        collectorProjection: {
            ...expansionFields(generatedFields, []),
            // Missing cells yield undefined, so the inputs are optional.
            preserveFields: new Set(paths.map((path) => path[0])),
        },
        run(table, _values, _sides, projection) {
            return mapBlocks(table, (block) => {
                const retained = completeProjection(block, projection);
                const names = Object.keys(block.columns);
                const inherited = retained
                    ? names.filter((name) => retained.has(name))
                    : names;

                const sources = paths.map((path) =>
                    path.length === 1
                        ? getColumn(block, path[0])
                        : requireColumn(block, path)
                );
                const { length, keys, values } = foldBlock(
                    block,
                    labels,
                    [sources],
                    unique
                );

                const columns = repeatFields(block, labels.length, inherited);
                columns[as[0]] = keys;
                columns[as[1]] = values[0];
                return { length, file: block.file, columns };
            });
        },
    };
}
