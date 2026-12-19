import { handleBam, residentTable } from "./readerWorker.js";
import { buildRunner } from "../src/data/worker/region.js";
import { createPileupOperator } from "./pileupOperator.js";
import { packRegion } from "./pileupColumns.js";

/** @type {ReturnType<typeof buildRunner>} */
let compute;
/** @type {string[][] | undefined} */
let fields;

/** @param {MessageEvent<import("./workerSession.js").Request>} event */
globalThis.onmessage = ({ data: request }) => {
    if (request.type !== "compute") {
        void handleBam(request);
        return;
    }
    const { id, job: data } = request;
    if (data.recipe) {
        compute = buildRunner(data.recipe, createPileupOperator);
        fields = data.fields;
    }
    // A missing input is a protocol failure. Never retry a filter against
    // whichever window happened to be installed in the graph previously.
    const table =
        data.windowId === undefined ? data.table : residentTable(data.windowId);
    const start = globalThis.performance.now();
    let replyData;
    try {
        const results = compute(table, data.values.entries(), data.sides);
        replyData = packRegion(results, fields);
    } catch (error) {
        replyData = {
            message: { outcome: { status: "failed", error } },
            transfer: undefined,
        };
    }
    const { message, transfer } = replyData;
    const ms = globalThis.performance.now() - start;
    const reply = () =>
        globalThis.postMessage(
            { type: "done", id, result: { ...message, ms } },
            { transfer }
        );
    if (data.delay) globalThis.setTimeout(reply, data.delay);
    else reply();
};

globalThis.onmessageerror = () => {
    throw Error("Cannot read the region worker request.");
};
