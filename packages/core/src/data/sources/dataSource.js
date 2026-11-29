import { runFlowPublication } from "../flowOutput.js";
import FlowNode from "../flowNode.js";

/** @typedef {import("../dataReadout.js").Datum} Datum */
/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("./sourcePublication.js").SourcePublication} SourcePublication */

export default class DataSource extends FlowNode {
    /**
     * Installed by Core when the source can hand immutable blocks to the graph.
     * @type {((file: import("../../types/flowBatch.js").FileBatch, block: import("../columnar/block.js").Block) => void) | undefined}
     */
    acceptColumnBlock;

    /** @type {((publication: SourcePublication) => void) | undefined} */
    #submit;

    /** @type {import("./sourcePublication.js").SourceFile[]} */
    #files = [];

    /** @type {Datum[]} */
    #rows;

    /** Whether the current rows came from a successful completion fan-out. */
    resultSuccessful = false;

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
        super();

        this.view = view;
    }

    /**
     * Attach the sole receiver of this source's publications.
     * @param {(publication: SourcePublication) => void} submit
     * @param {{acceptColumns?: boolean}} [options]
     */
    connectPublication(submit, { acceptColumns = true } = {}) {
        if (this.#submit || this.children.length || this.disposed)
            throw new Error("Expected an unbound data source.");
        this.#submit = submit;
        this.acceptColumnBlock = acceptColumns
            ? (file, block) => this.#files.push({ file, block })
            : undefined;
        this._propagate = (/** @type {Datum} */ row) => this.#rows.push(row);
        return () => {
            if (this.#submit === submit) this.#disconnectPublication();
        };
    }

    #disconnectPublication() {
        this.#submit = undefined;
        this.acceptColumnBlock = undefined;
        this.#files = [];
        this.#rows = undefined;
        delete this._propagate;
    }

    dispose() {
        super.dispose();
        this.#disconnectPublication();
    }

    /** @param {FlowNode} child */
    addChild(child) {
        if (this.#submit)
            throw new Error("A graph-owned source cannot have row consumers.");
        return super.addChild(child);
    }

    /** @param {import("../../types/flowBatch.js").FlowBatch} file */
    beginBatch(file) {
        if (this.#submit) {
            if (file.type !== "file")
                throw new Error("Expected a source file batch.");
            this.#rows = [];
            this.#files.push({ file, chunks: [this.#rows] });
        } else {
            super.beginBatch(file);
        }
    }

    /** @param {FileBatch} file @param {readonly (readonly Datum[])[]} chunks @protected */
    publishFileRows(file, chunks) {
        if (this.#submit) {
            this.#files.push({ file, chunks });
        } else {
            this.beginBatch(file);
            for (const chunk of chunks) {
                for (const row of chunk) this._propagate(row);
            }
        }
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

    /**
     *
     * @param {import("../flowNode.js").Datum} datum
     */
    handle(datum) {
        throw new Error("Source does not handle incoming data!");
    }

    async load() {
        // override
    }

    /**
     * Completes a snapshot and publishes transform outputs on success.
     * Completion that only clears rows or finishes a failed load must pass false.
     * @param {boolean} [successful]
     * @param {unknown} [error] Loader failure associated with this completion.
     */
    complete(successful = true, error) {
        const runtime = this.view?.paramRuntime;
        // Standalone dataflow tests can omit a view runtime. A live source's
        // entire completion fan-out publishes in one synchronous boundary.
        this.resultSuccessful = false;
        this.resultError = error;
        runFlowPublication(
            this,
            () => {
                super.complete();
                this.resultSuccessful = successful;
                if (this.#submit) {
                    const files = this.#files;
                    this.#files = [];
                    this.#rows = undefined;

                    const coverage = this.publicationCoverage;
                    if (coverage !== null) {
                        this.#submit(
                            successful
                                ? {
                                      status: "ready",
                                      files,
                                      loadedDomain: coverage?.slice(),
                                  }
                                : {
                                      status: "failed",
                                      error:
                                          error ??
                                          new Error(
                                              'Data source "' +
                                                  this.label +
                                                  '" failed.'
                                          ),
                                  }
                        );
                    }
                }
            },
            runtime,
            successful
        );
    }

    reset() {
        this.resultSuccessful = false;
        this.resultError = undefined;
        super.reset();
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

    repropagate() {
        this.activate();
        if (
            "loadSynchronously" in this &&
            typeof this.loadSynchronously === "function"
        ) {
            // Preserve synchronous row errors instead of detaching them in the
            // promise returned by load(). Async sources retain their own path.
            this.loadSynchronously();
        } else {
            void this.load();
        }
    }
}
