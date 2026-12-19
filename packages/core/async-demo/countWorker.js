import { buildBrushRunner } from "./brushRunner.js";
import { applySelection, packSelection } from "./selection.js";

/** @typedef {import("../src/data/columnar/block.js").Table} Table */
/** @typedef {{recipe?: ReturnType<typeof import("./region.js").workerRecipe>, table?: Table, selections?: import("./selection.js").Selections, values:unknown[], returnSelection:boolean, delay:number}} CountInput */

/** @type {ReturnType<typeof buildBrushRunner>} */
let compute;

/** @type {Table} */
let base;

/** @param {CountInput} request */
function run({ recipe, table, selections, values, returnSelection }) {
    if (recipe) compute = buildBrushRunner(recipe, values);
    if (table) base = table;
    const input = selections ? applySelection(base, selections) : table;
    const tables = compute(input, values, []).map((s) => s.facets);
    const [result] = tables;
    if (returnSelection) {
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
