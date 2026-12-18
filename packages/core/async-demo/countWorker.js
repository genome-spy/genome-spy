import {
    Graph,
    createFilter,
    createAggregate,
} from "../src/data/columnar/index.js";
import {
    makeSelectionTestExpression,
    isSelectionActive,
} from "../src/selection/selection.js";
import { compileExpression } from "../src/paramRuntime/expressionCompiler.js";

/** @typedef {import("../src/types/selectionTypes.js").IntervalSelection} Brush */
/** @typedef {{filter?: import("../src/spec/transform.js").SelectionFilterParams, aggregate?: import("../src/spec/transform.js").AggregateParams, table?: import("../src/data/columnar/block.js").Table, brush: Brush, delay:number}} CountInput */

const graph = new Graph();
const source = graph.source("rows");
const parameter = graph.parameter("brush", undefined);
/** @type {symbol} */
let output;

/** @param {MessageEvent<CountInput>} event */
globalThis.onmessage = ({ data }) => {
    const { filter, aggregate, table, brush, delay } = data;
    const start = globalThis.performance.now();
    let outcome;
    try {
        if (filter) {
            const op = createFilter(
                {
                    expr: makeSelectionTestExpression(filter, brush),
                    interval: filter,
                    acceptsAllRows: (values) =>
                        !isSelectionActive(
                            /** @type {Brush} */ (values[filter.param])
                        ),
                },
                compileExpression
            );
            const selected = graph.transform(source, op, {
                parameters: { [filter.param]: parameter },
            });
            output = graph.collect(
                graph.transform(selected, createAggregate(aggregate)),
                "count"
            );
        }
        graph.settle({
            sources: table
                ? new Map([[source, { status: "ready", table }]])
                : undefined,
            parameters: new Map([[parameter, brush]]),
        });
        const state = graph.read(output);
        if (state.status === "failed") throw state.error;
        if (state.status !== "ready") throw new Error("Missing count input");
        outcome = { status: "ready", table: state.snapshot.facets };
    } catch (error) {
        outcome = { status: "failed", error };
    }
    const ms = globalThis.performance.now() - start;
    const reply = () => globalThis.postMessage({ outcome, ms });
    if (delay) globalThis.setTimeout(reply, delay);
    else reply();
};
