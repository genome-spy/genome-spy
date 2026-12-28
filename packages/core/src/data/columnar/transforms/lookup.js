import { isValidCode } from "../dictionaryColumn.js";
import { derivedProjection } from "../derivedFields.js";
import { hasCell } from "../nestedColumns.js";
import { preserveOrdering } from "../ordering.js";
import {
    compactSparseBlock,
    mapBlocks,
    physicalIndex,
    rowCount,
} from "../block.js";
import {
    bindBlockRowField,
    bindSharedFields,
    blockRows,
} from "../blockRows.js";
import {
    bindField,
    fieldPath,
    getColumn,
    getRepeatedDictionaryColumn,
    markDenseColumn,
} from "../fields.js";

/** @typedef {import("../table.js").Block} Block */
/** @typedef {import("../table.js").Table} Table */
/** @typedef {import("../blockRows.js").BlockRow} BlockRow */
/** @typedef {{children?: Map<unknown, KeyNode>, match?: BlockRow}} KeyNode */

/** @param {KeyNode} root @param {readonly unknown[]} key @param {BlockRow} [match] */
function findKey(root, key, match) {
    let node = root;
    for (const value of key) {
        let next = node.children?.get(value);
        if (!next) {
            if (!match) return;
            next = {};
            (node.children ??= new Map()).set(value, next);
        }
        node = next;
    }
    if (match) {
        if (node.match)
            throw new Error(`Duplicate lookup key ${JSON.stringify(key)}.`);
        node.match = match;
    }
    return node.match;
}

/**
 * Build one key index per accepted side table or self-lookup facet.
 * @param {{key: string | string[], fields?: string | string[], values?: string[], as?: string[], default?: unknown}} spec
 * @param {{side?: string, self?: boolean}} [binding]
 * @param {import("../fields.js").LocateField} [locate]
 * @returns {import("../operator.js").Operator}
 */
