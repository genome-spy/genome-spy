/* global performance */
import { openWindow } from "./bamReader.js";
import { buffers } from "./bamGraph.js";

/** @type {Awaited<ReturnType<typeof openWindow>>} */
let compute;

/** @param {MessageEvent<{url?:string,minMapq:number}>} event */
globalThis.onmessage = async ({ data }) => {
    try {
        if (data.url)
            compute = await openWindow(
                data.url,
                new globalThis.AbortController().signal
            );
        const result = compute(data.minMapq);
        const transfer = buffers(result);
        globalThis.postMessage(
            { result, sent: performance.timeOrigin + performance.now() },
            { transfer }
        );
    } catch (error) {
        globalThis.postMessage({ error });
    }
};
