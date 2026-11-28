import { compileExpression } from "../paramRuntime/expressionCompiler.js";
import {
    Graph,
    createAggregate,
    createFilter,
    createFormula,
    createJoinAggregate,
    createSample,
    createWindow,
    packRows,
} from "./columnar/index.js";

/** @typedef {import("../types/embedApi.js").AnalysisTransformParams} AnalysisTransform */

/** @param {AnalysisTransform} spec */
function createAnalysisOperator(spec) {
    const type = spec.type;
    switch (spec.type) {
        case "formula":
            return createFormula(spec, compileExpression);
        case "filter":
            if ("expr" in spec) return createFilter(spec, compileExpression);
            break;
        case "aggregate":
            return createAggregate(spec);
        case "sample":
            return createSample(spec);
        case "window":
            return createWindow(spec);
        case "joinaggregate":
            return createJoinAggregate(spec);
    }
    throw new Error(`Unsupported analysis transform: ${type}`);
}

/** @param {number} index @param {unknown} cause */
function transformError(index, cause) {
    return new Error(
        `transform[${index}]: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause }
    );
}

/**
 * Executes a one-shot pipeline over detached input records in a private graph.
 * @param {import("./dataReadout.js").Datum[]} rows
 * @param {readonly AnalysisTransform[]} pipeline
 * @param {number} limit Output limit, applied after the full calculation.
 */
export default function runDataTransforms(rows, pipeline, limit) {
    const graph = new Graph();
    const source = graph.source("analysis input");
    const indexes = new Map();
    let tail = source;
    for (const [index, spec] of pipeline.entries()) {
        try {
            const operator = createAnalysisOperator(spec);
            const parameter = operator.parameters?.[0];
            if (parameter !== undefined)
                throw new Error(`Unknown parameter "${parameter}".`);
            tail = graph.transform(tail, operator);
            indexes.set(tail, index);
        } catch (cause) {
            throw transformError(index, cause);
        }
    }

    const collector = graph.collect(tail, "analysis output");
    graph.settle({
        sources: new Map([
            [
                source,
                {
                    status: "ready",
                    table: [{ key: null, blocks: [packRows(rows)] }],
                },
            ],
        ]),
    });
    const result = graph.read(collector);
    if (result.status === "failed")
        throw transformError(indexes.get(result.origin), result.error);
    if (result.status !== "ready") throw new Error("Analysis did not settle.");

    const { snapshot } = result;
    const output = [];
    for (let i = 0; i < Math.min(limit, snapshot.rowCount); i++)
        output.push(snapshot.readRow(i));
    return { rows: output, truncated: snapshot.rowCount > limit };
}
