import { formats, read } from "vega-loader";
import {
    hasGzipExtension,
    isCsvDataFormat,
    isGzipMimeType,
    responseType,
    toVegaLoaderFormat,
} from "./dataUtils.js";
import { readDownload } from "./downloadProgress.js";
import { readDelimitedColumns } from "../formats/delimitedRead.js";
import { isBuiltInReader } from "../formats/builtInReader.js";
import {
    createDescriptorFieldAttacher,
    loadUrlDescriptorOrSkip,
} from "./urlDescriptor.js";

/** @typedef {import("../columnar/block.js").Block} Block */
/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("./urlSource.js").ProjectedUrlRead} ProjectedUrlRead */
/** @typedef {{readColumns?: (content: ArrayBuffer, file: FileBatch, fields?: readonly string[]) => Promise<Block | Block[]>, readProjectedUrl?: (request: ProjectedUrlRead) => Promise<Block | Block[]>}} ColumnarFormat */
/** @typedef {{file: import("../../types/flowBatch.js").FileBatch, blocks: Block[]} | {file: import("../../types/flowBatch.js").FileBatch, chunks: readonly (readonly import("../dataReadout.js").Datum[])[]}} ParsedFile */
/** @typedef {NonNullable<import("../../types/embedApi.js").DataLoadingEntry["activity"]>} Activity */
/** @typedef {{report: (activity: Activity) => void, beginProcessing: () => Promise<void>}} DownloadActivity */

const textDecoder = new TextDecoder();

/** @typedef {{type:"url",descriptors:(import("./urlDescriptor.js").UrlDescriptor & {sourceUrl?:string})[],format:import("../../spec/data.js").DataFormat,projection?:readonly string[],columnar:boolean}} UrlRequest */

/**
 * @param {UrlRequest} request
 * @param {AbortSignal} signal
 * @param {DownloadActivity} progress
 * @returns {Promise<import("./sourcePublication.js").SourceFile[]>}
 */
export async function readUrlFiles(
    { descriptors, format, projection, columnar },
    signal,
    progress
) {
    const { report } = progress;
    /** @type {Promise<void>} */
    let processing;
    const beginProcessing = () => (processing ??= progress.beginProcessing());
    const type = responseType(format.type);

    const reader = /** @type {ColumnarFormat | undefined} */ (
        formats(format.type)
    );
    const builtInDelimited =
        isCsvDataFormat(format) && isBuiltInReader(format.type);
    /** @type {((content: any, file: FileBatch, projection?: readonly string[]) => Block | Promise<Block | Block[]>) | undefined} */
    let readColumns;
    const binary = type === "arrayBuffer" && !format.parse;
    if (columnar) {
        if (type === "text" && builtInDelimited) {
            readColumns = (/** @type {string} */ content) =>
                readDelimitedColumns(content, toVegaLoaderFormat(format));
        } else if (binary) {
            readColumns = reader?.readColumns;
        }
    }
    const readProjectedUrl = projection && reader.readProjectedUrl;

    const activity =
        descriptors.length === 1 ? { report, beginProcessing } : undefined;

    /**
     * @param {UrlRequest["descriptors"][number]} descriptor
     * @returns {Promise<ParsedFile | undefined>}
     */
    const loadFile = async (descriptor) => {
        const file = {
            type: /** @type {const} */ ("file"),
            url: descriptor.url,
        };
        const label = descriptor.sourceUrl
            ? { ...file, url: descriptor.sourceUrl }
            : file;
        const readRanges =
            descriptor.onLoadError !== "skip" && readProjectedUrl;
        /** @param {Response} [response] */
        const download = async (response) => {
            const content = await loadResponse(
                file.url,
                type,
                signal,
                activity,
                response
            );
            if (readRanges) await beginProcessing();
            return content;
        };
        const content = readRanges
            ? undefined
            : await loadUrlDescriptorOrSkip(descriptor, download, signal);
        if (signal.aborted || (!readRanges && content === undefined)) return;

        try {
            if (!readRanges) await beginProcessing();
            if (readColumns) {
                const data = readRanges
                    ? await readRanges({
                          file,
                          fields: projection,
                          signal,
                          download,
                      })
                    : await readColumns(content, file, projection);
                // Sparse range reads have no meaningful download percentage.
                if (readRanges) await beginProcessing();
                return {
                    file: label,
                    blocks: Array.isArray(data) ? data : [data],
                };
            }

            /** @type {any[]} */
            const data = await read(content, toVegaLoaderFormat(format));
            if (signal.aborted) return;

            if (descriptor.fields) {
                const attach = createDescriptorFieldAttacher(descriptor.fields);
                for (const row of data) attach(row);
            }
            return { file: label, chunks: [data] };
        } catch (e) {
            if (signal.aborted) return;
            if (e.errorPhase === "request") throw e;
            throw new Error(`Cannot parse: ${descriptor.url}: ${e.message}`, {
                cause: e,
            });
        }
    };

    const files = await Promise.all(descriptors.map(loadFile));
    if (signal.aborted) return;

    /** @type {import("./sourcePublication.js").SourceFile[]} */
    const result = [];
    for (const batch of files) {
        if (!batch) continue;
        if ("blocks" in batch) {
            for (const block of batch.blocks)
                result.push({ file: batch.file, block });
        } else result.push(batch);
    }
    return result;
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
export async function loadResponse(url, type, signal, activity, response) {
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
