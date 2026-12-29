import { sequenceBlock } from "../sources/sequence.js";
import { packSourceFile } from "../sources/sourcePublication.js";
import { downloadProgressInterval } from "../sources/downloadProgress.js";

/** @typedef {import("../sources/lazy/windowReader.js").ReaderType} ReaderType */
/** @typedef {import("../sources/lazy/windowReader.js").WindowSelector} WindowSelector */
/** @typedef {import("../sources/lazy/windowReader.js").WindowReader<unknown,unknown,{block:import("../sources/lazy/singleAxisLazySource.js").WindowBlock,select?:WindowSelector}|{tiles:unknown}|{files:readonly import("../sources/sourcePublication.js").SourceFile[]}|undefined>} Reader */
/** @typedef {import("../sources/urlDescriptor.js").UrlDescriptor} Descriptor */
/** @typedef {import("../sources/downloadProgress.js").Activity} Activity */
/** @typedef {import("../sources/urlFiles.js").UrlRequest|{type:"sequence",sequence:import("../sources/sequence.js").Sequence}} Load */
/** @typedef {{type:"load", request:Load}|{type:"open", format:ReaderType, descriptor:Descriptor} | {type:"read", ids:number[], request:unknown, reportProgress:boolean} | {type:"cancel"}} Operation */
/** @typedef {Operation & {reader:number}} ReaderMessage */
/** @typedef {{reader:number} & ({progress:[number,number?]} | {activity:Activity}|{error:unknown,errorPhase?:string} | {result:unknown} | {resident:object,length:number})} ReaderReply */

/** @param {ReaderType} format @returns {Promise<Reader>} */
async function loadReader(format) {
    switch (format) {
        case "hic":
            return (
                await import("../sources/lazy/hicReader.js")
            ).createHicReader();
        case "higlass":
            return (
                await import("../sources/lazy/hiGlassReader.js")
            ).createHiGlassReader();
        case "tabix":
        case "vcf":
        case "gff3":
            return (
                await import("../sources/lazy/tabixWindow.js")
            ).createTabixReader(format, false);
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
            // Adding a reader type requires a corresponding worker loader.
            throw Error(
                "Unknown worker reader: " + /** @satisfies {never} */ (format)
            );
    }
}

/**
 * File opens outlive viewport requests. Accept cancellation while the reader
 * is awaiting I/O and keep the synchronous table runner independently usable.
 * @param {(reply:ReaderReply) => void} send
 * @param {(id:number,blocks:import("../columnar/table.js").Block[], metadata:object, select?:WindowSelector)=>void} publish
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

            const controller = new AbortController();
            reads.set(id, controller);
            const { signal } = controller;

            if (message.type === "load") {
                const { request } = message;
                if (request.type === "sequence") {
                    publish(id, [sequenceBlock(request.sequence)], {});
                    return;
                }
                await import("../formats/registerBuiltInFormats.js");
                const { readUrlFiles } = await import("../sources/urlFiles.js");
                signal.throwIfAborted();
                const files = await readUrlFiles(request, signal, {
                    report: (activity) => send({ reader: id, activity }),
                    beginProcessing: async () =>
                        send({ reader: id, activity: { phase: "processing" } }),
                });
                if (!signal.aborted) publish(id, files.map(packSourceFile), {});
                return;
            }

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
            if (!result || "tiles" in result) {
                send({ reader: id, result });
                return;
            }
            if ("files" in result) {
                const { files, ...metadata } = result;
                publish(id, files.map(packSourceFile), metadata);
                return;
            }
            const { block, select, ...metadata } = result;
            if (!("columns" in block))
                throw Error("Reader must provide local columns.");
            publish(id, [block], metadata, select);
        } catch (error) {
            if (!reads.get(id)?.signal.aborted)
                send({ reader: id, error, errorPhase: error.errorPhase });
        } finally {
            reads.delete(id);
        }
    };
}
