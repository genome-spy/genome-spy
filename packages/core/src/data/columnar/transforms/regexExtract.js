import derivedFields from "../derivedFields.js";
import {
    compactSparseBlock,
    mapBlocks,
    physicalIndex,
    rowCount,
} from "../block.js";
import { bindField, fieldPath, markDenseColumn } from "../fields.js";

/** @param {{field: string, regex: string, as: string | string[], skipInvalidInput?: boolean}} spec @param {import("../fields.js").LocateField} [locate] @returns {import("../graph.js").Operator} */
export function createRegexExtract(
    { field, regex, as, skipInvalidInput },
    locate = fieldPath
) {
    const path = locate(field, "field");
    const names = [as].flat();
    const pattern = new RegExp(regex);
    return {
        name: "regexExtract",
        ...derivedFields(names, [path[0]]),
        run(table) {
            return mapBlocks(table, (input) => {
                const block = compactSparseBlock(input, names.length);
                const read = bindField(block, path);
                const outputs = names.map(() => new Array(block.length));
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const value = read(row);
                    if (typeof value !== "string" && !skipInvalidInput)
                        throw new Error(
                            "Regex extract requires a string field."
                        );
                    const match =
                        typeof value === "string" ? pattern.exec(value) : null;
                    if (!match && !skipInvalidInput)
                        throw new Error(
                            `"${value}" does not match ${pattern}.`
                        );
                    if (match && match.length !== names.length + 1)
                        throw new Error(
                            'The number of RegEx groups and the length of "as" do not match.'
                        );
                    for (let j = 0; j < outputs.length; j++)
                        outputs[j][row] = match?.[j + 1];
                }
                for (const output of outputs)
                    markDenseColumn(output, block.selection);
                return {
                    ...block,
                    columns: {
                        ...block.columns,
                        ...Object.fromEntries(
                            names.map((name, i) => [name, outputs[i]])
                        ),
                    },
                };
            });
        },
    };
}
