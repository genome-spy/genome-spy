import { hasGzipExtension, isGzipMimeType, responseType } from "./dataUtils.js";
import { readDownload } from "./downloadProgress.js";
import { attachDescriptorColumns } from "./descriptorField.js";
import {
    getReader,
    extendFieldNames,
    readFileRows,
} from "../formats/builtInReader.js";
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

    const reader = getReader(format.type, format.parse);
    const readColumns = columnar && reader.readColumns;

    // Only explicit requests use ranges. A probe per small cohort file can
    // double the number of requests without saving any transfer.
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
            type: "file",
            url: descriptor.url,
        };
        const attached = descriptor.fields;
        // Decoders can supply a schema even when the file has no records.
        function label() {
            if (attached && file.fieldNames) {
                file.fieldNames = extendFieldNames(
                    file.fieldNames,
                    Object.keys(attached)
                );
            }
            return descriptor.sourceUrl === undefined
                ? file
                : { ...file, url: descriptor.sourceUrl };
        }

        const readRanges =
            !attached && descriptor.onLoadError !== "skip" && readProjectedUrl;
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
            if (!reader.readTable && !readColumns) {
                const data = await readFileRows(content, format, file);
                if (signal.aborted) return [];
                const rows = attachDescriptorFieldsToData(data, attached);
                return [{ file: label(), chunks: [rows] }];
            }

            // Labels supply missing fields, but a same-named input must still
            // be read so that a projection cannot hide conflicting values.
            let header = headerProjection;
            if (attached && (projection || header)) {
                const names = new Set(Object.keys(attached));
                const explicit = projection && new Set(projection);
                header = {
                    ...header,
                    required: (explicit ?? header.required).difference(names),
                    retained: (explicit ?? header.retained).union(names),
                };
            }

            /** @type {Block | Block[]} */
            let data;
            if (reader.readTable) {
                data = await reader.readTable(content, format, header, file);
            } else if (readRanges) {
                data = await readRanges({
                    file,
                    fields: projection,
                    signal,
                    download,
                });
                // Sparse range reads have no meaningful download percentage.
                await beginProcessing();
            } else {
                data = await readColumns(content, file, header ?? projection);
            }
            if (signal.aborted) return [];

            const blocks = Array.isArray(data) ? data : [data];
            const batch = label();
            return blocks.map((block) => ({
                file: batch,
                block: attachDescriptorColumns(block, attached),
            }));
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
 * @param {AbortSignal} [signal]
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
