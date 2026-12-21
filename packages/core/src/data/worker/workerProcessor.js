import { createReaderProcessor } from "./readerRunner.js";
import { createTableProcessor } from "./tableRunner.js";

/** @typedef {import("../columnar/block.js").Block} Block */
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
    /** @type {{id:number,blocks:Block[]}} */
    let candidate;

    /** @type {{id:number,table:import("../columnar/block.js").Table}} */
    let accepted;
    const read = createReaderProcessor(send, (id, blocks, metadata) => {
        candidate = { id, blocks };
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
                if (candidate?.id !== data.reader)
                    throw Error("Missing resident input.");
                const { blocks } = candidate;
                const { file, loadedDomain } = data;
                if (file) {
                    if (blocks.length !== 1)
                        throw Error("Expected one block for a file override.");
                    blocks[0] = { ...blocks[0], file };
                }
                const metadata = loadedDomain && { loadedDomain };
                accepted = {
                    id: data.reader,
                    table: [{ key: null, metadata, blocks }],
                };
                candidate = undefined;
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
            if (data.residentId !== accepted?.id)
                throw Error("Stale resident input.");
            data = { ...data, table: accepted.table };
            accepted = undefined;
        }
        const { outcome, transfer } = compute(data);
        send({ outcome }, transfer);
    };
}