export function createLookup(
    { key, fields, values, as, default: fallback = null },
    { side = "lookup", self = false } = {},
    locate = fieldPath
) {
    const keys = [key].flat();
    const primaryFields = [fields ?? key].flat();
    if (!keys.length || keys.length !== primaryFields.length) {
        throw new Error(
            'The "fields" and "key" properties must have the same nonzero number of fields.'
        );
    }
    if (values?.length === 0 || (as && as.length !== values?.length)) {
        throw new Error(
            'Lookup "as" must name each explicit, nonempty "values" field.'
        );
    }
    const readKeys = keys.map((name, i) =>
        bindBlockRowField(locate(name, "key", i))
    );
    const primaryPaths = primaryFields.map((name, i) =>
        locate(name, fields ? "fields" : "key", i)
    );
    const singleKey = keys.length === 1;
    const defaultValue = fallback ?? null;
    const copyDefault =
        defaultValue && typeof defaultValue === "object"
            ? () => structuredClone(defaultValue)
            : () => defaultValue;

    /** @param {readonly Block[]} blocks */
    function prepare(blocks) {
        // Each single-key index stores one kind of match for its lifetime.
        const positionalBlock =
            singleKey && blocks.length === 1 ? blocks[0] : undefined;
        /** @type {Map<unknown, BlockRow | number> | undefined} */
        const singleIndex = singleKey ? new Map() : undefined;
        /** @type {KeyNode | undefined} */
        const tupleIndex = singleKey ? undefined : {};
        /** @type {BlockRow | undefined} */
        let first;
        for (const row of blockRows(blocks)) {
            first ??= row;
            if (singleIndex) {
                const key = readKeys[0](row);
                if (singleIndex.has(key)) {
                    throw new Error(
                        `Duplicate lookup key ${JSON.stringify([key])}.`
                    );
                }
                singleIndex.set(key, positionalBlock ? row.index : row);
            } else {
                findKey(
                    tupleIndex,
                    readKeys.map((read) => read(row)),
                    row
                );
            }
        }
        let projected = values;
        if (!projected && first) {
            const fields = Object.keys(first.block.columns).filter((name) =>
                hasCell(first.block.columns[name], first.index)
            );
            if (keys.some((name) => !fields.includes(name))) {
                throw new Error(
                    'Omitting "values" requires top-level lookup key fields.'
                );
            }
            projected = fields.filter((name) => !keys.includes(name));
        }
        return {
            singleIndex,
            tupleIndex,
            positionalBlock,
            names: as ?? projected ?? [],
            bindValues: bindSharedFields(
                (projected ?? []).map((name, i) =>
                    values ? locate(name, "values", i) : [name]
                )
            ),
        };
    }

    /**
     * @param {Block} block
     * @param {Map<unknown, BlockRow | number>} index
     * @returns {((row: number) => BlockRow | number | undefined) | undefined}
     */
    function bindDictionaryMatch(block, index) {
        const path = primaryPaths[0];
        const column =
            path.length === 1 && getRepeatedDictionaryColumn(block, path[0]);
        // Even small dictionaries need enough reuse to offset the extra table.
        if (!column || column.dictionary.length * 2 > rowCount(block)) return;

        // Codes are local to the primary dictionary. Resolve labels once
        // per block, leaving value reads lazy for unselected keys.
        const { codes, dictionary, validity } = column;
        const matches = dictionary.map((label) => index.get(label));
        if (!validity) return (row) => matches[codes[row]];
        const nullMatch = index.get(null);
        return (row) =>
            isValidCode(validity, row) ? matches[codes[row]] : nullMatch;
    }

    /** @param {Block} block @param {ReturnType<typeof prepare>} lookup */
    function extend(
        block,
        { singleIndex, tupleIndex, positionalBlock, names, bindValues }
    ) {
        const count = rowCount(block);
        if (!count || !names.length) return block;
        block = compactSparseBlock(block, names.length);

        if (!(self && !values)) {
            for (const name of names) {
                const column = getColumn(block, name);
                for (let i = 0; column && i < count; i++) {
                    if (hasCell(column, physicalIndex(block, i))) {
                        throw new Error(
                            `Lookup output field "${name}" already exists in primary data.`
                        );
                    }
                }
            }
        }
        const columns = names.map(() => new Array(block.length));
        const byCode = singleIndex && bindDictionaryMatch(block, singleIndex);
        if (positionalBlock) {
            const readKey = !byCode && bindField(block, primaryPaths[0]);
            /** @type {ReturnType<typeof bindValues>} */
            let readValues;
            for (let i = 0; i < count; i++) {
                const row = physicalIndex(block, i);
                const from = /** @type {number | undefined} */ (
                    byCode ? byCode(row) : singleIndex.get(readKey(row))
                );
                if (from !== undefined)
                    readValues ??= bindValues(positionalBlock);
                for (let j = 0; j < columns.length; j++) {
                    columns[j][row] =
                        from === undefined
                            ? copyDefault()
                            : readValues[j](from);
                }
            }
        } else {
            const keys =
                !byCode && primaryPaths.map((path) => bindField(block, path));
            /** @type {(row: number) => BlockRow | number | undefined} */
            const matchRow =
                byCode ??
                (singleIndex
                    ? (row) => singleIndex.get(keys[0](row))
                    : (row) =>
                          findKey(
                              tupleIndex,
                              keys.map((read) => read(row))
                          ));
            /** @type {Block | undefined} */
            let foreignBlock;
            /** @type {((row: number) => unknown)[]} */
            let readValues;
            for (let i = 0; i < count; i++) {
                const row = physicalIndex(block, i);
                const match = /** @type {BlockRow | undefined} */ (
                    matchRow(row)
                );
                if (match && foreignBlock !== match.block) {
                    foreignBlock = match.block;
                    readValues = bindValues(foreignBlock);
                }
                for (let j = 0; j < columns.length; j++) {
                    columns[j][row] = match
                        ? readValues[j](match.index)
                        : copyDefault();
                }
            }
        }
        for (const column of columns) markDenseColumn(column, block.selection);
        return {
            ...block,
            columns: {
                ...block.columns,
                ...Object.fromEntries(
                    names.map((name, i) => [name, columns[i]])
                ),
            },
        };
    }

    function collectorProjection() {
        if (self || !values) return;
        const roots = primaryPaths.map((path) => path[0]);
        const rule = derivedProjection(as ?? values, roots);
        // Keep potential collisions for the row-level check in extend().
        return { ...rule, preserveFields: rule.addedFields };
    }

    /** @type {WeakMap<Table, ReturnType<typeof prepare>>} */
    const indices = new WeakMap();
    return {
        name: "lookup",
        collectorProjection: collectorProjection(),
        run(table, _parameters, sides) {
            if (self) {
                return table.map((facet) => {
                    const lookup = prepare(facet.blocks);
                    const blocks = facet.blocks.map((block) =>
                        extend(block, lookup)
                    );
                    return { ...facet, blocks };
                });
            }
            const foreign = sides[side];
            if (!foreign)
                throw new Error(`Lookup needs the "${side}" side relation.`);
            let lookup = indices.get(foreign);
            if (!lookup) {
                lookup = prepare(foreign.flatMap(({ blocks }) => blocks));
                indices.set(foreign, lookup);
            }
            const output = mapBlocks(table, (block) => extend(block, lookup));
            return preserveOrdering(table, output, {
                writtenFields: lookup.names,
            });
        },
    };
}
