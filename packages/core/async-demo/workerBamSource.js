/* global URL, document */
import { createSession } from "./workerSession.js";
import { BamWindowSource } from "../src/data/sources/lazy/bamSource.js";
import { registerLazyDataSource } from "../src/data/sources/lazy/lazyDataSourceRegistry.js";

/** @typedef {import("../src/data/columnar/block.js").Block} Block */
/** @typedef {import("../src/data/sources/lazy/intervalUrlSource.js").WindowProgress} Progress */
/** @typedef {import("../src/spec/data.js").BamData} BamData */

/** Register only while building this lab's native pileup. */
export function registerWorkerBam() {
    return registerLazyDataSource(
        /** @returns {params is BamData} */
        (params) => params.type === "bam",
        WorkerBamSource
    );
}

/** @extends {BamWindowSource<number, Block | number | []>} */
export class WorkerBamSource extends BamWindowSource {
    // Enabled by the lab only after exclusive placement succeeds.
    resident = false;

    get session() {
        return (this.#session ??= createSession());
    }

    /** @param {BamData} params @param {import("../src/view/view.js").default} view */
    constructor(params, view) {
        if (params.metadataParam !== undefined)
            throw Error("The worker lab does not support BAM metadata.");
        super(params, view);
        this.setupUrlLoading({
            singleUrl: true,
            loadsIndex: true,
            loadModules: async () => this.session,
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
        const { id, block } = await this.session.request(
            {
                type: "read",
                resident: this.resident,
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
        return { interval, data: this.resident ? id : block };
    }

    /** The native loader calls this only after checking the abort signal.
     * Publish one window reference under the normal file and coverage.
     * @param {Block | number | []} data
     * @param {number[]} interval
     */
    publishInterval(data, interval) {
        if (!this.resident) {
            this.publishData(/** @type {Block | []} */ (data), interval);
            return;
        }
        // Zero represents a skipped descriptor. Read IDs start at one.
        const windowId = typeof data === "number" ? data : 0;
        this.session.accept(windowId);
        this.publishData(
            { length: 1, columns: { windowId: [windowId] } },
            interval
        );
    }

    invalidateData() {
        super.invalidateData();
        if (this.resident) this.#session?.accept(0);
    }
}
