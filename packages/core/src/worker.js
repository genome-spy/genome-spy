// Dedicated worker entry. Import only from a consumer's worker module.
import { createWorkerProcessor } from "./data/worker/workerProcessor.js";

if (!("DedicatedWorkerGlobalScope" in globalThis)) {
    throw new Error(
        "Import @genome-spy/core/worker only in a dedicated worker."
    );
}

const receive = createWorkerProcessor((message, transfer) =>
    globalThis.postMessage(message, { transfer })
);

/** @param {MessageEvent<import("./data/worker/workerProcessor.js").WorkerInput>} event */
globalThis.onmessage = ({ data }) => receive(data);

globalThis.onmessageerror = () => {
    throw Error("Cannot read the table worker request.");
};
