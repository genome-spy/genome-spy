/* global Worker, URL */
/** @typedef {import("../src/data/columnar/block.js").Block} Block */
/** @typedef {import("../src/data/sources/lazy/intervalUrlSource.js").WindowProgress} Progress */
/** @typedef {import("./regionClient.js").Job} Job */
/** @typedef {{ms:number, packed?:import("./pileupColumns.js").PackedResult[], outcome?:import("../src/data/columnar/graph.js").Outcome}} Result */
/** @typedef {{type:"open", url:string, indexUrl?:string, genomeHasChr:boolean} | {type:"read", resident:boolean, key:number, intervals:import("../src/genome/genome.js").DiscreteChromosomeInterval[], tags:[string,string][], fields?:readonly string[]} | {type:"compute", job: Job}} Command */
/** @typedef {{id:number} & (Command | {type:"abort"} | {type:"accept"})} Request */
/** @typedef {{id:number} & ({type:"progress", bytes:number, total?:number} | {type:"done", block?:Block, result?:Result} | {type:"failed", error:unknown})} Reply */

// Descriptor opens survive a pan. Each read belongs to one abortable window.
export function createSession() {
    const worker = new Worker(new URL("./regionWorker.js", import.meta.url), {
        type: "module",
    });
    let sequence = 0;
    /** @type {Map<number, {result:PromiseWithResolvers<Extract<Reply, {type:"done"}>>, progress?:Progress}>} */
    const pending = new Map();
    /** @type {Error | undefined} */
    let failure;

    /** Keep a completed read cancellable through the host processing paint.
     * @type {(() => void) | undefined}
     */
    let detachCandidate;

    /** @param {Command} command @param {AbortSignal} [signal] @param {Progress} [progress] */
    async function request(command, signal, progress) {
        if (failure) throw failure;
        const id = ++sequence;
        /** @type {PromiseWithResolvers<Extract<Reply, {type:"done"}>>} */
        const result = Promise.withResolvers();
        const abort = () => {
            result.reject(signal.reason);
            worker.postMessage({ type: "abort", id });
        };
        pending.set(id, { result, progress });
        signal?.addEventListener("abort", abort, { once: true });
        const detach = () => signal?.removeEventListener("abort", abort);
        try {
            worker.postMessage({ id, ...command });
            const reply = await result.promise;
            if (command.type === "read" && command.resident)
                detachCandidate = detach;
            return reply;
        } finally {
            pending.delete(id);
            if (detachCandidate !== detach) detach();
        }
    }

    /** @param {MessageEvent<Reply>} event */
    worker.onmessage = ({ data }) => {
        const job = pending.get(data.id);
        if (!job) return;
        switch (data.type) {
            case "progress":
                job.progress.onProgress(data.bytes, data.total);
                break;
            case "done":
                job.result.resolve(data);
                break;
            case "failed":
                job.result.reject(data.error);
                break;
            default:
                close(Error("Unknown dataflow worker reply."));
        }
    };
    worker.onerror = (event) => {
        event.preventDefault();
        close(Error(event.message || "dataflow worker stopped."));
    };
    worker.onmessageerror = () =>
        close(Error("Cannot read dataflow worker reply."));

    /** @param {Error} error */
    function close(error) {
        detachCandidate?.();
        failure = error;
        worker.terminate();
        for (const { result } of pending.values()) result.reject(error);
        pending.clear();
    }

    /** @param {number} id */
    function accept(id) {
        if (failure) throw failure;
        detachCandidate?.();
        detachCandidate = undefined;
        worker.postMessage({ type: "accept", id });
    }
    return { request, accept, close };
}
