import { createReaderProcessor } from "./readerRunner.js";
import { createTableProcessor } from "./tableRunner.js";

/** @typedef {import("../columnar/table.js").Block} Block */
/** @typedef {import("../sources/lazy/windowReader.js").WindowSelector} WindowSelector */
/** @typedef {{type:"accept", reader:number, file?:import("../../types/flowBatch.js").FileBatch, loadedDomain?:readonly number[]}} Acceptance */
/** @typedef {Acceptance | import("./readerRunner.js").ReaderMessage | import("./tableRunner.js").TableMessage} WorkerInput */

/**
 * A source has one current load or prefetch at a time. Keep its candidate
 * separate until the source accepts it. The ordered channel
 * delivers acceptance before the next read or dispatch using that input.
 * @param {(message:unknown, transfer?:ArrayBuffer[])=>void} send
 */
export function createWorkerProcessor(send) {
    const compute = createTableProcessor();
    /** @type {{id:number,blocks:Block[],select?:WindowSelector}} */
    let candidate;

    /** A dispatch consumes the table but leaves its selector available.
     * @type {{id:number,select?:WindowSelector,table?:import("../columnar/table.js").Table}} */
    let accepted;
    const read = createReaderProcessor(send, (id, blocks, metadata, select) => {
        candidate = { id, blocks, select };
        send({
            reader: id,
            resident: metadata,
            length: blocks.reduce((n, block) => n + block.length, 0),
        });
    });

    /** @param {WorkerInput} data */
    return (data) => {
        if ("reader" in data) {
            if (data.type === "accept") {
                const { reader: id, file, loadedDomain } = data;
                let blocks;
                if (candidate?.id === id) {
                    accepted = { id, select: candidate.select };
                    blocks = candidate.blocks;
                    candidate = undefined;
                } else if (
                    accepted?.id === id &&
                    accepted.select &&
                    loadedDomain
                ) {
                    blocks = [accepted.select(loadedDomain)];
                } else throw Error("Missing resident input.");
                if (file) {
                    if (blocks.length !== 1)
                        throw Error("Expected one block for a file override.");
                    blocks[0] = { ...blocks[0], file };
                }
                const metadata = loadedDomain && { loadedDomain };
                accepted.table = [{ key: null, metadata, blocks }];
            } else {
                // Cancellation can arrive after the reply entered the host queue.
                if (
                    data.type === "read" ||
                    data.type === "load" ||
                    data.reader === candidate?.id
                )
                    candidate = undefined;
                void read(data);
            }
            return;
        }
        if ("residentId" in data && data.residentId !== undefined) {
            if (data.residentId !== accepted?.id || !accepted.table)
                throw Error("Stale resident input.");
            data = { ...data, table: accepted.table };
            accepted.table = undefined;
        }
        const { transfer, ...reply } = compute(data);
        send(reply, transfer);
    };
}
