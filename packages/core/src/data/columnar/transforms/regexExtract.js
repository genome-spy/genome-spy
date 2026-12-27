import derivedFields from "../derivedFields.js";
import {
    compactSparseBlock,
    mapBlocks,
    physicalIndex,
    rowCount,
} from "../block.js";
import { bindField, fieldPath, markDenseColumn } from "../fields.js";

/** @param {Omit<import("../../../spec/transform.js").RegexExtractParams, "type">} spec @param {import("../fields.js").LocateField} [locate] @returns {import("../operator.js").Operator} */
export function createRegexExtract(
    { field, regex, as, skipInvalidInput },
    locate = fieldPath
) {
    const path = locate(field, "field");
    const names = [as].flat();
    const pattern = new RegExp(regex);
    return {
        name: "regexExtract",
        ...derivedFields(names, [path[0]], { fixed: true }),
        run(table) {
            return mapBlocks(table, (input) => {
                const block = compactSparseBlock(input, names.length);
                const read = bindField(block, path);
                const outputs = names.map(() => new Array(block.length));
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const value = read(row);
                    const match =
                        typeof value === "string" ? pattern.exec(value) : null;
                    if (!match && !skipInvalidInput)
                        throw new Error(
                            typeof value === "string"
                                ? `"${value}" does not match ${pattern}.`
                                : "Regex extract requires a string field."
                        );
                    if (match && match.length !== names.length + 1)
                        throw new Error(
                            'The number of RegEx groups and the length of "as" do not match.'
                        );
                    for (let j = 0; j < outputs.length; j++)
                        outputs[j][row] = match?.[j + 1];
                }

                const columns = Object.assign(
                    Object.create(null),
                    block.columns
                );
                for (let i = 0; i < names.length; i++) {
                    markDenseColumn(outputs[i], block.selection);
                    columns[names[i]] = outputs[i];
                }
                return { ...block, columns };
            });
        },
    };
}
