import {
    blockRows,
    bindBlockRowField,
    iterateFilePartitions,
} from "../blockRows.js";
import { fieldPath } from "../fields.js";
import {
    dendrogramFields,
    layoutDendrogram,
} from "../kernels/dendrogramLayout.js";
import { hasCell, readCell } from "../nestedColumns.js";
import { bindScalar } from "../expressions/scalar.js";
import { rowCount } from "../block.js";
import { UNIQUE_ID_KEY } from "../kernels/identifierAllocator.js";
import { contiguousGroups } from "../kernels/partitionRows.js";

/** @param {import("../../../spec/transform.js").DendrogramParams} spec @param {import("../expressions/scalar.js").ExpressionCompiler} [compile] @returns {import("../operator.js").Operator} */
export function createDendrogram(spec, compile) {
    const names = dendrogramFields(spec);
    const categorical = spec.leaf !== undefined;
    const keyAccessor = bindBlockRowField(fieldPath(spec.key));
    const parentAccessor = bindBlockRowField(fieldPath(spec.parentKey));
    const heightAccessor = bindBlockRowField(fieldPath(spec.height));
    const leafAccessor = bindBlockRowField(
        fieldPath(spec.leaf ?? spec.leafIndex)
    );
    const siblingOrderAccessor =
        spec.siblingOrder && bindBlockRowField(fieldPath(spec.siblingOrder));
    const leafOrder = bindScalar(spec.leafOrder, compile);
    const access = {
        categorical,
        keyAccessor,
        parentAccessor,
        heightAccessor,
        leafAccessor,
        siblingOrderAccessor,
    };
    /** @type {WeakMap<import("../table.js").Table, readonly unknown[]>} */
    const domains = new WeakMap();
    return {
        name: "dendrogram",
        parameters: leafOrder.parameters,
        output:
            spec.domainParam === undefined
                ? undefined
                : {
                      initial: Object.freeze([]),
                      read: (table) => domains.get(table),
                      equals: (old, next) =>
                          old.length === next.length &&
                          old.every(
                              (
                                  /** @type {unknown} */ item,
                                  /** @type {number} */ i
                              ) => item === next[i]
                          ),
                  },
        run(table, parameters) {
            const order = leafOrder.read(parameters);
            const publishing = spec.domainParam !== undefined;
            /** @type {unknown[]} */
            let domain = [];
            const output = table.map((facet) => {
                if (publishing && facet.key !== null)
                    throw new Error(
                        "Publishing dendrograms do not support facets."
                    );

                const trees = iterateFilePartitions(facet).toArray();
                if (
                    publishing &&
                    trees.filter(({ blocks }) => blocks.some(rowCount)).length >
                        1
                )
                    throw new Error(
                        "Publishing dendrograms require one tree per completed flow."
                    );

                const blocks = trees.flatMap(({ file, blocks }) => {
                    const { nodes, categories } = layoutDendrogram(
                        Array.from(blockRows(blocks)),
                        access,
                        () => order
                    );
                    if (nodes.length) domain = categories;
                    const anchor = (/** @type {number} */ position) =>
                        categorical
                            ? categories[Math.floor(position)]
                            : Math.floor(position);
                    const runs = contiguousGroups(
                        nodes.values().filter((node) => node.parent),
                        [(node) => node.row.block.file]
                    );
                    const edges = Array.from(runs, (run) =>
                        writeEdges(run, names, anchor)
                    );
                    // An edge-free tree can separate two runs of the same file.
                    if (!edges.length && trees.length > 1)
                        edges.push({ file, length: 0, columns: {} });
                    return edges;
                });
                return { ...facet, blocks };
            });
            if (publishing) domains.set(output, Object.freeze(domain));
            return output;
        },
    };
}

/**
 * @param {import("../kernels/dendrogramLayout.js").LayoutNode<import("../blockRows.js").BlockRow>[]} edges
 * @param {readonly string[]} names
 * @param {(position: number) => unknown} anchor
 * @returns {import("../table.js").Block}
 */
function writeEdges(edges, names, anchor) {
    const length = edges.length;
    /** @type {Record<string, unknown[]>} */
    const columns = Object.create(null);
    for (const [i, node] of edges.entries()) {
        const parent = node.parent;
        const { block, index } = node.row;
        for (const [name, column] of Object.entries(block.columns)) {
            if (name !== UNIQUE_ID_KEY && hasCell(column, index))
                (columns[name] ??= new Array(length))[i] = readCell(
                    column,
                    index
                );
        }

        const values = [
            parent.key,
            node.key,
            parent.height,
            node.height,
            anchor(parent.position),
            anchor(node.position),
            parent.position % 1,
            node.position % 1,
        ];
        for (const [j, name] of names.entries())
            (columns[name] ??= new Array(length))[i] = values[j];
    }

    return { length, columns, file: edges[0].row.block.file };
}
