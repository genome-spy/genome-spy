import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { repeatedDictionary } from "../dictionaryColumn.js";
import { completeProjection, getColumn, markDenseColumn } from "../fields.js";
import { UNIQUE_ID_KEY } from "../kernels/identifierAllocator.js";
import {
    allocateTypedColumn,
    bindCellReader,
    gatherFields,
} from "../nestedColumns.js";
import { expansionFields } from "./expandBlock.js";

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
export function createFold({ fields: inputFields, as = ["key", "value"] }) {
    const preserveFields = columnNames(inputFields, "fields");
    const fields = Object.freeze(Array.from(preserveFields));
    const generatedFields = columnNames(as, "as");
    if (as.length !== 2 || !generatedFields.isDisjointFrom(reservedOutputs)) {
        throw new Error('Fold "as" requires two non-reserved column names.');
    }

    return {
        name: "fold",
        outputFields: as,
        fieldOrigin: (field) => (as.includes(field) ? "output" : "input"),
        // An explicit project can narrow the expansion under either public field policy.
        generatedFields,
        collectorProjection: {
            ...expansionFields(generatedFields, []),
            // Missing cells yield undefined, so the inputs are optional.
            preserveFields,
        },
        run(table, _values, _sides, projection) {
            return mapBlocks(table, (block) => {
                const count = rowCount(block);
                const length = count * fields.length;
                const parents = new Uint32Array(length);
                const encoded = repeatedDictionary(length, fields);
                const keys = encoded?.codes ?? new Array(length);
                const sources = fields.map((name) => getColumn(block, name));
                const readers = sources.map(bindCellReader);

                // A short or missing column must still emit undefined.
                const first = sources[0];
                const values =
                    ArrayBuffer.isView(first) &&
                    sources.every(
                        (column) =>
                            column?.constructor === first.constructor &&
                            column.length === block.length
                    )
                        ? allocateTypedColumn(first, length)
                        : new Array(length);

                let out = 0;
                for (let i = 0; i < count; i++) {
                    const row = physicalIndex(block, i);
                    for (let j = 0; j < fields.length; j++) {
                        parents[out] = row;
                        keys[out] = encoded ? j : fields[j];
                        values[out] = readers[j](row);
                        out++;
                    }
                }

                const retained = completeProjection(block, projection);
                const columns = gatherFields(block.columns, parents, retained);
                if (!encoded) markDenseColumn(keys);
                markDenseColumn(values);
                columns[as[0]] = encoded ?? keys;
                columns[as[1]] = values;
                return { length, file: block.file, columns };
            });
        },
    };
}
