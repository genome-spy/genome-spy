import { getSpecErrorLocation } from "../../utils/specError.js";
import { logError } from "../../utils/errorPresentation.js";
import { formats, read } from "vega-loader";
import {
    extractTypeFromUrl,
    getFormat,
    hasGzipExtension,
    isCsvDataFormat,
    isGzipMimeType,
    responseType,
    toVegaLoaderFormat,
} from "./dataUtils.js";
import DataSource from "./dataSource.js";
import { readDownload } from "./downloadProgress.js";
import { readDelimitedColumns } from "../formats/delimitedRead.js";
import {
    activateExprRefProps,
    withoutExprRef,
} from "../../paramRuntime/paramUtils.js";
import { concatUrl } from "../../utils/url.js";
import {
    createDescriptorFieldAttacher,
    getUrlDescriptorExpressions,
    loadUrlDescriptorOrSkip,
    normalizeUrlDescriptors,
    UrlLimitExceededError,
} from "./urlDescriptor.js";

/** @typedef {import("../columnar/block.js").Block} Block */
/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {{file: FileBatch & {url: string}, fields: readonly string[], signal: AbortSignal, download: (response?: Response) => Promise<ArrayBuffer>}} ProjectedUrlRead */
/** @typedef {{readColumns?: (content: ArrayBuffer, file: FileBatch, fields?: readonly string[]) => Promise<Block | Block[]>, readProjectedUrl?: (request: ProjectedUrlRead) => Promise<Block | Block[]>}} ColumnarFormat */
/** @typedef {{file: import("../../types/flowBatch.js").FileBatch, blocks: Block[]} | {file: import("../../types/flowBatch.js").FileBatch, chunks: readonly (readonly import("../dataReadout.js").Datum[])[]}} ParsedFile */
/** @typedef {NonNullable<import("../../types/embedApi.js").DataLoadingEntry["activity"]>} Activity */
/** @typedef {{report: (activity: Activity) => void, beginProcessing: () => Promise<void>}} DownloadActivity */

const textDecoder = new TextDecoder();
const builtInDelimitedReaders = { csv: formats("csv"), tsv: formats("tsv") };
const builtInJsonReader = formats("json");
const projectedUrl = Symbol("Projected URL read");

/**
 * Loads eager data from URLs and transparently decompresses gzip-compatible
 * payloads before handing them to the registered format reader.
 */
export default class UrlSource extends DataSource {
    #abortController = new AbortController();
    #downstreamProcessingError = false;

    /** @type {string[] | undefined} */
    #projectedColumns;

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

    get identifier() {
        const { url, format } = this.params;
        const first = Array.isArray(url) ? url[0] : url;
        const type =
            format?.type ??
            (typeof first === "string" && extractTypeFromUrl(first));
        return JSON.stringify({
            params: this.params,
            baseUrl: this.baseUrl,
            columns:
                !format?.parse && type && formats(type)?.readProjectedUrl
                    ? this.#projectedColumns
                    : undefined,
        });
    }

    /** @param {readonly import("../columnar/fields.js").FieldPath[]} fields */
    setFieldProjection(fields) {
        this.#projectedColumns = [
            ...new Set(fields.map(([name]) => name)),
        ].sort();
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
        this.setLoadingStatus("loading");
        this.reset();

        /** @type {(Error & { errorPhase?: import("../../types/embedApi.js").DataLoadingEntry["errorPhase"] }) | undefined} */
        let error;
        let encodeCategories = false;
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
                const type = responseType(format.type);

                const reader = /** @type {ColumnarFormat | undefined} */ (
                    formats(format.type)
                );
                const builtInDelimited =
                    isCsvDataFormat(format) &&
                    reader === builtInDelimitedReaders[format.type];
                encodeCategories =
                    builtInDelimited ||
                    (format.type === "json" && reader === builtInJsonReader);
                /** @type {((content: any, file: FileBatch, projection?: readonly string[]) => Block | Promise<Block | Block[]>) | undefined} */
                let readColumns;
                const binary = type === "arrayBuffer" && !format.parse;
                if (
                    this.acceptColumnBlock &&
                    descriptors.every((entry) => !entry.fields)
                ) {
                    if (type === "text" && builtInDelimited) {
                        readColumns = (/** @type {string} */ content) =>
                            readDelimitedColumns(
                                content,
                                toVegaLoaderFormat(format)
                            );
                    } else if (binary) {
                        readColumns = reader?.readColumns;
                    }
                }
                const projection =
                    binary && readColumns && reader?.readProjectedUrl
                        ? this.#projectedColumns
                        : undefined;
                const readProjectedUrl = projection && reader.readProjectedUrl;

                /**
                 * @param {any} content
                 * @param {import("./urlDescriptor.js").UrlDescriptor} descriptor
                 * @returns {Promise<ParsedFile | undefined>}
                 */
                const readAndParse = async (content, descriptor) => {
                    try {
                        const file = {
                            type: /** @type {const} */ ("file"),
                            url: descriptor.url,
                        };
                        if (readColumns) {
                            const data =
                                content === projectedUrl
                                    ? await readProjectedUrl({
                                          file,
                                          fields: projection,
                                          signal,
                                          download: (response) =>
                                              loadResponse(
                                                  file.url,
                                                  type,
                                                  signal,
                                                  activity,
                                                  response
                                              ),
                                      })
                                    : await readColumns(
                                          content,
                                          file,
                                          projection
                                      );
                            return {
                                file,
                                blocks: Array.isArray(data) ? data : [data],
                            };
                        }

                        /** @type {any[] | Promise<any[]>} */
                        const dataOrPromise = read(
                            content,
                            toVegaLoaderFormat(format)
                        );
                        const data =
                            dataOrPromise instanceof Promise
                                ? await dataOrPromise
                                : dataOrPromise;
                        if (!isCurrent()) return;

                        if (descriptor.fields) {
                            const attach = createDescriptorFieldAttacher(
                                descriptor.fields
                            );
                            for (const row of data) attach(row);
                        }
                        return { file, chunks: [data] };
                    } catch (e) {
                        if (!isCurrent()) return;
                        if (e.errorPhase === "request") throw e;
                        throw new Error(
                            `Cannot parse: ${descriptor.url}: ${e.message}`,
                            {
                                cause: e,
                            }
                        );
                    }
                };

