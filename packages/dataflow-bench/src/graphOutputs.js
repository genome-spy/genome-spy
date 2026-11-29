import {
    createCollect,
    createFormula,
    createLookup,
    createPublish,
    createValues,
    Graph,
    packRows,
} from "../../core/src/data/columnar/index.js";
import { compileExpression } from "../../core/src/paramRuntime/expressionCompiler.js";

/**
 * A fork of the annotations relation publishes the names in rank order. The
 * main relation publishes the annotation table for a separate lookup consumer.
 */
export function graphOutputs() {
    const graph = new Graph();
    const annotations = graph.source("annotations");
    const points = graph.source("points");
    const table = graph.transform(
        annotations,
        createPublish({ dataset: "annotations" })
    );
    const ordered = graph.transform(
        annotations,
        createCollect({ sort: { field: "rank" } })
    );
    const names = graph.transform(ordered, createValues({ field: "label" }));

    const joined = graph.transform(
        points,
        createLookup({ key: "id", values: ["score"] }),
        { sides: { lookup: table } }
    );
    const labelled = graph.transform(
        points,
        createFormula(
            { expr: "order[datum.position]", as: "label" },
            compileExpression
        ),
        { parameters: { order: names } }
    );
    const scores = graph.collect(joined, "scores");
    const labels = graph.collect(labelled, "labels");
    return { graph, annotations, points, names, scores, labels };
}

/** @param {readonly Readonly<Record<string, unknown>>[]} rows @returns {import("../../core/src/data/columnar/graph.js").SourceUpdate} */
export function rowsInput(rows) {
    return {
        status: "ready",
        table: [{ key: null, blocks: [packRows(rows)] }],
    };
}
