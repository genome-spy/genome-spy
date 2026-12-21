import { vi } from "vitest";
import { createWorkerProcessor } from "../../worker/workerProcessor.js";
import { createReaderClient } from "../../worker/readerClient.js";
import { createReaderProcessor } from "../../worker/readerRunner.js";
import { toSourceUpdate } from "../../sources/sourcePublication.js";
import { readRows } from "./fixtures.js";
import { Graph } from "../graph.js";
import ColumnarReadout from "../../columnarReadout.js";

/** @param {import("../../sources/dataSource.js").default} source */
export function captureSource(source) {
    /** @type {import("../../sources/sourcePublication.js").SourcePublication[]} */
    const publications = [];
    source.connectPublication((publication) => publications.push(publication));
    return publications;
}

/** @param {import("../../sources/sourcePublication.js").SourcePublication[]} publications */
export function readSourceRows(publications) {
    const update = toSourceUpdate(publications.at(-1));
    if (update.status !== "ready")
        throw new Error("Expected a ready publication.");
    return readRows(update.table);
}

/**
 * @param {import("../../sources/dataSource.js").default} source
 * @param {{acceptColumns?: boolean}} [options]
 */
export function readoutForSource(source, options) {
    const graph = new Graph();
    const input = graph.source(source.label);
    const endpoint = graph.collect(input, "source readout");
    const readout = new ColumnarReadout();
    source.connectPublication((publication) => {
        const update = toSourceUpdate(publication);
        const { collectors } = graph.settle({
            sources: new Map([[input, update]]),
        });
        if (collectors.has(endpoint)) {
            readout.install(collectors.get(endpoint));
            readout.notify();
        }
    }, options);
    return readout;
}

// Exercise the real transport in lifecycle cases with deterministic I/O.
/** @param {import("../../worker/placement.js").DataSourceWithReader} source */
export function useWorker(source) {
    // Source tests collect the packed block directly. Placement tests exercise
    // resident storage with the full worker processor.
    const run = createReaderProcessor(
        (reply) => client.receive(structuredClone(reply)),
        (reader, [block], metadata) =>
            client.receive(
                structuredClone({ reader, result: { ...metadata, block } })
            )
    );
    const client = createReaderClient(source.windowReader, (message) => {
        if (message.type === "accept")
            throw Error("Unexpected resident block.");
        void run(structuredClone(message));
    });
    source.windowReader = client.instance;
    source.registerDisposer(() => client.stop(Error("Disposed")));
}

// Exercise the dedicated worker entry with structured cloning in both directions.
/** @param {(reply:any,deliver:()=>void)=>void} [dispatch] */
export function workerFixture(
    dispatch = (_, deliver) => queueMicrotask(deliver)
) {
    vi.stubGlobal("document", { baseURI: "https://site.test/charts/" });
    const terminate = vi.fn();
    /** @type {any[]} */
    const sent = [];
    /** @type {any[]} */
    const replies = [];
    class TestWorker {
        terminate = terminate;

        /** @type {(event:{data:unknown})=>void} */
        onmessage;

        receive = createWorkerProcessor((message, transfer) => {
            const data = structuredClone(message, { transfer });
            replies.push(data);
            dispatch(data, () => this.onmessage?.({ data }));
        });

        /** @param {import("../../worker/workerProcessor.js").WorkerInput} message */
        postMessage(message) {
            const job = structuredClone(message);
            sent.push(job);
            this.receive(job);
        }
    }
    const factory = vi.fn(
        () => /** @type {Worker} */ (/** @type {unknown} */ (new TestWorker()))
    );
    return { factory, sent, replies, terminate };
}
