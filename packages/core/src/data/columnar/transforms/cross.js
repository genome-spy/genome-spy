import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { blockRows } from "../blockRows.js";
import { allocateTypedColumn, hasCell, readCell } from "../nestedColumns.js";
import { repeatFields, repeatValues } from "./repeatFields.js";

/** @typedef {import("../table.js").Table} Table */
/** @typedef {import("../table.js").Block} Block */
/** @typedef {import("../table.js").Columns} Columns */
/** @typedef {unknown[] | import("../table.js").TypedColumn} ForeignColumn */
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
        const blocks = table.flatMap((facet) => facet.blocks).filter(rowCount);
        const rows = Array.from(blockRows(blocks));
        if (!rows.length) return { size: 0, fields: {} };
        const first = rows[0];
        const names = Object.keys(first.block.columns).filter((name) =>
            hasCell(first.block.columns[name], first.index)
        );
        const expected = new Set(names);
        const fields = Object.fromEntries(
            names.map((name) => {
                const source = first.block.columns[name];
                const typed =
                    ArrayBuffer.isView(source) &&
                    blocks.every(
                        (block) =>
                            block.columns[name]?.constructor ===
                            source.constructor
                    );
                return [
                    name,
                    typed
                        ? allocateTypedColumn(source, rows.length)
                        : new Array(rows.length),
                ];
            })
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
                Array.isArray(values) &&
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
                        columns: repeatFields(block, inner.size),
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
                                    values.constructor === prior.constructor &&
                                    (values === prior ||
                                        values.every((value, i) =>
                                            Object.is(value, prior[i])
                                        ))
                                ) {
                                    return [name, previous.output[name]];
                                }
                            }
                            return [name, repeatValues(values, length)];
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
