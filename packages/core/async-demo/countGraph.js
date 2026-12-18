import {
    Graph,
    createFilter,
    createBin,
    createPublish,
    createAggregate,
} from "../src/data/columnar/index.js";
import {
    makeSelectionTestExpression,
    isSelectionActive,
} from "../src/selection/selection.js";
import { compileExpression } from "../src/paramRuntime/expressionCompiler.js";

/** @typedef {import("../src/types/selectionTypes.js").IntervalSelection} Brush */
/** @typedef {import("../src/data/columnar/block.js").Table} Table */
/** @typedef {{filter?: import("../src/spec/transform.js").SelectionFilterParams, aggregate?: import("../src/spec/transform.js").AggregateParams, histograms?: {bins:import("../src/spec/transform.js").BinParams[],aggregates:import("../src/spec/transform.js").AggregateParams[]}}} Span */
/** Install once per worker. Every invocation reads every export, including
 * unchanged tables that may have had no consumer on the previous host pass.
 * @param {Span} span
 * @param {Brush} brush
 */
export function createCountGraph({ filter, aggregate, histograms }, brush) {
    const graph = new Graph();
    const source = graph.source("rows");
    /** @type {symbol} */
    let parameter;
    let relation = source;
    if (histograms)
        for (const bin of histograms.bins)
            relation = graph.transform(relation, createBin(bin));
    if (filter) {
        parameter = graph.parameter(filter.param, brush);
        const op = createFilter(
            {
                expr: makeSelectionTestExpression(filter, brush),
                interval: filter,
                acceptsAllRows: (values) =>
                    (filter.empty ?? true) &&
                    !isSelectionActive(
                        /** @type {Brush} */ (values[filter.param])
                    ),
            },
            compileExpression
        );
        relation = graph.transform(relation, op, {
            parameters: { [filter.param]: parameter },
        });
    }
    if (aggregate)
        relation = graph.transform(relation, createAggregate(aggregate));
    if (histograms)
        relation = graph.transform(
            relation,
            createPublish({ dataset: "brushed" })
        );
    const exports = histograms
        ? histograms.aggregates.map((spec) =>
              graph.transform(relation, createAggregate(spec))
          )
        : [relation];
    const outputs = exports.map((handle) =>
        graph.collect(handle, "worker output")
    );

    /** @param {Table | undefined} input @param {Brush} brush */
    return (input, brush) => {
        graph.settle({
            sources: input
                ? new Map([[source, { status: "ready", table: input }]])
                : undefined,
            parameters: parameter ? new Map([[parameter, brush]]) : undefined,
        });
        return outputs.map((output) => {
            const state = graph.read(output);
            if (state.status === "failed") throw state.error;
            if (state.status !== "ready")
                throw new Error("Missing worker input");
            return state.snapshot.facets;
        });
    };
}
