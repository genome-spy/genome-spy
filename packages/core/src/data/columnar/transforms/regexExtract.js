import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { bindField, fieldPath, getColumn } from "../fields.js";
import { hasCell, readCell } from "../nestedColumns.js";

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
        inputFields(demand) {
            // Skipped inputs can retain values under the output names.
            if (demand === "*" || skipInvalidInput) return "*";
            const fields = demand.difference(new Set(names));
            fields.add(path[0]);
            return fields;
        },
        run(table) {
            return mapBlocks(table, (block) => {
                const read = bindField(block, path);
                const outputs = new Map();
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    const row = physicalIndex(block, i);
                    const value = read(row);
                    if (typeof value !== "string") {
                        if (skipInvalidInput) continue;
                        throw new Error(
                            "Regex extract requires a string field."
                        );
                    }
                    const match = pattern.exec(value);
                    if (!match && !skipInvalidInput)
                        throw new Error(
                            `"${value}" does not match ${pattern}.`
                        );
                    if (match && match.length !== names.length + 1)
                        throw new Error(
                            'The number of RegEx groups and the length of "as" do not match.'
                        );
                    for (const [j, name] of names.entries()) {
                        let output = outputs.get(name);
                        if (!output) {
                            output = new Array(block.length);
                            const previous = getColumn(block, name);
                            for (let k = 0; previous && k < block.length; k++)
                                if (hasCell(previous, k))
                                    output[k] = readCell(previous, k);
                            outputs.set(name, output);
                        }
                        output[row] = match?.[j + 1];
                    }
                }
                return {
                    ...block,
                    columns: {
                        ...block.columns,
                        ...Object.fromEntries(outputs),
                    },
                };
            });
        },
    };
}
