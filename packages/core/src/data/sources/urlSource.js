import { getSpecErrorLocation } from "../../utils/specError.js";
import { logError } from "../../utils/errorPresentation.js";
import { formats, read } from "vega-loader";
import {
    extractTypeFromUrl,
    getFormat,
    isCsvDataFormat,
    responseType,
    toVegaLoaderFormat,
} from "./dataUtils.js";
import DataSource from "./dataSource.js";
import { isBuiltInReader } from "../formats/builtInReader.js";
import { readUrlFiles, loadResponse } from "./urlFiles.js";
import {
    activateExprRefProps,
    withoutExprRef,
} from "../../paramRuntime/exprRef.js";
import { concatUrl, resolveUrl } from "../../utils/url.js";
import {
    getUrlDescriptorExpressions,
    normalizeUrlDescriptors,
    UrlLimitExceededError,
} from "./urlDescriptor.js";

/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {{file: FileBatch & {url: string}, fields: readonly string[], signal: AbortSignal, download: (response?: Response) => Promise<ArrayBuffer>}} ProjectedUrlRead */
/** @typedef {import("./downloadProgress.js").Activity} Activity */
/**
 * Loads eager data from URLs and transparently decompresses gzip-compatible
 * payloads before handing them to the registered format reader.
 */
export default class UrlSource extends DataSource {
    /** @type {import("../worker/readerClient.js").WorkerLoad} */
    workerLoad;

    #abortController = new AbortController();
    #downstreamProcessingError = false;

    /** @type {readonly string[] | undefined} */
    #projectedColumns;

    /** Null keeps a shared read wide for all owners.
     * @type {import("../columnar/operator.js").HeaderProjection | null | undefined}
     */
    headerProjection;

    /**
     * @param {import("../../spec/data.js").UrlData} params
     * @param {import("../../view/view.js").default} view
     */
    constructor(params, view) {
        super(view);

        this.registerDisposer(() => this.#abortController.abort());

        this.params = activateExprRefProps(
            view.paramRuntime,
            params,
            () => this.load(),
            (disposer) => this.registerDisposer(disposer),
            getUrlDescriptorExpressions(params.url)
        );

        this.baseUrl = view?.getBaseUrl();
    }

    get #formatType() {
        const { url, format } = this.params;
        const first = Array.isArray(url) ? url[0] : url;
        return (
            format?.type ??
            (typeof first === "string" && extractTypeFromUrl(first))
        );
    }

