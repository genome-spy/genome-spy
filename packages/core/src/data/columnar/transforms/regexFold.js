import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { getColumn, isDenseColumn } from "../fields.js";
import { hasCell, projectFields } from "../nestedColumns.js";
import { foldBlock } from "./foldBlock.js";
import { repeatFields } from "./repeatFields.js";

/**
 * @param {Omit<import("../../../spec/transform.js").RegexFoldParams, "type">} spec
 * @returns {import("../operator.js").Operator}
 */
export function createRegexFold({
    columnRegex,
    asValue,
    skipRegex,
    asKey = "sample",
}) {
    const patterns = [columnRegex].flat().map((pattern) => new RegExp(pattern));
    const names = [asValue].flat();
    // A value with the same name overwrites the key. Keep that layout intact.
    const hasKey = !names.includes(asKey);
    if (patterns.length !== names.length)
        throw new Error('Lengths of "columnRegex" and "asValue" must match.');
    for (const pattern of patterns) {
        // Prefix an empty alternative to ask JavaScript for the capture count.
        // Based on the Core implementation (stackoverflow.com/a/79047655).
        if (new RegExp("|" + pattern.source).exec("").length !== 2)
            throw new Error(`Regex ${pattern} must have one capturing group.`);
    }
    const skip = skipRegex && new RegExp(skipRegex);

    /** @param {string[]} fields @param {import("../operator.js").ColumnProjection} [projection] */
    function schema(fields, projection) {
        /** @type {Map<string, (string | undefined)[]>} */
        const samples = new Map();
        for (const [i, pattern] of patterns.entries()) {
            let matched = false;
            for (const field of fields) {
                const sample = pattern.exec(field)?.[1];
                if (sample === undefined) continue;
                matched = true;
                if (!samples.has(sample)) samples.set(sample, []);
                samples.get(sample)[i] = field;
            }
            if (!matched)
                throw new Error(`No columns matching ${pattern} were found.`);
        }

        // Even an unused measure can introduce samples or fail validation.
        // Select outputs only after discovering the complete file layout.
        let retained = fields.filter(
            (field) =>
                !patterns.some((pattern) => pattern.test(field)) &&
                !skip?.test(field)
        );
        let measures = names.map((_, i) => i);
        if (projection) {
            const selected = new Set(
                projectFields([...retained, ...names], projection)
            );
            retained = retained.filter((field) => selected.has(field));
            measures = measures.filter((i) => selected.has(names[i]));
        }
        return {
            fields,
            sources: Array.from(samples.values()),
            retained,
            measures,
            labels: Object.freeze(Array.from(samples.keys())),
        };
    }
    /**
     * @typedef {object} FileLayout
     * @prop {import("../table.js").Facet} facet
     * @prop {import("../table.js").Block | undefined} dense
     * @prop {ReturnType<typeof schema>} layout
     */
    return {
        name: "regexFold",
        generatedFields: hasKey ? new Set([asKey]) : undefined,
        run(table, _values, _sides, projection) {
            /** @type {Map<unknown, FileLayout>} */
            const schemas = new Map();
            return mapBlocks(table, (block, facet) => {
                if (!rowCount(block))
                    return { length: 0, columns: {}, file: block.file };

                const file = block.file ?? block;
                const cached = schemas.get(file);
                let layout = cached?.layout;
                if (cached?.facet !== facet) {
                    const { columns, length } = block;
                    let dense = cached?.dense;

                    // A shared file can have different visible fields in each facet.
                    // Only a fully dense block can skip checking the first row.
                    if (dense?.columns !== columns || dense.length !== length) {
                        const first = physicalIndex(block, 0);
                        const keys = Object.keys(columns);
                        const complete = keys.every((name) =>
                            isDenseColumn(columns[name], length)
                        );
                        dense = complete ? block : undefined;
                        const fields = complete
                            ? keys
                            : keys.filter((name) =>
                                  hasCell(columns[name], first)
                              );
                        if (
                            fields.length !== layout?.fields.length ||
                            fields.some((name, i) => name !== layout.fields[i])
                        )
                            layout = schema(fields, projection);
                    }
                    schemas.set(file, { facet, dense, layout });
                }

                const { labels, sources, measures, retained } = layout;

                // Recheck each block. A later block of the same file may
                // have missing samples or a different storage type.
                const inputs = measures.map((i) =>
                    sources.map((fields) => {
                        const field = fields[i];
                        if (field !== undefined) return getColumn(block, field);
                    })
                );
                const folded = foldBlock(block, labels, inputs, hasKey);

                return {
                    length: folded.length,
                    file: block.file,
                    columns: {
                        ...repeatFields(block, labels.length, retained, true),
                        [asKey]: folded.keys,
                        ...Object.fromEntries(
                            measures.map((m, i) => [names[m], folded.values[i]])
                        ),
                    },
                };
            });
        },
    };
}
