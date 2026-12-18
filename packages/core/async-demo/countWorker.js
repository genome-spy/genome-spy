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
import { applySelection, packSelection } from "./selection.js";

/** @typedef {import("../src/types/selectionTypes.js").IntervalSelection} Brush */
/** @typedef {import("../src/data/columnar/block.js").Table} Table */
/** @typedef {{filter?: import("../src/spec/transform.js").SelectionFilterParams, aggregate?: import("../src/spec/transform.js").AggregateParams}} Span */
/** @typedef {{span?: Span, table?: Table, selections?: import("./selection.js").Selections, brush?: Brush, delay:number}} CountInput */

const graph = new Graph();
const source = graph.source("rows");
/** @type {symbol} */
let parameter;

/** @type {symbol} */
let output;

/** @type {Table} */
let base;
let returnsSelection = false;

/** @param {Span} span @param {Brush} brush */
function install({ filter, aggregate }, brush) {
    let relation = source;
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
    returnsSelection = !aggregate;
    output = graph.collect(relation, "worker output");
}

/** @param {CountInput} request */
function run({ span, table, selections, brush }) {
    if (span) install(span, brush);
    if (table) base = table;
    const input = selections ? applySelection(base, selections) : table;
    graph.settle({
        sources: input
            ? new Map([[source, { status: "ready", table: input }]])
            : undefined,
        parameters: parameter ? new Map([[parameter, brush]]) : undefined,
    });
    const state = graph.read(output);
    if (state.status === "failed") throw state.error;
    if (state.status !== "ready") throw new Error("Missing worker input");
    const result = state.snapshot.facets;
    if (returnsSelection) {
        const { selections, transfer, bytes } = packSelection(base, result);
        return {
            outcome: { status: "selection", selections },
            transfer,
            bytes,
        };
    }
    return {
        outcome: { status: "ready", table: result },
        transfer: /** @type {ArrayBuffer[]} */ ([]),
        bytes: 0,
    };
}

/** @param {MessageEvent<CountInput>} event */
globalThis.onmessage = ({ data }) => {
    const start = globalThis.performance.now();
    let result;
    try {
        result = run(data);
    } catch (error) {
        result = {
            outcome: { status: "failed", error },
            transfer: /** @type {ArrayBuffer[]} */ ([]),
            bytes: 0,
        };
    }
    const { outcome, transfer, bytes } = result;
    const ms = globalThis.performance.now() - start;
    const reply = () =>
        globalThis.postMessage({ outcome, ms, bytes }, { transfer });
    if (data.delay) globalThis.setTimeout(reply, data.delay);
    else reply();
};