    get canProjectHeader() {
        if (this.headerProjection === null || this.params.format?.parse)
            return false;
        const type = this.#formatType;
        // The format of a manifest or reactive URL is known only at load time.
        return (
            !type ||
            ((type === "tsv" ||
                type === "csv" ||
                (type === "parquet" && !this.#projectedColumns)) &&
                isBuiltInReader(type))
        );
    }

    get identifier() {
        const type = this.#formatType;
        return JSON.stringify({
            params: this.params,
            baseUrl: this.baseUrl,
            columns:
                !this.params.format?.parse &&
                type &&
                formats(type)?.readProjectedUrl
                    ? this.#projectedColumns
                    : undefined,
        });
    }

    /** @param {readonly string[]} [fields] */
    setFieldProjection(fields) {
        this.#projectedColumns = fields;
    }

    get label() {
        return "urlSource";
    }

    /**
     *
     * @param {import("../../spec/data.js").UrlList} props
     * @param {AbortSignal} signal
     */
    async #loadDescriptorsFromFile(props, signal) {
        const listUrl = concatUrl(this.baseUrl, props.urlsFromFile);
        const format = { type: props.type ?? "tsv" };

        const content = await loadResponse(
            listUrl,
            responseType(format.type),
            signal
        );
        signal.throwIfAborted();

        return /** @type {string[] | {url: string}[]} */ (
            read(content, toVegaLoaderFormat(format))
        ).map((entry) => ({
            url: concatUrl(
                listUrl,
                typeof entry === "string" ? entry : entry.url
            ),
        }));
    }

    async load() {
        if (this.disposed) return;

        this.#abortController.abort();
        this.#abortController = new AbortController();
        const signal = this.#abortController.signal;
        const isCurrent = () => !this.disposed && !signal.aborted;

        this.#downstreamProcessingError = false;
        this.requestedFields = undefined;
        this.setLoadingStatus("loading");
        this.reset();

        /** @type {(Error & { errorPhase?: import("../../types/embedApi.js").DataLoadingEntry["errorPhase"] }) | undefined} */
        let error;
        /** @type {import("./sourcePublication.js").SourceCompletion | undefined} */
        let outcome;
        try {
            const url = withoutExprRef(this.params.url);

            /** @type {import("./urlDescriptor.js").UrlDescriptor[]} */
            const descriptors =
                typeof url == "object" && "urlsFromFile" in url
                    ? await this.#loadDescriptorsFromFile(url, signal)
                    : await normalizeUrlDescriptors({
                          url: this.params.url,
                          baseUrl: this.baseUrl,
                          paramRuntime: this.paramRuntime,
                      });

            if (!isCurrent()) return;

            const firstUrl = descriptors[0]?.url;
            if (firstUrl) {
                const format = getFormat(this.params, firstUrl);
                const builtIn = isBuiltInReader(format.type);
                const columnar =
                    !!this.acceptColumnBlock &&
                    descriptors.every((entry) => !entry.fields);
                this.requestedFields =
                    columnar &&
                    !format.parse &&
                    formats(format.type)?.readProjectedUrl
                        ? this.#projectedColumns
                        : undefined;

                const registry =
                    this.view.context.dataFlow.loadingStatusRegistry;
                /** @param {Activity} activity */
                const report = (activity) => {
                    if (isCurrent()) registry.setSourceActivity(this, activity);
                };
                /** @type {import("./urlFiles.js").UrlRequest} */
                const request = {
                    type: "url",
                    format,
                    descriptors,
                    projection: this.requestedFields,
                    headerProjection: this.headerProjection ?? undefined,
                    columnar,
                };
                if (this.workerLoad && builtIn) {
                    request.descriptors = descriptors.map((d) => ({
                        ...d,
                        sourceUrl: d.url,
                        url: resolveUrl(undefined, d.url),
                    }));
                    const { block } = await this.workerLoad(
                        request,
                        signal,
                        report
                    );
                    if (!isCurrent()) return;
                    outcome = { status: "resident", id: block.accept() };
                } else {
                    const files = await readUrlFiles(request, signal, {
                        report,
                        beginProcessing: async () => {
                            report({ phase: "processing" });
                            await this.view.context.waitForDataProcessingPaint?.(
                                signal
                            );
                            signal.throwIfAborted();
                        },
                    });
                    if (!isCurrent()) return;
                    outcome = {
                        status: "ready",
                        encodeCategories:
                            builtIn &&
                            (isCsvDataFormat(format) || format.type === "json"),
                    };
                    for (const batch of files) {
                        if ("block" in batch)
                            this.publishBlock(batch.file, batch.block);
                        else this.publishFileRows(batch.file, batch.chunks);
                    }
                }
            }
        } catch (cause) {
            if (!(cause instanceof UrlLimitExceededError)) {
                error = cause;
                outcome = { status: "failed", error };
            }
        }
        if (!isCurrent()) return;

        // Finish failed/empty streams too, but never retry completion if it throws.
        try {
            this.complete(outcome ?? { status: "ready" });
        } catch (cause) {
            error ??= cause;
        }
        if (!isCurrent()) return;

        if (error) {
            this.#reportError(error, error.errorPhase ?? "processing");
        } else if (!this.resultError) {
            this.setLoadingStatus("complete");
        }
    }

    /** Invalidates downstream diagnostics when this load is replaced. */
    get loadSignal() {
        return this.#abortController.signal;
    }

    get hasDownstreamProcessingError() {
        return this.#downstreamProcessingError;
    }

    /**
     * A load can report a downstream processing error for diagnostics.
     * @param {unknown} error
     * @param {{downstream?: boolean}} [options]
     */
    reportProcessingError(error, { downstream = false } = {}) {
        if (this.resultError) return;
        this.#downstreamProcessingError = downstream;
        this.resultError = error;
        this.#reportError(error, "processing");
    }

    /**
     * @param {unknown} error
     * @param {import("../../types/embedApi.js").DataLoadingEntry["errorPhase"]} phase
     */
    #reportError(error, phase) {
        logError(error);
        this.setLoadingStatus(
            "error",
            error instanceof Error ? error.message : String(error),
            phase,
            getSpecErrorLocation(error)
        );
    }
}

export { isUrlData } from "./dataUtils.js";
