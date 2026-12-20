import { resolveUrl } from "../../utils/url.js";

/** @typedef {(activity:import("./readerRunner.js").Activity)=>void} Report */
/** @typedef {(request:import("./readerRunner.js").Load,signal:AbortSignal,report?:Report)=>Promise<import("../sources/sourcePublication.js").ResidentBlock>} WorkerLoad */
/** @typedef {import("./readerRunner.js").ReaderMessage} ReaderMessage */
/** @typedef {import("./readerRunner.js").ReaderReply} ReaderReply */
/** @typedef {import("../sources/lazy/windowReader.js").WindowContext} WindowContext */

/**
 * One channel per owner, shared with table execution. Calls can overlap
 * when opening files or switching windows. A canceled reply can already
 * be in the browser queue when the host drops its request.
 * @template Header,Request,Result
 * @param {import("../sources/lazy/windowReader.js").WindowReader<Header,Request,Result>|undefined} local
 * @param {(message:ReaderMessage | import("./workerProcessor.js").Acceptance)=>void} send
 */
export function createReaderClient(local, send) {
    /** @type {Map<number,{resolve:(value:unknown)=>void,reject:(error:unknown)=>void, report?:Report,onProgress?:WindowContext["onProgress"]}>} */
    const pending = new Map();
    let nextId = 0;

    /** @type {unknown} */
    let stopped;

    /**
     * @template T
     * @param {Exclude<import("./readerRunner.js").Operation,{type:"cancel"}>} operation
     * @param {WindowContext} [context]
     * @param {Report} [report]
     * @returns {Promise<T>}
     */
    async function call(operation, context, report) {
        if (stopped) throw stopped;
        const { signal, onProgress } = context ?? {};
        signal?.throwIfAborted();
        const reader = nextId++;
        const { promise, resolve, reject } = Promise.withResolvers();
        const abort = () => {
            if (!pending.delete(reader)) return;
            reject(signal.reason);
            send({ reader, type: "cancel" });
        };
        pending.set(reader, { resolve, reject, onProgress, report });
        signal?.addEventListener("abort", abort);
        try {
            send({ reader, ...operation });
            const result = await promise;
            await context?.beginProcessing?.();
            signal?.throwIfAborted();
            return result;
        } finally {
            pending.delete(reader);
            signal?.removeEventListener("abort", abort);
        }
    }

    /** @type {import("../sources/lazy/windowReader.js").WindowReader<Header,Request,Result>} */
    const instance = local && {
        type: local.type,
        open(descriptor) {
            // A worker URL can be on a CDN or relative to a different directory.
            return call({
                type: "open",
                format: local.type,
                descriptor: {
                    ...descriptor,
                    url: resolveUrl(undefined, descriptor.url),
                    ...(descriptor.indexUrl && {
                        indexUrl: resolveUrl(undefined, descriptor.indexUrl),
                    }),
                },
            });
        },
        read(ids, request, context) {
            return call(
                {
                    type: "read",
                    ids,
                    request,
                    reportProgress: !!context.onProgress,
                },
                context
            );
        },
    };

    /** @type {WorkerLoad} */
    const load = async (request, signal, report) => {
        /** @type {{block:import("../sources/sourcePublication.js").ResidentBlock}} */
        const { block } = await call(
            { type: "load", request },
            { signal },
            report
        );
        return block;
    };
    return {
        load,
        instance,
        /** @param {ReaderReply} reply */
        receive(reply) {
            const entry = pending.get(reply.reader);
            if (!entry) return;
            if ("progress" in reply) entry.onProgress(...reply.progress);
            else if ("activity" in reply) entry.report(reply.activity);
            else if ("error" in reply)
                entry.reject(
                    reply.errorPhase
                        ? Object.assign(reply.error, {
                              errorPhase: reply.errorPhase,
                          })
                        : reply.error
                );
            else if ("window" in reply) {
                // Publication follows the source's final coverage and prefetch checks.
                const { reader, length } = reply;
                /** @type {import("../sources/sourcePublication.js").ResidentBlock} */
                const block = {
                    length,
                    accept(file, loadedDomain) {
                        send({ type: "accept", reader, file, loadedDomain });
                        return reader;
                    },
                };
                entry.resolve({ ...reply.window, block });
            } else entry.resolve(reply.result);
        },
        /** @param {unknown} error */
        stop(error) {
            stopped = error;
            for (const entry of pending.values()) entry.reject(error);
            pending.clear();
        },
    };
}
