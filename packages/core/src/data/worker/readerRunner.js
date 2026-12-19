import { downloadProgressInterval } from "../sources/downloadProgress.js";

/** @typedef {import("../sources/lazy/windowReader.js").ReaderType} ReaderType */
/** @typedef {import("../sources/lazy/windowReader.js").WindowReader<unknown,unknown,{block:import("../sources/lazy/singleAxisLazySource.js").WindowBlock}|undefined>} Reader */
/** @typedef {import("../sources/urlDescriptor.js").UrlDescriptor} Descriptor */
/** @typedef {{type:"open", format:ReaderType, descriptor:Descriptor} | {type:"read", ids:number[], request:unknown, reportProgress:boolean} | {type:"cancel"}} Operation */
/** @typedef {Operation & {reader:number}} ReaderMessage */
/** @typedef {{reader:number} & ({progress:[number,number?]} | {error:unknown} | {result:unknown} | {window:object,length:number})} ReaderReply */

/** @param {ReaderType} format @returns {Promise<Reader>} */
async function loadReader(format) {
    switch (format) {
        case "bam":
            return (
                await import("../sources/lazy/bamWindow.js")
            ).createBamReader(false);
        case "figwig":
            return (
                await import("../sources/lazy/figWigWindow.js")
            ).createFigWigReader();
        case "bigbed":
            return (
                await import("../sources/lazy/bigBedWindow.js")
            ).createBigBedReader();
        case "bigwig":
            return (
                await import("../sources/lazy/bigWigWindow.js")
            ).createBigWigReader();
        default:
            throw Error("Unknown worker reader: " + format);
    }
}

/**
 * File opens outlive viewport requests. Accept cancellation while the reader
 * is awaiting I/O and keep the synchronous table runner independently usable.
 * @param {(reply:ReaderReply) => void} send
 * @param {(id:number,block:import("../columnar/block.js").Block, metadata:object)=>void} publish
 */
export function createReaderProcessor(send, publish) {
    // A multi-file source can open all its descriptors concurrently.
    /** @type {Promise<Reader>} */
    let session;

    /** @type {Map<number,AbortController>} */
    const reads = new Map();

    /** @param {ReaderMessage} message */
    return async (message) => {
        const { reader: id } = message;
        if (message.type === "cancel") {
            reads.get(id)?.abort();
            return;
        }
        try {
            if (message.type === "open") {
                session ??= loadReader(message.format);
                const reader = await session;
                send({
                    reader: id,
                    result: await reader.open(message.descriptor),
                });
                return;
            }
            if (message.type !== "read") throw Error("Unknown reader request.");
            const controller = new AbortController();
            reads.set(id, controller);
            const { signal } = controller;

            // Readers may report every range. Bound traffic before crossing threads.
            let next = 0;
            /** @param {number} bytes @param {number} [total] */
            function report(bytes, total) {
                const now = performance.now();
                if (bytes > 0 && (now >= next || bytes === total)) {
                    next = now + downloadProgressInterval;
                    send({ reader: id, progress: [bytes, total] });
                }
            }

            const reader = await session;
            const result = await reader.read(message.ids, message.request, {
                signal,
                onProgress: message.reportProgress ? report : undefined,
            });
            if (signal.aborted) return;
            if (!result) {
                send({ reader: id, result });
                return;
            }
            const { block, ...metadata } = result;
            if (!("columns" in block))
                throw Error("Reader must provide local columns.");
            publish(id, block, metadata);
        } catch (error) {
            if (!reads.get(id)?.signal.aborted) send({ reader: id, error });
        } finally {
            reads.delete(id);
        }
    };
}
