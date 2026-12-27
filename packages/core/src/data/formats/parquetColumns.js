import {
    parquetMetadata,
    parquetMetadataAsync,
    parquetRead,
    parquetSchema,
} from "hyparquet";
import { markDenseColumn } from "../columnar/fields.js";
import { hasGzipExtension, isGzipMimeType } from "../sources/dataUtils.js";
import projectHeader from "./projectHeader.js";

/**
 * Assemble the decoder's top-level chunks in file order. A chunk spanning the
 * whole file can be published as-is, including any typed array storage.
 * @param {import("hyparquet").AsyncBuffer} file
 * @param {import("../../types/flowBatch.js").FileBatch} [batch]
 * @param {import("../sources/urlFiles.js").FileProjection} [projection]
 * @returns {Promise<import("../columnar/table.js").Block>}
 */
export async function readParquetColumns(file, batch, projection) {
    const metadata =
        file instanceof ArrayBuffer
            ? parquetMetadata(file)
            : await parquetMetadataAsync(file);
    const length = Number(metadata.num_rows);
    const fields = parquetSchema(metadata).children.map(
        ({ element }) => element.name
    );
    if (batch) batch.fieldNames = fields;
    let selected = fields;
    if (projection) {
        if ("required" in projection) {
            const names = new Set(fields);
            projectHeader(names, projection);
            if (names.size < fields.length) selected = Array.from(names);
        } else if (projection.every((name) => fields.includes(name))) {
            // Preserve the requested order of explicit projections.
            selected = [...projection];
        }
    }
    /** @type {Record<string, import("../columnar/table.js").Column>} */
    const columns = Object.create(null);
    if (!length || !selected.length) return { length, columns };
    /** @type {Record<string, {values: import("hyparquet").DecodedArray, written: number}>} */
    const chunks = Object.create(null);

    await parquetRead({
        file,
        metadata,
        columns: selected === fields ? undefined : selected,
        onChunk({ columnName, columnData, rowStart }) {
            const field = (chunks[columnName] ??= {
                values:
                    columnData.length === length
                        ? columnData
                        : new Array(length),
                written: 0,
            });
            if (field.values !== columnData) {
                for (let i = 0; i < columnData.length; i++) {
                    field.values[rowStart + i] = columnData[i];
                }
            }
            field.written += columnData.length;
        },
    });

    for (const name of selected) {
        const field = chunks[name];
        if (field?.written !== length) {
            throw new Error(`Incomplete Parquet column "${name}".`);
        }
        markDenseColumn(field.values);
        columns[name] = field.values;
    }
    return { length, columns };
}

/** @param {import("../sources/urlSource.js").ProjectedUrlRead} request */
export async function readProjectedParquetUrl({
    file,
    fields,
    signal,
    download,
}) {
    const { url } = file;
    /** @param {Response} [response] */
    const readFull = async (response) =>
        readParquetColumns(await download(response), file, fields);

    if (hasGzipExtension(url) || /^(?:blob|data):/i.test(url))
        return readFull();

    // A discarded response body may already be errored.
    const discard = (/** @type {Response} */ response) =>
        response?.body
            ?.cancel()
            .catch(/** @returns {undefined} */ () => undefined);
    const request = async (/** @type {string} */ range) => {
        const response = await fetch(url, {
            signal,
            headers: { Range: "bytes=" + range },
        }).catch(/** @returns {undefined} */ () => undefined);
        signal.throwIfAborted();
        return response;
    };

    // Reuse the full response if the server ignores the one-byte probe.
    const probe = await request("0-0");
    if (probe?.status === 200) return readFull(probe);

    const byteLength = Number(
        probe?.headers.get("content-range")?.match(/^bytes 0-0\/(\d+)$/)?.[1]
    );
    const encoding = probe?.headers.get("content-encoding");
    let etag = probe?.headers.get("etag");
    await discard(probe);
    signal.throwIfAborted();
    if (
        probe?.status !== 206 ||
        !Number.isSafeInteger(byteLength) ||
        byteLength < 8 ||
        isGzipMimeType(probe.headers.get("content-type")) ||
        (encoding && encoding !== "identity")
    )
        return readFull();

    const retryFull = new Error("Unusable Parquet range response.");
    /** @type {Response | null | undefined} */
    let fallbackResponse;
    /** @type {{start: number, bytes: ArrayBuffer} | undefined} */
    let footer;
    /** @type {import("hyparquet").AsyncBuffer} */
    const input = {
        byteLength,
        async slice(start, end = byteLength) {
            if (fallbackResponse !== undefined) throw retryFull;
            signal.throwIfAborted();
            if (footer && start >= footer.start && end <= byteLength)
                return footer.bytes.slice(
                    start - footer.start,
                    end - footer.start
                );

            const prefixEnd = footer && end > footer.start ? footer.start : end;
            const range = `${start}-${prefixEnd - 1}`;
            const response = await request(range);
            const rangeEtag = response?.headers.get("etag");
            if (
                response?.status === 206 &&
                (!etag || !rangeEtag || rangeEtag === etag) &&
                response.headers.get("content-range") ===
                    `bytes ${range}/${byteLength}`
            ) {
                etag ||= rangeEtag;
                const bytes = await response
                    .arrayBuffer()
                    .catch(/** @returns {undefined} */ () => undefined);
                if (bytes?.byteLength === prefixEnd - start) {
                    if (fallbackResponse !== undefined) throw retryFull;
                    if (footer && prefixEnd < end) {
                        const combined = new Uint8Array(end - start);
                        combined.set(new Uint8Array(bytes));
                        combined.set(
                            new Uint8Array(footer.bytes, 0, end - prefixEnd),
                            bytes.byteLength
                        );
                        return combined.buffer;
                    }
                    if (!footer && end === byteLength)
                        footer = { start, bytes };
                    return bytes;
                }
            }
            if (fallbackResponse === undefined)
                fallbackResponse = response?.status === 200 ? response : null;
            if (response !== fallbackResponse) await discard(response);
            throw retryFull;
        },
    };

    try {
        return await readParquetColumns(input, file, fields);
    } catch (error) {
        if (fallbackResponse === undefined) throw error;
        signal.throwIfAborted();
        // Restart with one complete representation, including its own footer.
        return readFull(fallbackResponse ?? undefined);
    }
}
