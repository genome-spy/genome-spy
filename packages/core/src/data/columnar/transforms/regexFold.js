import { gatherPresentFields } from "./expandBlock.js";
import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { repeatedDictionary } from "../dictionaryColumn.js";
import { getColumn, markDenseColumn } from "../fields.js";
import { bindCellReader, hasCell, projectFields } from "../nestedColumns.js";

/**
 * @param {{columnRegex: string | string[], asValue: string | string[], skipRegex?: string, asKey?: string}} spec
 * @returns {import("../graph.js").Operator}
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
    const keyFields = names.includes(asKey) ? undefined : [asKey];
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
        /** @type {Map<string, string[]>} */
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
            sources: Array.from(samples.values()),
            retained,
            measures,
            labels: Object.freeze(Array.from(samples.keys())),
        };
    }
    return {
        name: "regexFold",
        generatedFields: keyFields && new Set(keyFields),
        run(table, _values, _sides, projection) {
            /** @type {Map<unknown, ReturnType<typeof schema>>} */
            const schemas = new Map();
            return mapBlocks(table, (block) => {
                const count = rowCount(block);
                if (!count) return { length: 0, columns: {}, file: block.file };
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
                const length = count * layout.labels.length;
                const parents = layout.retained.length
                    ? new Uint32Array(length)
                    : undefined;
                const encoded =
                    keyFields && repeatedDictionary(length, layout.labels);
                const keys = encoded?.codes ?? new Array(length);
                const values = layout.measures.map(() => new Array(length));
                const readers = layout.sources.map((sources) =>
                    layout.measures.map((i) =>
                        bindCellReader(getColumn(block, sources[i]))
                    )
                );

                let out = 0;
                for (let i = 0; i < count; i++) {
                    const row = physicalIndex(block, i);
                    for (let k = 0; k < readers.length; k++) {
                        if (parents) parents[out] = row;
                        keys[out] = encoded ? k : layout.labels[k];
                        const reads = readers[k];
                        for (let j = 0; j < reads.length; j++)
                            values[j][out] = reads[j](row);
                        out++;
                    }
                }

                if (!encoded) markDenseColumn(keys);
                for (const column of values) markDenseColumn(column);
                const inherited =
                    parents &&
                    gatherPresentFields(block, layout.retained, parents);
                return {
                    length,
                    file: block.file,
                    columns: {
                        ...inherited,
                        [asKey]: encoded ?? keys,
                        ...Object.fromEntries(
                            layout.measures.map((m, i) => [names[m], values[i]])
                        ),
                    },
                };
            });
        },
    };
}
