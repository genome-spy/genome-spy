import { getColumn } from "../fields.js";
import { UNIQUE_ID_KEY } from "../kernels/identifierAllocator.js";
import { bindCellReader } from "../nestedColumns.js";
import { expandBlock, expansionFields } from "./expandBlock.js";

/** @param {string[]} names */
function validNames(names) {
    if (!Array.isArray(names) || !names.length) return false;
    for (const name of names) {
        if (typeof name !== "string" || !name.length) return false;
    }
    return new Set(names).size === names.length;
}

/**
 * @param {Pick<import("../../../spec/transform.js").FoldParams, "fields" | "as">} spec
 * @returns {import("../graph.js").Operator}
 */
export function createFold({ fields, as = ["key", "value"] }) {
    if (!validNames(fields)) {
        throw new Error(
            'Fold "fields" requires a nonempty list of distinct column names.'
        );
    }
    if (
        !validNames(as) ||
        as.length !== 2 ||
        as.includes(UNIQUE_ID_KEY) ||
        as.includes("__proto__")
    ) {
        throw new Error(
            'Fold "as" requires two distinct, non-reserved column names.'
        );
    }

    const generatedFields = new Set(as);
    return {
        ...expandBlock("fold", as, (block) => {
            const readers = fields.map((name) =>
                bindCellReader(getColumn(block, name))
            );
            return (row, emit) => {
                for (let i = 0; i < fields.length; i++) {
                    emit(fields[i], readers[i](row));
                }
            };
        }),
        outputFields: as,
        fieldOrigin: (field) =>
            generatedFields.has(field) ? "output" : "input",
        // An explicit project can narrow the expansion under either public field policy.
        generatedFields,
        collectorProjection: {
            ...expansionFields(generatedFields, []),
            // Missing cells yield undefined, so the inputs are optional.
            preserveFields: new Set(fields),
        },
    };
}
