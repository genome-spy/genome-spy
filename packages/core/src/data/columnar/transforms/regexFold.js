import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import {
    allocateDictionaryCodes,
    bindDictionaryField,
    dictionaryColumn,
    isDictionaryColumn,
} from "../dictionaryColumn.js";
import { getColumn, markDenseColumn } from "../fields.js";
import { isLazyStringColumn } from "../lazyStringColumn.js";
import { hasCell, isList, isStruct, readCell } from "../nestedColumns.js";

/**
 * @param {{columnRegex: string | string[], asValue: string | string[], skipRegex?: string, asKey?: string}} spec
 * @param {(field: string) => number | undefined} [dictionaryHint] Zero keeps the key plain.
 * @returns {import("../graph.js").Operator}
 */
export function createRegexFold(
    { columnRegex, asValue, skipRegex, asKey = "sample" },
    dictionaryHint
) {
    const patterns = [columnRegex].flat().map((pattern) => new RegExp(pattern));
    const names = [asValue].flat();
    const dictionaryOutput = names.includes(asKey) ? undefined : asKey;
    if (patterns.length !== names.length)
        throw new Error('Lengths of "columnRegex" and "asValue" must match.');
    for (const pattern of patterns) {
        // Prefix an empty alternative to ask JavaScript for the capture count.
        // Based on the Core implementation (stackoverflow.com/a/79047655).
        if (new RegExp("|" + pattern.source).exec("").length !== 2)
            throw new Error(`Regex ${pattern} must have one capturing group.`);
    }
    const skip = skipRegex && new RegExp(skipRegex);
    /** @param {string[]} fields */
    function schema(fields) {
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
        return {
            samples,
            /** @type {import("../dictionaryColumn.js").Dictionary | undefined} */
            dictionary: undefined,
            retained: fields.filter(
                (field) =>
                    !patterns.some((pattern) => pattern.test(field)) &&
                    !skip?.test(field)
            ),
        };
    }
    return {
        name: "regexFold",
        dictionaryOutput,
        run(table) {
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
                        )
                    );
                    schemas.set(file, layout);
                }
                const length = count * layout.samples.size;
                const fields = [...layout.retained, asKey, ...names];
                const sampleIndex = layout.retained.length;
                // The captured labels are already ordered by the file layout.
                // Emit their indices directly when each label will be reused.
                const codes =
                    dictionaryOutput !== undefined &&
                    length >= 128 &&
                    count >= 8 &&
                    dictionaryHint?.(asKey) !== 0
                        ? allocateDictionaryCodes(length, layout.samples.size)
                        : undefined;
                const columns = fields.map((_, i) =>
                    i === sampleIndex && codes ? undefined : new Array(length)
                );
                if (codes)
                    layout.dictionary ??= Object.freeze(
                        Array.from(layout.samples.keys())
                    );
                const sampleValues = codes ?? columns[sampleIndex];
                /** @param {import("../block.js").Column | undefined} column @returns {(row: number) => unknown} */
                const bind = (column) => {
                    if (!column) return () => undefined;
                    if (isDictionaryColumn(column))
                        return bindDictionaryField(column);
                    if (
                        isList(column) ||
                        isStruct(column) ||
                        isLazyStringColumn(column)
                    )
                        return (row) => readCell(column, row);
                    return (row) => column[row];
                };
                /** @type {{values: unknown[], read: (row: number) => unknown}[]} */
                const retained = [];
                /** @type {typeof retained} */
                const nested = [];
                for (const [i, field] of layout.retained.entries()) {
                    const column = getColumn(block, field);
                    const target =
                        isList(column) || isStruct(column) ? nested : retained;
                    target.push({ values: columns[i], read: bind(column) });
                }
                const samples = Array.from(
                    layout.samples,
                    ([sample, sources], code) => ({
                        key: codes ? code : sample,
                        reads: names.map((_, i) =>
                            bind(getColumn(block, sources[i]))
                        ),
                    })
                );

                let out = 0;
                for (let i = 0; i < count; i++) {
                    const row = physicalIndex(block, i);
                    const end = out + samples.length;
                    for (const { values, read } of retained) {
                        const value = read(row);
                        for (let index = out; index < end; index++) {
                            values[index] = value;
                        }
                    }
                    for (const { values, read } of nested) {
                        for (let index = out; index < end; index++) {
                            values[index] = read(row);
                        }
                    }
                    for (const { key, reads } of samples) {
                        sampleValues[out] = key;
                        for (let j = 0; j < reads.length; j++)
                            columns[sampleIndex + 1 + j][out] = reads[j](row);
                        out++;
                    }
                }
                for (const column of columns)
                    if (column) markDenseColumn(column);
                return {
                    length,
                    columns: Object.fromEntries(
                        fields.map((field, i) => [
                            field,
                            i === sampleIndex && codes
                                ? dictionaryColumn(codes, layout.dictionary)
                                : columns[i],
                        ])
                    ),
                    file: block.file,
                };
            });
        },
    };
}
