/* global Worker, URL, document */
import { BamWindowSource } from "../src/data/sources/lazy/bamSource.js";
import { registerLazyDataSource } from "../src/data/sources/lazy/lazyDataSourceRegistry.js";

/** @typedef {import("../src/data/columnar/block.js").Block} Block */
/** @typedef {import("../src/data/sources/lazy/intervalUrlSource.js").WindowProgress} Progress */
/** @typedef {import("../src/spec/data.js").BamData} BamData */
/** @typedef {{type:"open", url:string, indexUrl?:string, genomeHasChr:boolean} | {type:"read", key:number, intervals:import("../src/genome/genome.js").DiscreteChromosomeInterval[], tags:[string,string][], fields?:readonly string[]}} Command */
/** @typedef {{id:number} & (Command | {type:"abort"})} Request */
/** @typedef {{id:number} & ({type:"progress", bytes:number, total?:number} | {type:"done", block?:Block} | {type:"failed", error:unknown})} Reply */

/** Register only while building this lab's native pileup. */
export function registerWorkerBam() {
    return registerLazyDataSource(
        /** @returns {params is BamData} */
        (params) => params.type === "bam",
        WorkerBamSource
    );
}

/** @extends {BamWindowSource<number, Block>} */
export class WorkerBamSource extends BamWindowSource {
    /** @param {BamData} params @param {import("../src/view/view.js").default} view */
    constructor(params, view) {
        if (params.metadataParam !== undefined)
            throw Error("The worker lab does not support BAM metadata.");
        super(params, view);
        this.setupUrlLoading({
            singleUrl: true,
            loadsIndex: true,
            loadModules: async () => (this.#session ??= createSession()),
            createHandle: async (descriptor, session) => {
                const { id } = await session.request({
                    type: "open",
                    url: new URL(descriptor.url, document.baseURI).href,
                    indexUrl:
                        descriptor.indexUrl &&
                        new URL(descriptor.indexUrl, document.baseURI).href,
                    genomeHasChr: this.genome.hasChrPrefix(),
                });
                return id;
            },
        });
        // The handle cache waits for pending opens before disposing handles.
        // Terminate those opens here even if the header never arrives.
        this.registerDisposer(() =>
            this.#session?.close(Error("BAM source disposed."))
        );
    }

    /** @type {ReturnType<typeof createSession> | undefined} */
    #session;

    /**
     * @param {number[]} interval
     * @param {number[]} handles
     * @param {AbortSignal} signal
     * @param {Progress} progress
     */
    async loadWindow(interval, [key], signal, progress) {
        if (!this.acceptColumnBlock)
            throw Error("Expected a columnar BAM consumer.");
        const { block } = await this.#session.request(
            {
                type: "read",
                key,
                intervals:
                    this.genome.continuousToDiscreteChromosomeIntervals(
                        interval
                    ),
                tags: this.tagFields,
                fields: this.requestedFields,
            },
            signal,
            progress
        );
        await progress.beginProcessing();
        return { interval, data: block };
    }
}

// Descriptor opens survive a pan. Each read belongs to one abortable window.
function createSession() {
    const worker = new Worker(new URL("./readerWorker.js", import.meta.url), {
        type: "module",
    });
    let sequence = 0;
    /** @type {Map<number, {result:PromiseWithResolvers<Extract<Reply, {type:"done"}>>, progress?:Progress}>} */
    const pending = new Map();
    /** @type {Error | undefined} */
    let failure;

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
        signal?.addEventListener("abort", abort);
        try {
            worker.postMessage({ id, ...command });
            return await result.promise;
        } finally {
            pending.delete(id);
            signal?.removeEventListener("abort", abort);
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
                close(Error("Unknown BAM worker reply."));
        }
    };
    worker.onerror = (event) => {
        event.preventDefault();
        close(Error(event.message || "BAM worker stopped."));
    };
    worker.onmessageerror = () => close(Error("Cannot read BAM worker reply."));

    /** @param {Error} error */
    function close(error) {
        failure = error;
        worker.terminate();
        for (const { result } of pending.values()) result.reject(error);
        pending.clear();
    }
    return { request, close };
}
