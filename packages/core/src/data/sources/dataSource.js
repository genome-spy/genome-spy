import { materializeRows } from "../columnar/block.js";
import { metadataSnapshot } from "./sourceMetadata.js";

/** @typedef {import("../dataReadout.js").Datum} Datum */
/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("./sourcePublication.js").SourcePublication} SourcePublication */
/** @typedef {import("./sourcePublication.js").SourceCompletion} SourceCompletion */

export default class DataSource {
    /**
     * Installed by Core when the source can hand immutable blocks to the graph.
     * @type {((file: import("../../types/flowBatch.js").FileBatch, block: import("../columnar/table.js").Block) => void) | undefined}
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
        this.#files.length = 0;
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
     * @param {import("../columnar/table.js").Block} block
     * @protected
     */
    publishBlock(file, block) {
        if (this.acceptColumnBlock) this.acceptColumnBlock(file, block);
        else if (this.#submit)
            this.publishFileRows(file, [Array.from(materializeRows([block]))]);
    }

    /**
     * Stage an accepted result and pass the returned outcome directly to complete.
     * A resident ticket may cover several files. Only a single-block reader
     * supplies a file override.
     * @protected
     * @param {import("./sourcePublication.js").ReaderResult} result
     * @param {import("./sourcePublication.js").PublicationOptions} [options]
     * @returns {SourceCompletion}
     */
    stageResult(result, options = {}) {
        if ("files" in result) {
            for (const batch of result.files) {
                if ("chunks" in batch)
                    this.publishFileRows(batch.file, batch.chunks);
                else this.publishBlock(batch.file, batch.block);
            }
        } else if ("accept" in result.block) {
            const id = result.block.accept(result.file, options.loadedDomain);
            return { ...options, status: "resident", id };
        } else this.publishBlock(result.file, result.block);
        return { ...options, status: "ready" };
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
     * Finish the current load with staged files, a worker result or a failure.
     * @overload
     * @param {SourceCompletion} outcome
     * @returns {void}
     */
    /**
     * Publish staged files. The positional arguments support custom sources
     * written for GenomeSpy 1.4.
     * @overload
     * @param {boolean} [successful]
     * @param {unknown} [error]
     * @param {boolean} [encodeCategories]
     * @returns {void}
     */
    /**
     * @param {SourceCompletion | boolean} [outcome]
     * @param {unknown} [error]
     * @param {boolean} [encodeCategories]
     */
    complete(outcome = true, error, encodeCategories) {
        this.completed = true;
        this.resultError =
            typeof outcome !== "boolean" && outcome.status === "failed"
                ? outcome.error
                : error;
        const submit = this.#submit;
        if (!submit) return;

        const files = this.#files;
        this.#files = [];
        this.#rows = undefined;

        if (typeof outcome === "boolean") {
            const loadedDomain = this.publicationCoverage;
            if (loadedDomain === null) return;
            if (outcome) {
                outcome = { status: "ready", loadedDomain, encodeCategories };
            } else {
                error ??= new Error('Data source "' + this.label + '" failed.');
                outcome = { status: "failed", error };
            }
        }

        /** @type {SourcePublication} */
        let publication;
        /** @type {ReturnType<typeof metadataSnapshot> | undefined} */
        let metadata;
        if (outcome.status === "failed") {
            publication = outcome;
        } else {
            const loadedDomain = outcome.loadedDomain?.slice();
            if (outcome.metadata)
                metadata = metadataSnapshot(outcome.metadata, loadedDomain);

            if (outcome.status === "resident") {
                publication = { status: "resident", id: outcome.id };
            } else if (outcome.status === "ready") {
                const encode =
                    outcome.encodeCategories ?? this.supportsDictionaryEncoding;
                publication = {
                    status: "ready",
                    files,
                    loadedDomain,
                    ...(encode && { encodeCategories: true }),
                };
            } else {
                throw new Error("Unknown source completion.");
            }
        }

        const runtime = this.view?.paramRuntime;
        if (runtime) {
            runtime.runInTransaction(() => {
                // Immediate derived parameters must settle before the first filter pass.
                if (metadata) this.view.setSourceMetadata(metadata);
                submit(publication);
            });
        } else {
            submit(publication);
        }
    }

    reset() {
        this.completed = false;
        this.resultError = undefined;
        this.#files.length = 0;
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
