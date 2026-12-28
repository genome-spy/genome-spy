import { formats } from "vega-loader";
import {
    hasGzipExtension,
    isCsvDataFormat,
    isGzipMimeType,
    responseType,
    toVegaLoaderFormat,
} from "./dataUtils.js";
import { readDownload } from "./downloadProgress.js";
import { readDelimitedColumns } from "../formats/delimitedRead.js";
import { isBuiltInReader, readFileRows } from "../formats/builtInReader.js";
import {
    attachDescriptorFieldsToData,
    loadUrlDescriptorOrSkip,
} from "./urlDescriptor.js";

/** @typedef {import("../columnar/table.js").Block} Block */
/** @typedef {import("../../types/flowBatch.js").FileBatch} FileBatch */
/** @typedef {import("./urlSource.js").ProjectedUrlRead} ProjectedUrlRead */
/** @typedef {readonly string[] | import("../columnar/operator.js").HeaderProjection} FileProjection */
/** @typedef {{readColumns?: (content: ArrayBuffer, file: FileBatch, fields?: FileProjection) => Promise<Block | Block[]>, readProjectedUrl?: (request: ProjectedUrlRead) => Promise<Block | Block[]>}} ColumnarFormat */
/** @typedef {import("./sourcePublication.js").SourceFile} SourceFile */
/** @typedef {NonNullable<import("../../types/embedApi.js").DataLoadingEntry["activity"]>} Activity */
/** @typedef {{report: (activity: Activity) => void, beginProcessing: () => Promise<void>}} DownloadActivity */

const textDecoder = new TextDecoder();

/** @typedef {{type:"url",descriptors:(import("./urlDescriptor.js").UrlDescriptor & {sourceUrl?:string})[],format:import("../../spec/data.js").DataFormat,projection?:readonly string[],headerProjection?:import("../columnar/operator.js").HeaderProjection,columnar:boolean}} UrlRequest */

/**
 * @param {UrlRequest} request
 * @param {AbortSignal} signal
 * @param {DownloadActivity} progress
 * @returns {Promise<SourceFile[]>}
 */
export async function readUrlFiles(
    { descriptors, format, projection, headerProjection, columnar },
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
    const builtIn = isBuiltInReader(format.type);
    /** @type {((content: any, file: FileBatch, projection?: FileProjection) => Block | Promise<Block | Block[]>) | undefined} */
    let readColumns;
    const binary = type === "arrayBuffer" && !format.parse;
    if (columnar) {
        if (type === "text" && builtIn && isCsvDataFormat(format)) {
            const options = toVegaLoaderFormat(format);
            readColumns = (content, file) =>
                readDelimitedColumns(content, options, headerProjection, file);
        } else if (binary) {
            readColumns = reader?.readColumns;
        }
    }
    // Only explicit requests use ranges. A probe per small cohort file can
    // double the number of requests without saving any transfer.
    const fields =
        projection ??
        (builtIn && format.type === "parquet" ? headerProjection : undefined);
    const readProjectedUrl = projection && reader.readProjectedUrl;

    const activity =
        descriptors.length === 1 ? { report, beginProcessing } : undefined;

    /**
     * @param {UrlRequest["descriptors"][number]} descriptor
     * @returns {Promise<SourceFile[]>}
     */
    const loadFile = async (descriptor) => {
        /** @type {FileBatch & {url:string}} */
        const file = {
            type: /** @type {const} */ ("file"),
            url: descriptor.url,
        };
        // Readers add fieldNames during decoding. Relabel only after the read.
        const label = () =>
            descriptor.sourceUrl === undefined
                ? file
                : { ...file, url: descriptor.sourceUrl };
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
        if (signal.aborted || (!readRanges && content === undefined)) return [];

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
                    : await readColumns(content, file, fields);
                // Sparse range reads have no meaningful download percentage.
                if (readRanges) await beginProcessing();
                const blocks = Array.isArray(data) ? data : [data];
                const batch = label();
                return blocks.map((block) => ({ file: batch, block }));
            }

            /** @type {any[]} */
            const data = await readFileRows(
                content,
                toVegaLoaderFormat(format),
                file
            );
            if (signal.aborted) return [];
            if (file.fieldNames && descriptor.fields)
                file.fieldNames = [
                    ...file.fieldNames,
                    ...Object.keys(descriptor.fields),
                ];
            return [
                {
                    file: label(),
                    chunks: [
                        attachDescriptorFieldsToData(data, descriptor.fields),
                    ],
                },
            ];
        } catch (e) {
            if (signal.aborted) return [];
            if (e.errorPhase === "request") throw e;
            throw new Error(`Cannot parse: ${descriptor.url}: ${e.message}`, {
                cause: e,
            });
        }
    };

    return (await Promise.all(descriptors.map(loadFile))).flat();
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