                const registry =
                    this.view.context.dataFlow.loadingStatusRegistry;
                /** @param {Activity} activity */
                const report = (activity) => {
                    if (isCurrent()) registry.setSourceActivity(this, activity);
                };
                const beginProcessing = async () => {
                    report({ phase: "processing" });
                    await this.view.context.waitForDataProcessingPaint?.(
                        signal
                    );
                    signal.throwIfAborted();
                };
                const activity =
                    descriptors.length === 1
                        ? { report, beginProcessing }
                        : undefined;
                /** @type {unknown[]} */
                const loaded = await Promise.all(
                    descriptors.map((descriptor) =>
                        readProjectedUrl && descriptor.onLoadError !== "skip"
                            ? projectedUrl
                            : loadUrlDescriptorOrSkip(
                                  descriptor,
                                  () =>
                                      loadResponse(
                                          descriptor.url,
                                          type,
                                          signal,
                                          activity
                                      ),
                                  signal
                              )
                    )
                );

                if (!isCurrent()) return;

                if (!activity && loaded.some(Boolean)) {
                    await beginProcessing();
                }

                const files = await Promise.all(
                    loaded.map((content, index) =>
                        content === undefined
                            ? undefined
                            : readAndParse(content, descriptors[index])
                    )
                );
                if (!isCurrent()) return;
                for (const batch of files) {
                    if (!batch) continue;
                    if ("blocks" in batch) {
                        for (const block of batch.blocks)
                            this.acceptColumnBlock(batch.file, block);
                    } else {
                        this.publishFileRows(batch.file, batch.chunks);
                    }
                }
            }
        } catch (cause) {
            if (!(cause instanceof UrlLimitExceededError)) error = cause;
        }
        if (!isCurrent()) return;

        // Finish failed/empty streams too, but never retry completion if it throws.
        try {
            this.complete(!error, error, encodeCategories);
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

/**
 * @param {Partial<import("../../spec/data.js").Data>} data
 * @returns {data is import("../../spec/data.js").UrlData}
 */
export function isUrlData(data) {
    return "url" in data;
}

/**
 * @param {Uint8Array} bytes
 */
function hasGzipMagic(bytes) {
    return (
        bytes.length >= 10 &&
        bytes[0] == 0x1f &&
        bytes[1] == 0x8b &&
        bytes[2] == 0x08 &&
        (bytes[3] & 0xe0) == 0
    );
}

/**
 * @param {string | null} contentEncoding
 */
function hasGzipContentEncoding(contentEncoding) {
    if (!contentEncoding) {
        return false;
    }

    return contentEncoding
        .toLowerCase()
        .split(",")
        .some((encoding) => encoding.trim() == "gzip");
}

/**
 * @param {Uint8Array} bytes
 */
function decompressGzip(bytes) {
    if (typeof DecompressionStream != "function") {
        throw new Error(
            "Gzip-compressed URL data requires DecompressionStream support."
        );
    }

    // A byte-array Response body would copy the compressed payload.
    const stream = new ReadableStream({
        start(controller) {
            controller.enqueue(bytes);
            controller.close();
        },
    }).pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).arrayBuffer();
}

/**
 * @param {string} url
 * @param {string} type
 * @param {AbortSignal} signal
 * @param {DownloadActivity} [activity]
 * @param {Response} [response]
 */
async function loadResponse(url, type, signal, activity, response) {
    const startedAt = activity ? performance.now() : 0;
    try {
        response ??= await fetch(url, { signal });
        if (!response.ok)
            throw new Error(`${response.status} ${response.statusText}`);
    } catch (cause) {
        throw Object.assign(
            new Error(`Could not load data: ${url}. Reason: ${cause.message}`, {
                cause,
            }),
            { errorPhase: "request" }
        );
    }

    const gzipHint =
        hasGzipExtension(url) ||
        isGzipMimeType(response.headers.get("content-type")) ||
        hasGzipContentEncoding(response.headers.get("content-encoding"));

    // Response.json() would parse the body before we can display Processing.
    const parseJson = activity && !gzipHint && type === "json";
    const bodyType = gzipHint ? "arrayBuffer" : parseJson ? "text" : type;
    const content = activity
        ? await readDownload(
              response,
              startedAt,
              signal,
              activity.report,
              (body) => readResponseUsingType(body, bodyType)
          )
        : await readResponseUsingType(response, bodyType);

    if (activity) await activity.beginProcessing();

    if (!gzipHint) return parseJson ? JSON.parse(content) : content;

    const bytes = new Uint8Array(content);
    const buffer = hasGzipMagic(bytes) ? await decompressGzip(bytes) : content;
    return type == "arrayBuffer" ? buffer : textDecoder.decode(buffer);
}

/**
 * @param {Response} response
 * @param {string} type
 */
function readResponseUsingType(response, type) {
    // @ts-ignore
    return typeof response[type] == "function"
        ? // @ts-ignore
          response[type]()
        : response.text();
}
