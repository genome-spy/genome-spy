import derivedFields, { derivedProjection } from "../derivedFields.js";
import { mapBlocks, physicalIndex, rowCount } from "../block.js";
import { completeProjection, getColumn, markDenseColumn } from "../fields.js";
import {
    gatherColumn,
    gatherFields,
    hasCell,
    projectFields,
} from "../nestedColumns.js";

/** @typedef {import("../table.js").Block} Block */

/**
 * Include the largest emitted coordinate. CIGAR intervals emit the exclusive
 * end whereas a sequence of N bases ends at offset N - 1.
 * @param {number} start
 * @param {number} lastOffset
 */
export function fitsUint32Span(start, lastOffset) {
    return Object.is(start, start >>> 0) && start + lastOffset <= 0xffffffff;
}

/**
 * Expand selected rows into new positions. Only the output columns and parent
 * indices are created in the loop. Inherited fields gather once afterwards.
 * @param {string} name
 * @param {readonly string[]} names
 * @param {import("../fields.js").FieldPath[]} paths
 * @param {(block: Block) => (row: number, emit: (...values: unknown[]) => void) => void} bind
 * @returns {import("../operator.js").Operator}
 */
export function expandBlock(name, names, paths, bind) {
    return {
        name,
        ...expansionFields(new Set(names), paths),
        run(table, _values, _sides, projection) {
            return mapBlocks(table, (block) => {
                const expand = bind(block);
                /** @type {number[]} */
                const order = [];
                const values = names.map(() => /** @type {unknown[]} */ ([]));
                let row = -1;
                const emit = (/** @type {unknown[]} */ ...columns) => {
                    for (let i = 0; i < columns.length; i++)
                        values[i][order.length] = columns[i];
                    order.push(row);
                };
                for (let i = 0, count = rowCount(block); i < count; i++) {
                    row = physicalIndex(block, i);
                    expand(row, emit);
                }
                const fields = completeProjection(block, projection);
                const result = gatherFields(block.columns, order, fields);
                for (let i = 0; i < names.length; i++) {
                    const field = names[i];
                    const value = values[i];
                    if (!value.length && Object.hasOwn(result, field)) continue;

                    markDenseColumn(value);
                    // A projected alias such as __proto__ may have no own slot.
                    Object.defineProperty(result, field, {
                        value,
                        enumerable: true,
                        configurable: true,
                        writable: true,
                    });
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
 * Declare guaranteed outputs and the input paths read to generate them.
 * Fixed mappings also apply to source requests and reserved exports.
 * @param {ReadonlySet<string>} generatedFields
 * @param {import("../fields.js").FieldPath[]} paths
 * @param {{copyFields?: string[], fixed?: boolean, preserveFields?: ReadonlySet<string>}} [options]
 */
export function expansionFields(
    generatedFields,
    paths,
    { copyFields, fixed = true, preserveFields } = {}
) {
    if (copyFields) return { addedFields: generatedFields };
    const { fieldOrigin, ...mapping } = derivedFields(
        generatedFields,
        paths.map((path) => path[0]),
        { fixed: true }
    );
    const rule = { ...mapping, generatedFields, preserveFields };
    return { fieldOrigin, ...(fixed ? rule : { collectorProjection: rule }) };
}

/**
 * Map the input paths without assuming that every other field is inherited.
 * @param {ReadonlySet<string>} generatedFields
 * @param {import("../fields.js").FieldPath[]} paths
 * @param {string[]} [copyFields]
 * @returns {import("../operator.js").Projection}
 */
export function expansionProjection(generatedFields, paths, copyFields) {
    if (copyFields) return { addedFields: generatedFields };
    return {
        generatedFields,
        ...derivedProjection(
            generatedFields,
            paths.map((path) => path[0])
        ),
    };
}

/**
 * The first emitted parent determines the inherited fields for a fixed-shape
 * file. Reuse that choice across blocks within the same facet and run.
 * @param {readonly string[]} [copyFields]
 * @param {import("../operator.js").ColumnProjection} [projection]
 */
export function createFieldGatherer(copyFields, projection) {
    /** @type {WeakMap<import("../table.js").Facet, Map<unknown, string[]>>} */
    const shapes = new WeakMap();
    /**
     * @param {Block} block
     * @param {import("../table.js").Facet} facet
     * @param {ArrayLike<number>} order
     * @param {string} [optional] The block supplies this field for every emitted row.
     * @returns {Record<string, import("../table.js").Column>}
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
        return gatherPresentFields(block, fields, order);
    };
}

/**
 * A file's first row establishes the output fields. Fill later gaps with undefined.
 * @param {Block} block
 * @param {string[]} fields
 * @param {ArrayLike<number>} order
 */
export function gatherPresentFields(block, fields, order) {
    return Object.fromEntries(
        fields.map((name) => {
            const column = getColumn(block, name);
            if (column) return [name, gatherColumn(column, order, true)];
            const empty = new Array(order.length).fill(undefined);
            markDenseColumn(empty);
            return [name, empty];
        })
    );
}
