import { buildRunner } from "./region.js";
import { createPileupOperator } from "./pileupOperator.js";

/** @type {ReturnType<typeof buildRunner>} */
let compute;

/** @param {MessageEvent<import("./regionClient.js").Job>} event */
globalThis.onmessage = ({ data }) => {
    // Bootstrap errors invalidate the worker. A failed computation can recover
    // on the next input using the same installed graph.
    if (data.recipe) compute = buildRunner(data.recipe, createPileupOperator);
    const start = globalThis.performance.now();
    /** @type {import("../src/data/columnar/graph.js").Outcome} */
    let outcome;
    try {
        outcome = { status: "batch", tables: compute(data.table, data.value) };
    } catch (error) {
        outcome = { status: "failed", error };
    }
    const ms = globalThis.performance.now() - start;
    const reply = () => globalThis.postMessage({ outcome, ms });
    if (data.delay) globalThis.setTimeout(reply, data.delay);
    else reply();
};

globalThis.onmessageerror = () => {
    throw Error("Cannot read the summary worker request.");
};
