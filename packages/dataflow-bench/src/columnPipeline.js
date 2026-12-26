import { Graph, packRows } from "../../core/src/data/columnar/index.js";
import { ready } from "./firstSlice.js";

/** @param {readonly import("./rowReference.js").InputFacet[]} facets */
export function prepareColumns(facets) {
    return facets.map(({ key, files }) => ({
        key,
        blocks: files.map(({ rows, file }) => packRows(rows, file)),
    }));
}

/** @param {readonly import("../../core/src/data/columnar/operator.js").Operator[]} operators @param {Readonly<Record<string, unknown>>} [initial] */
export function columnPipeline(operators, initial = {}) {
    const graph = new Graph();
    const source = graph.source("fixture input");
    const parameters = Object.fromEntries(
        Object.entries(initial).map(([name, value]) => [
            name,
            graph.parameter(name, value),
        ])
    );
    const terminal = operators.reduce(
        (primary, operator) =>
            graph.transform(primary, operator, { parameters }),
        /** @type {symbol} */ (source)
    );
    const collector = graph.collect(terminal, "fixture output");
    return {
        /** @param {import("../../core/src/data/columnar/table.js").Table} table */
        submit(table) {
            graph.settle({
                sources: new Map([[source, { status: "ready", table }]]),
            });
        },
        /** @param {Readonly<Record<string, unknown>>} values */
        replay(values) {
            graph.settle({
                parameters: new Map(
                    Object.entries(values).map(([name, value]) => [
                        parameters[name],
                        value,
                    ])
                ),
            });
        },
        snapshot: () => ready(graph.read(collector)),
        read() {
            const snapshot = ready(graph.read(collector));
            return Array.from({ length: snapshot.rowCount }, (_, i) =>
                snapshot.readRow(i)
            );
        },
    };
}
