import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { getColumn } from "../fields.js";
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
    const generated = new Set([asKey, ...names]);
    const hasKey = !names.includes(asKey);
    if (patterns.length !== names.length)
        throw new Error('Lengths of "columnRegex" and "asValue" must match.');
    for (const pattern of patterns) {
        // Prefix an empty alternative to ask JavaScript for the capture count.
        // Based on the Core implementation (stackoverflow.com/a/79047655).
        if (new RegExp("|" + pattern.source).exec("").length !== 2)
            throw new Error(`Regex ${pattern} must have one capturing group.`);
    }
    const skip = skipRegex ? new RegExp(skipRegex) : undefined;

    /** @param {string} field */
    const retainedField = (field) =>
        !patterns.some((pattern) => pattern.test(field)) && !skip?.test(field);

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
        let retained = fields.filter(retainedField);
        let measures = names.map((_, i) => i);
        if (projection) {
            const selected = new Set(
                projectFields([...retained, ...names], projection)
            );
            retained = retained.filter((field) => selected.has(field));
            measures = measures.filter((i) => selected.has(names[i]));
        }
        return {
            sources: Array.from(samples.values()),
            retained,
            measures,
            labels: Object.freeze(Array.from(samples.keys())),
        };
    }
    return {
        name: "regexFold",
        generatedFields: hasKey ? new Set([asKey]) : undefined,
        sourceProjection:
            generated.size !== names.length + 1
                ? undefined
                : {
                      matches: patterns,
                      inputFields(outputs) {
                          if (outputs === "*") return "*";
                          const inherited = outputs.difference(generated);
                          // Keep all diagnostic alternatives for a consumed or excluded field.
                          return inherited.values().every(retainedField)
                              ? inherited
                              : "*";
                      },
                  },
        run(table, _values, _sides, projection) {
            /** @type {Map<unknown, ReturnType<typeof schema>>} */
            const schemas = new Map();
            return mapBlocks(table, (block) => {
                if (!rowCount(block))
                    return { length: 0, columns: {}, file: block.file };

                const file = block.file ?? block;
                let layout = schemas.get(file);
                if (!layout) {
                    const first = physicalIndex(block, 0);
                    layout = schema(
                        Object.keys(block.columns).filter((field) =>
                            hasCell(block.columns[field], first)
                        ),
                        projection
                    );
                    schemas.set(file, layout);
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
