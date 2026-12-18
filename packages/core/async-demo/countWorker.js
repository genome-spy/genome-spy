import { createCountGraph } from "./countGraph.js";
import { applySelection, packSelection } from "./selection.js";

/** @typedef {import("./countGraph.js").Span} Span */
/** @typedef {import("./countGraph.js").Table} Table */
/** @typedef {import("./countGraph.js").Brush} Brush */
/** @typedef {{span?: Span, table?: Table, selections?: import("./selection.js").Selections, brush?: Brush, delay:number}} CountInput */

/** @type {ReturnType<typeof createCountGraph>} */
let compute;

/** @type {Table} */
let base;
let returnsSelection = false;

/** @param {CountInput} request */
function run({ span, table, selections, brush }) {
    if (span) {
        compute = createCountGraph(span, brush);
        returnsSelection = !span.aggregate && !span.histograms;
    }
    if (table) base = table;
    const input = selections ? applySelection(base, selections) : table;
    const tables = compute(input, brush);
    const [result] = tables;
    if (returnsSelection) {
        const { selections, transfer, bytes } = packSelection(base, result);
        return {
            outcome: { status: "selection", selections },
            transfer,
            bytes,
        };
    }
    return {
        outcome:
            tables.length === 1
                ? { status: "ready", table: result }
                : { status: "batch", tables },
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
