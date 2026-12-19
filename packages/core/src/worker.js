// Dedicated worker entry. Import only from a consumer's worker module.
import { createReaderProcessor } from "./data/worker/readerRunner.js";
import { createTableProcessor } from "./data/worker/tableRunner.js";

if (!("DedicatedWorkerGlobalScope" in globalThis)) {
    throw new Error(
        "Import @genome-spy/core/worker only in a dedicated worker."
    );
}

const compute = createTableProcessor();
const read = createReaderProcessor((reply) => globalThis.postMessage(reply));

/** @param {MessageEvent<import("./data/worker/tableRunner.js").TableInput | import("./data/worker/readerRunner.js").ReaderMessage>} event */
globalThis.onmessage = ({ data }) => {
    if ("reader" in data) {
        void read(data);
        return;
    }
    const { outcome, transfer } = compute(data);
    globalThis.postMessage({ outcome }, { transfer });
};

globalThis.onmessageerror = () => {
    throw Error("Cannot read the table worker request.");
};
