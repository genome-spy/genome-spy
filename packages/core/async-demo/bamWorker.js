/* global performance */
import { createReader } from "./bamReader.js";
import { buffers } from "./bamGraph.js";

/** @type {ReturnType<typeof createReader>} */
let compute;

/** @param {MessageEvent<{chromosomes?:{name:string,size:number}[],url:string,query:import("./bamReader.js").Query}>} event */
globalThis.onmessage = async ({ data }) => {
    try {
        compute ??= createReader(
            data.url,
            new globalThis.AbortController().signal,
            data.chromosomes
        );
        const result = await compute(data.query);
        const transfer = buffers(result);
        globalThis.postMessage(
            { result, sent: performance.timeOrigin + performance.now() },
            { transfer }
        );
    } catch (error) {
        globalThis.postMessage({ error });
    }
};
