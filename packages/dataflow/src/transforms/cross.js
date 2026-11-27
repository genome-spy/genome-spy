import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { blockRows } from "../blockRows.js";
import { markDenseColumn, markPrimitiveRuns } from "../fields.js";
import { gatherColumn, hasCell, readCell } from "../nestedColumns.js";

/** @typedef {import("../block.js").Table} Table */

/** @param {string} [side] @returns {import("../graph.js").Operator} */
export function createCross(side = "cross") {
    /** @type {WeakMap<Table, {size: number, fields: Record<string, unknown[]>}>} */
    const cache = new WeakMap();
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
        return { size: rows.length, fields };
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
                const columns = repeatPrimaryColumns(block, count, inner.size);
                for (const [name, values] of Object.entries(inner.fields)) {
                    const column = new Array(length);
                    for (let start = 0; start < length; start += inner.size) {
                        for (let i = 0; i < inner.size; i++)
                            column[start + i] = values[i];
                    }
                    markDenseColumn(column);
                    columns[name] = column;
                }
                return { length, columns, file: block.file };
            });
        },
    };
}

/**
 * @param {import("../block.js").Block} block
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
                return [name, gatherColumn(source, parents)];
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
