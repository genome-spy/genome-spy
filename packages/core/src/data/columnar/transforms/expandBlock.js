import derivedFields from "../derivedFields.js";
import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { completeProjection, markDenseColumn } from "../fields.js";
import {
    gatherColumn,
    gatherFields,
    hasCell,
    projectFields,
} from "../nestedColumns.js";

/** @typedef {import("../block.js").Block} Block */

/**
 * Expand selected rows into new positions. Only the output columns and parent
 * indices are created in the loop. Inherited fields gather once afterwards.
 * @param {string} name
 * @param {readonly (string | undefined)[]} names
 * @param {(block: Block) => (row: number, emit: (...values: unknown[]) => void) => void} bind
 * @param {number} [rowsPerInput] Fixed expansion factor. Variable outputs grow from zero.
 * @returns {import("../graph.js").Operator}
 */
export function expandBlock(name, names, bind, rowsPerInput = 0) {
    return {
        name,
        run(table, _values, _sides, projection) {
            return mapBlocks(table, (block) => {
                const expand = bind(block);
                const count = rowCount(block);
                const length = count * rowsPerInput;
                /** @type {number[]} */
                const order = new Array(length);
                /** @type {unknown[][]} */
                const values = names.map(() => new Array(length));

                let out = 0;
                let row = -1;
                const emit = (/** @type {unknown[]} */ ...columns) => {
                    for (let i = 0; i < columns.length; i++)
                        values[i][out] = columns[i];
                    order[out++] = row;
                };
                for (let i = 0; i < count; i++) {
                    row = physicalIndex(block, i);
                    expand(row, emit);
                }

                const fields = completeProjection(block, projection);
                const result = {
                    ...gatherFields(block.columns, order, fields),
                };
                for (let i = 0; i < names.length; i++) {
                    const field = names[i];
                    if (field === undefined) continue;
                    const column = values[i];
                    if (!column.length && Object.hasOwn(result, field))
                        continue;

                    markDenseColumn(column);
                    result[field] = column;
                }
                return {
                    length: order.length,
                    columns: result,
                    file: block.file,
                };
            });
        },
    };
}

/**
 * Explicit copy lists define their own shape. Otherwise, every input path
 * is read, including lists replaced under the same name.
 * @param {ReadonlySet<string>} generatedFields
 * @param {import("../fields.js").FieldPath[]} paths
 * @param {string[]} [copyFields]
 * @returns {import("../graph.js").Projection}
 */
export function expansionFields(generatedFields, paths, copyFields) {
    if (copyFields) return {};
    return {
        generatedFields,
        ...derivedFields(
            generatedFields,
            paths.map((path) => path[0])
        ),
    };
}

/**
 * The first emitted parent determines the inherited fields for a fixed-shape
 * file. Reuse that choice across blocks within the same facet and run.
 * @param {readonly string[]} [copyFields]
 * @param {import("../graph.js").ColumnProjection} [projection]
 */
export function createFieldGatherer(copyFields, projection) {
    /** @type {WeakMap<import("../block.js").Facet, Map<unknown, string[]>>} */
    const shapes = new WeakMap();
    /**
     * @param {Block} block
     * @param {import("../block.js").Facet} facet
     * @param {ArrayLike<number>} order
     * @param {string} [optional] The block supplies this field for every emitted row.
     * @returns {Record<string, import("../block.js").Column>}
     */
    return (block, facet, order, optional) => {
        /** @type {string[]} */
        let fields;
        if (!order.length) {
            // An empty block must not determine the shape of the next one.
            fields = (copyFields ?? Object.keys(block.columns)).filter((name) =>
                Object.hasOwn(block.columns, name)
            );
        } else {
            let files = shapes.get(facet);
            if (!files) shapes.set(facet, (files = new Map()));
            fields = files.get(block.file);
            if (!fields) {
                fields = (copyFields ?? Object.keys(block.columns)).filter(
                    (name) =>
                        Object.hasOwn(block.columns, name) &&
                        hasCell(block.columns[name], order[0])
                );
                files.set(block.file, fields);
            }
            fields = projectFields(fields, projection, optional);
        }
        return Object.fromEntries(
            fields.map((name) => {
                const column = block.columns[name];
                const copied = column
                    ? gatherColumn(column, order, true)
                    : new Array(order.length).fill(undefined);
                if (Array.isArray(copied)) markDenseColumn(copied);
                return [name, copied];
            })
        );
    };
}
