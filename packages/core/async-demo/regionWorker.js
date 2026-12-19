import { buildRunner } from "./region.js";
import { createPileupOperator } from "./pileupOperator.js";
import { packRegion } from "./pileupColumns.js";

/** @type {ReturnType<typeof buildRunner>} */
let compute;
/** @type {string[][] | undefined} */
let fields;

/** @param {MessageEvent<import("./regionClient.js").Job>} event */
globalThis.onmessage = ({ data }) => {
    if (data.recipe) {
        compute = buildRunner(data.recipe, createPileupOperator);
        fields = data.fields;
    }
    const start = globalThis.performance.now();
    let replyData;
    try {
        const snapshots = compute(data.table, data.values, data.sides);
        replyData = packRegion(snapshots, fields);
    } catch (error) {
        replyData = {
            message: { outcome: { status: "failed", error } },
            transfer: undefined,
        };
    }
    const { message, transfer } = replyData;
    const ms = globalThis.performance.now() - start;
    const reply = () =>
        globalThis.postMessage({ ...message, ms }, { transfer });
    if (data.delay) globalThis.setTimeout(reply, data.delay);
    else reply();
};

globalThis.onmessageerror = () => {
    throw Error("Cannot read the region worker request.");
};
