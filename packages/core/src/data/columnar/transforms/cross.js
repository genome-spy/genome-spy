import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { blockRows } from "../blockRows.js";
import { isDictionaryColumn } from "../dictionaryColumn.js";
import { markDenseColumn, markPrimitiveRuns } from "../fields.js";
import { gatherColumn, hasCell, readCell } from "../nestedColumns.js";

/** @typedef {import("../table.js").Table} Table */
/** @typedef {import("../table.js").Block} Block */
/** @typedef {import("../table.js").Columns} Columns */
/** @typedef {unknown[] | Float64Array} ForeignColumn */
/** @typedef {Record<string, ForeignColumn>} ForeignColumns */
/** @typedef {{copies: number, columns: Columns, foreign?: {input: ForeignColumns, output: Columns}}} Expansion */

/** @param {string} [side] @returns {import("../operator.js").Operator} */
export function createCross(side = "cross") {
    /** @type {WeakMap<Table, {size: number, fields: ForeignColumns}>} */
    const cache = new WeakMap();
    /** @type {WeakMap<Block, Expansion>} */
    const primaryCache = new WeakMap();
    /** @param {Table} table */
    function prepare(table) {
        const rows = Array.from(
            blockRows(table.flatMap(({ blocks }) => blocks))
        );
        if (!rows.length) return { size: 0, fields: {} };
        const first = rows[0];
        const names = Object.keys(first.block.columns).filter((name) =>
            hasCell(first.block.columns[name], first.index)
        );
        const expected = new Set(names);
        const fields = Object.fromEntries(
            names.map((name) => [name, new Array(rows.length)])
        );
        for (const [i, { block, index }] of rows.entries()) {
            const names = Object.keys(block.columns).filter((name) =>
                hasCell(block.columns[name], index)
            );
            if (
                names.length !== expected.size ||
                names.some((field) => !expected.has(field))
            )
                throw new Error(
                    "Cross foreign data must have homogeneous fields."
                );
            for (const name of names)
                fields[name][i] = readCell(block.columns[name], index);
        }
        const prepared = Object.fromEntries(
            Object.entries(fields).map(([name, values]) => [
                name,
                values.every((value) => typeof value === "number")
                    ? Float64Array.from(values)
                    : values,
            ])
        );
        return { size: rows.length, fields: prepared };
    }
    return {
        name: "cross",
        run(table, _parameters, sides) {
            const foreign = sides[side];
            if (!foreign)
                throw new Error(`Cross needs the "${side}" side relation.`);
            let inner = cache.get(foreign);
            if (!inner) {
                inner = prepare(foreign);
                cache.set(foreign, inner);
            }
            return mapBlocks(table, (block) => {
                const count = rowCount(block);
                const length = count * inner.size;
                if (!length) return { length, columns: {}, file: block.file };
                for (const name of Object.keys(inner.fields)) {
                    if (Object.hasOwn(block.columns, name)) {
                        for (let i = 0; i < count; i++) {
                            if (
                                hasCell(
                                    block.columns[name],
                                    physicalIndex(block, i)
                                )
                            )
                                throw new Error(
                                    `Cross fields must be unique. Duplicate field: "${name}".`
                                );
                        }
                    }
                }
                // A side replacement can preserve the physical layout of the
                // primary columns even though the product has a new revision.
                let primary = primaryCache.get(block);
                if (primary?.copies !== inner.size) {
                    primary = {
                        copies: inner.size,
                        columns: repeatPrimaryColumns(block, count, inner.size),
                    };
                    primaryCache.set(block, primary);
                }
                if (primary.foreign?.input !== inner.fields) {
                    const previous = primary.foreign;
                    const output = Object.fromEntries(
                        Object.entries(inner.fields).map(([name, values]) => {
                            // Compare the compact side rather than scanning the
                            // expanded output. Exact equality preserves signed zero.
                            if (
                                previous &&
                                Object.hasOwn(previous.input, name)
                            ) {
                                const prior = previous.input[name];
                                if (
                                    values === prior ||
                                    values.every((value, i) =>
                                        Object.is(value, prior[i])
                                    )
                                ) {
                                    return [name, previous.output[name]];
                                }
                            }
                            const column = repeatForeignColumn(values, length);
                            markDenseColumn(column);
                            return [name, column];
                        })
                    );
                    primary.foreign = { input: inner.fields, output };
                }
                return {
                    length,
                    columns: { ...primary.columns, ...primary.foreign.output },
                    file: block.file,
                };
            });
        },
    };
}

/** @param {ForeignColumn} values @param {number} length */
function repeatForeignColumn(values, length) {
    if (values instanceof Float64Array) {
        const column = new Float64Array(length);
        for (let start = 0; start < length; start += values.length) {
            column.set(values, start);
        }
        return column;
    }

    const column = new Array(length);
    for (let start = 0; start < length; start += values.length) {
        for (let i = 0; i < values.length; i++) column[start + i] = values[i];
    }
    return column;
}

/**
 * @param {import("../table.js").Block} block
 * @param {number} count
 * @param {number} copies
 */
function repeatPrimaryColumns(block, count, copies) {
    const length = count * copies;
    /** @type {Uint32Array | undefined} */
    let parents;
    return Object.fromEntries(
        Object.entries(block.columns).map(([name, source]) => {
            if (!Array.isArray(source) && !ArrayBuffer.isView(source)) {
                if (!parents) {
                    parents = new Uint32Array(length);
                    for (let i = 0; i < count; i++)
                        parents.fill(
                            physicalIndex(block, i),
                            i * copies,
                            (i + 1) * copies
                        );
                }
                const column = gatherColumn(source, parents);
                if (isDictionaryColumn(column) && copies > 1)
                    markPrimitiveRuns(column, copies);
                return [name, column];
            }
            const column = new Array(length);
            let dense = true;
            let primitive = true;
            for (let i = 0; i < count; i++) {
                const row = physicalIndex(block, i);
                if (Object.hasOwn(source, row)) {
                    const value = source[row];
                    if (
                        value !== null &&
                        (typeof value === "object" ||
                            typeof value === "function")
                    )
                        primitive = false;
                    column.fill(value, i * copies, (i + 1) * copies);
                } else {
                    dense = false;
                }
            }
            if (dense) {
                markDenseColumn(column);
                if (primitive && copies > 1) markPrimitiveRuns(column, copies);
            }
            return [name, column];
        })
    );
}
