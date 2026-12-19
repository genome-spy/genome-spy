// Dedicated worker entry. Import only from a consumer's worker module.
import { createTableProcessor } from "./data/worker/tableRunner.js";

if (!("DedicatedWorkerGlobalScope" in globalThis)) {
    throw new Error(
        "Import @genome-spy/core/worker only in a dedicated worker."
    );
}

const compute = createTableProcessor();

/** @param {MessageEvent<import("./data/worker/tableRunner.js").TableInput>} event */
globalThis.onmessage = ({ data }) => {
    const start = globalThis.performance.now();
    const { outcome, transfer, bytes } = compute(data);
    const ms = globalThis.performance.now() - start;
    globalThis.postMessage({ outcome, ms, bytes }, { transfer });
};

globalThis.onmessageerror = () => {
    throw Error("Cannot read the table worker request.");
};
