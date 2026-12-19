import { BamFile } from "@gmod/bam";
import {
    openBamReader,
    packBamReads,
} from "../src/data/sources/lazy/bamSource.js";
import {
    isLazyStringColumn,
    materializeStringBacking,
} from "../src/data/columnar/lazyStringColumn.js";

/** @type {Map<number, Awaited<ReturnType<typeof openBamReader>>>} */
const readers = new Map();
/** @type {Map<number, AbortController>} */
const windows = new Map();

/** @param {import("./workerSession.js").Reply} reply */
function send(reply) {
    globalThis.postMessage(reply);
}

/** @typedef {{id:number,block:import("../src/data/columnar/block.js").Block}} Window */
/** @type {Window | undefined} */
let candidate;
/** @type {Window | undefined} */
let accepted;

/** @param {number} id @returns {import("../src/data/columnar/block.js").Table} */
export function residentTable(id) {
    if (accepted?.id !== id) throw Error("Unknown resident BAM window.");
    return [{ key: null, blocks: [accepted.block] }];
}

/** @param {Exclude<import("./workerSession.js").Request, {type:"compute"}>} data */
export function handleBam(data) {
    const { id } = data;
    if (data.type === "abort") {
        windows.get(id)?.abort();
        if (candidate?.id === id) candidate = undefined;
        return;
    }
    if (data.type === "accept") {
        if (id && candidate?.id !== id) throw Error("Missing BAM candidate.");
        accepted = id ? candidate : { id, block: packBamReads([], [], true) };
        candidate = undefined;
        return;
    }
    void load(data);
}

/** @param {Extract<import("./workerSession.js").Request, {type:"read" | "open"}>} data */
async function load(data) {
    const { id } = data;
    try {
        if (data.type === "open") {
            // Decompress in this worker, without spawning a nested pool.
            const bam = new BamFile({
                bamUrl: data.url,
                baiUrl: data.indexUrl,
            });
            readers.set(id, await openBamReader(bam, data.genomeHasChr));
            send({ type: "done", id });
            return;
        }
        if (data.type !== "read") throw Error("Unknown BAM worker request.");

        candidate = undefined;
        const controller = new globalThis.AbortController();
        windows.set(id, controller);
        const { signal } = controller;
        const read = readers.get(data.key);
        /** @type {import("./workerSession.js").Progress["onProgress"]} */
        const progress = (bytes, total) =>
            send({ type: "progress", id, bytes, total });
        const chunks = await Promise.all(
            data.intervals.map((d) =>
                read(
                    d,
                    signal,
                    data.intervals.length === 1 ? progress : undefined
                )
            )
        );
        signal.throwIfAborted();
        const block = packBamReads(
            chunks,
            data.tags,
            true,
            (field) => data.fields?.includes(field) ?? true
        );
        if (data.resident) {
            candidate = { id, block };
            send({ type: "done", id });
            return;
        }
        // Keep the native column shape, but remove function-valued decoders.
        for (const column of Object.values(block.columns)) {
            if (isLazyStringColumn(column)) materializeStringBacking(column);
        }
        send({ type: "done", id, block });
    } catch (error) {
        if (!windows.get(id)?.signal.aborted)
            send({ type: "failed", id, error });
    } finally {
        windows.delete(id);
    }
}
