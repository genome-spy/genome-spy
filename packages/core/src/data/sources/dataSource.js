import { materializeRows } from "../columnar/block.js";
import { metadataSnapshot } from "./sourceMetadata.js";

/** @typedef {import("../dataReadout.js").Datum} Datum */
/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("./sourcePublication.js").SourcePublication} SourcePublication */

export default class DataSource {
    /**
     * Installed by Core when the source can hand immutable blocks to the graph.
     * @type {((file: import("../../types/flowBatch.js").FileBatch, block: import("../columnar/block.js").Block) => void) | undefined}
     */
    acceptColumnBlock;

    /**
     * Optional top-level fields to decode. Undefined requests all fields.
     * Readers may ignore this hint. Always preserve row counts and metadata.
     * @type {readonly string[] | undefined}
     */
    requestedFields;

    /** @type {((publication: SourcePublication) => void) | undefined} */
    #submit;

    /** @type {import("./sourcePublication.js").SourceFile[]} */
    #files = [];

    /** @type {Datum[]} */
    #rows;

    #initialized = false;

    #disposed = false;

    /** @type {(() => void)[]} */
    #disposers = [];

    completed = false;

    /** @type {unknown} */
    resultError;

    /**
     * @type {import("../../view/view.js").default}
     */
    view;

    /** @type {string | undefined} Authored declaration context, independent of sharing keys. */
    origin;

    /**
     * @param {import("../../view/view.js").default} view
     */
    constructor(view) {
        this.view = view;
    }

