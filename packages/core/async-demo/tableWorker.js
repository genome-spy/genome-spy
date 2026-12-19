import { createTableProcessor } from "./tableRunner.js";

const compute = createTableProcessor();

/** @param {MessageEvent<import("./tableRunner.js").TableInput>} event */
globalThis.onmessage = ({ data }) => {
    const start = globalThis.performance.now();
    const { outcome, transfer, bytes } = compute(data);
    const ms = globalThis.performance.now() - start;
    const reply = () =>
        globalThis.postMessage({ outcome, ms, bytes }, { transfer });
    if (data.delay) globalThis.setTimeout(reply, data.delay);
    else reply();
};

globalThis.onmessageerror = () => {
    throw Error("Cannot read the table worker request.");
};
