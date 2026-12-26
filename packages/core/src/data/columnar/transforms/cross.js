import { mapBlocks, physicalIndex, rowCount } from "../block.js";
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
        const size = blocks.reduce((sum, b) => sum + rowCount(b), 0);
        if (!size) return { size, fields: {} };
        const [first] = blocks;
        const names = Object.keys(first.columns).filter((name) =>
            hasCell(first.columns[name], physicalIndex(first, 0))
        );
        /** @type {ForeignColumns} */
        const fields = Object.create(null);
        for (const name of names) {
            const source = first.columns[name];
            fields[name] =
                ArrayBuffer.isView(source) &&
                blocks.every(
                    (b) => b.columns[name]?.constructor === source.constructor
                )
                    ? allocateTypedColumn(source, size)
                    : new Array(size);
        }

        let out = 0;
        for (const block of blocks) {
            const keys = Object.keys(block.columns);
            for (let i = 0, n = rowCount(block); i < n; i++, out++) {
                const row = physicalIndex(block, i);
                const present = keys.filter((name) =>
                    hasCell(block.columns[name], row)
                );
                if (
                    present.length !== names.length ||
                    present.some((name) => !fields[name])
                )
                    throw new Error(
                        "Cross foreign data must have homogeneous fields."
                    );
                for (const name of names)
                    fields[name][out] = readCell(block.columns[name], row);
            }
        }

        for (const name of names) {
            const values = fields[name];
            if (
                Array.isArray(values) &&
                values.every((value) => typeof value === "number")
            )
                fields[name] = Float64Array.from(values);
        }
        return { size, fields };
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
                                    values.every((value, i) =>
                                        Object.is(value, prior[i])
                                    )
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