    /**
     * Attach the sole receiver of this source's publications.
     * @param {(publication: SourcePublication) => void} submit
     * @param {{acceptColumns?: boolean}} [options]
     */
    connectPublication(submit, { acceptColumns = true } = {}) {
        if (this.#submit || this.disposed)
            throw new Error("Expected an unbound data source.");
        this.#submit = submit;
        this.acceptColumnBlock = acceptColumns
            ? (file, block) => this.#files.push({ file, block })
            : undefined;
        return () => {
            if (this.#submit === submit) this.#disconnectPublication();
        };
    }

    #disconnectPublication() {
        this.#submit = undefined;
        this.acceptColumnBlock = undefined;
        this.#files = [];
        this.#rows = undefined;
    }

    get disposed() {
        return this.#disposed;
    }

    initialize() {
        // override
    }

    initializeOnce() {
        if (!this.#initialized) {
            this.initialize();
            this.#initialized = true;
        }
    }

    /** @param {() => void} disposer */
    registerDisposer(disposer) {
        if (this.#disposed) {
            disposer();
        } else {
            this.#disposers.push(disposer);
        }
    }

    dispose() {
        if (this.#disposed) return;
        this.#disposed = true;
        for (const disposer of this.#disposers) disposer();
        this.#disposers.length = 0;
        this.#disconnectPublication();
    }

    /** @param {FileBatch} file @protected */
    beginBatch(file) {
        if (this.#submit) {
            this.#rows = [];
            this.#files.push({ file, chunks: [this.#rows] });
        }
    }

    /** @param {Datum} row @protected */
    appendRow(row) {
        if (this.#submit) this.#rows.push(row);
    }

    /** @param {FileBatch} file @param {readonly (readonly Datum[])[]} chunks @protected */
    publishFileRows(file, chunks) {
        if (this.#submit) this.#files.push({ file, chunks });
    }

    /**
     * Keep columns intact unless the receiver requires rows.
     * @param {FileBatch} file
     * @param {import("../columnar/block.js").Block} block
     * @protected
     */
    publishBlock(file, block) {
        if (this.acceptColumnBlock) this.acceptColumnBlock(file, block);
        else if (this.#submit)
            this.publishFileRows(file, [Array.from(materializeRows([block]))]);
    }

    /** @returns {readonly number[] | null | undefined} Null denotes a lazy source awaiting coverage. */
    get publicationCoverage() {
        return undefined;
    }

    /**
     * Returns a string that identifies a data source. Data sources with the
     * same identifier can be merged.
     *
     * @return {string}
     */
    get identifier() {
        return undefined;
    }

    /**
     * Returns an opaque identity used for merging equivalent data sources.
     *
     * @returns {unknown}
     */
    get shareKey() {
        return this.identifier;
    }

    get isRemoteLazy() {
        return false;
    }

    /**
     * Sets the loading status of the data source. The status is shown in the UI.
     *
     * @param {import("../../types/viewContext.js").DataLoadingStatus} status
     * @param {string} [detail] The error message
     * @param {import("../../types/embedApi.js").DataLoadingEntry["errorPhase"]} [errorPhase]
     * @param {import("../../types/embedApi.js").SpecLocation} [errorLocation]
     * @protected
     */
    setLoadingStatus(status, detail, errorPhase, errorLocation) {
        this.view.context.dataFlow.loadingStatusRegistry.setSource(
            this,
            status,
            detail,
            errorPhase,
            errorLocation
        );
    }

    get paramRuntime() {
        return this.view.paramRuntime;
    }

    get label() {
        return `(${this.constructor.name})`;
    }

    /**
     * Downstream views must avoid contributing to scale domains that affect
     * the source's own output.
     * @returns {import("../../spec/channel.js").ChannelWithScale[]}
     */
    get domainSensitiveScaleChannels() {
        return [];
    }

    isDataReady() {
        return this.completed && !this.disposed;
    }

    async load() {
        // override
    }

    /** @protected */
    get supportsDictionaryEncoding() {
        return false;
    }

    /**
     * @protected
     * @param {import("./sourceMetadata.js").SourceMetadata} [metadata]
     * @param {number} [residentId] ID of the accepted input held by the worker.
     */
    completeWindow(metadata, residentId) {
        this.complete(true, undefined, undefined, metadata, residentId);
    }

    /**
     * Publish the staged files or the loader failure.
     * @param {boolean} [successful]
     * @param {unknown} [error]
     * @param {boolean} [encodeCategories] Whether Core may encode hinted string columns.
     * @param {import("./sourceMetadata.js").SourceMetadata} [metadata]
     * @param {number} [residentId]
     */
    complete(
        successful = true,
        error,
        encodeCategories = this.supportsDictionaryEncoding,
        metadata,
        residentId
    ) {
        this.completed = true;
        this.resultError = error;
        if (!this.#submit) return;

        const files = this.#files;
        this.#files = [];
        this.#rows = undefined;

        const coverage = this.publicationCoverage;
        if (coverage === null) return;
        const loadedDomain = coverage?.slice();

        /** @type {SourcePublication} */
        let publication;
        if (!successful) {
            publication = {
                status: "failed",
                error:
                    error ??
                    new Error('Data source "' + this.label + '" failed.'),
            };
        } else if (residentId !== undefined) {
            publication = { status: "resident", id: residentId };
        } else {
            publication = {
                status: "ready",
                files,
                loadedDomain,
                ...(encodeCategories && { encodeCategories }),
            };
        }
        const submit = this.#submit;
        const runtime = this.view?.paramRuntime;
        if (runtime) {
            runtime.runInTransaction(() => {
                // Immediate derived parameters must settle before the first filter pass.
                if (successful && metadata) {
                    this.view.setSourceMetadata(
                        metadataSnapshot(metadata, loadedDomain)
                    );
                }
                submit(publication);
            });
        } else {
            submit(publication);
        }
    }

    reset() {
        this.completed = false;
        this.resultError = undefined;
        this.#files = [];
        this.#rows = undefined;
        this.#submit?.({ status: "pending" });
    }

    /**
     * Starts live reactions that should not run before the initial load phase.
     */
    activate() {
        // override
    }

    get replaysSynchronously() {
        return "loadSynchronously" in this;
    }
}
