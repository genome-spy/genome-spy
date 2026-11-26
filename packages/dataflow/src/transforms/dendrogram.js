import { blockRows, bindBlockRowField } from "../blockRows.js";
import { fieldPath } from "../fields.js";
import {
    dendrogramFields,
    layoutDendrogram,
} from "../kernels/dendrogramLayout.js";
import { hasCell, readCell } from "../nestedColumns.js";
import { bindScalar } from "../expressions/scalar.js";
import { retainValue } from "../graph.js";
import { UNIQUE_ID_KEY } from "../kernels/identifierAllocator.js";

/** @param {import("../../../core/src/spec/transform.js").DendrogramParams} spec @param {import("../expressions/scalar.js").ExpressionCompiler} [compile] @returns {import("../graph.js").Operator} */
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
    /** @type {WeakMap<import("../block.js").Table, readonly unknown[]>} */
    const domains = new WeakMap();
    return {
        name: "dendrogram",
        parameters: leafOrder.parameters,
        output:
            spec.domainParam === undefined
                ? undefined
                : {
                      initial: Object.freeze([]),
                      read: (table) => domains.get(table) ?? retainValue,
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
            /** @type {unknown[] | undefined} */
            let domain;
            const output = table.map((facet) => {
                const rows = Array.from(blockRows(facet.blocks));
                const { nodes, categories } = layoutDendrogram(
                    rows,
                    {
                        categorical,
                        keyAccessor,
                        parentAccessor,
                        heightAccessor,
                        leafAccessor,
                        siblingOrderAccessor,
                    },
                    () => order
                );
                if (nodes.length) domain = categories;
                const anchor = (/** @type {number} */ position) =>
                    categorical
                        ? categories[Math.floor(position)]
                        : Math.floor(position);
                const edges = nodes.filter((node) => node.parent);
                /** @type {Record<string, unknown[]>} */
                const columns = Object.create(null);
                for (let i = 0; i < edges.length; i++) {
                    const node = edges[i];
                    const parent = node.parent;
                    const { block, index } = node.row;
                    for (const [name, column] of Object.entries(
                        block.columns
                    )) {
                        if (name !== UNIQUE_ID_KEY && hasCell(column, index))
                            (columns[name] ??= new Array(edges.length))[i] =
                                readCell(column, index);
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
                        (columns[name] ??= new Array(edges.length))[i] =
                            values[j];
                }
                return {
                    ...facet,
                    blocks: [{ length: edges.length, columns }],
                };
            });
            if (spec.domainParam !== undefined && domain)
                domains.set(output, Object.freeze(domain));
            return output;
        },
    };
}
