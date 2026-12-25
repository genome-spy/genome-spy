import { getColumn } from "../fields.js";
import { UNIQUE_ID_KEY } from "../kernels/identifierAllocator.js";
import { bindCellReader } from "../nestedColumns.js";
import { expandBlock, expansionFields } from "./expandBlock.js";

const reservedOutputs = new Set([UNIQUE_ID_KEY, "__proto__"]);

/** @param {string[]} names @param {string} property */
function columnNames(names, property) {
    const message = `Fold "${property}" requires a nonempty list of distinct column names.`;
    if (!Array.isArray(names) || !names.length) throw new Error(message);

    const unique = new Set(names);
    if (unique.size !== names.length) throw new Error(message);
    for (const name of unique) {
        if (typeof name !== "string" || !name) throw new Error(message);
    }
    return unique;
}

/**
 * @param {Pick<import("../../../spec/transform.js").FoldParams, "fields" | "as">} spec
 * @returns {import("../graph.js").Operator}
 */
export function createFold({ fields, as = ["key", "value"] }) {
    const preserveFields = columnNames(fields, "fields");
    const generatedFields = columnNames(as, "as");
    if (as.length !== 2 || !generatedFields.isDisjointFrom(reservedOutputs)) {
        throw new Error('Fold "as" requires two non-reserved column names.');
    }

    return {
        ...expandBlock(
            "fold",
            as,
            (block) => {
                const readers = fields.map((name) =>
                    bindCellReader(getColumn(block, name))
                );
                return (row, emit) => {
                    for (let i = 0; i < fields.length; i++) {
                        emit(fields[i], readers[i](row));
                    }
                };
            },
            fields.length
        ),
        outputFields: as,
        fieldOrigin: (field) =>
            generatedFields.has(field) ? "output" : "input",
        // An explicit project can narrow the expansion under either public field policy.
        generatedFields,
        collectorProjection: {
            ...expansionFields(generatedFields, []),
            // Missing cells yield undefined, so the inputs are optional.
            preserveFields,
        },
    };
}
