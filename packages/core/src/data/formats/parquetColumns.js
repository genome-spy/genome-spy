import {
    parquetMetadata,
    parquetMetadataAsync,
    parquetRead,
    parquetSchema,
} from "hyparquet";
import { markDenseColumn } from "../columnar/fields.js";
import { hasGzipExtension, isGzipMimeType } from "../sources/dataUtils.js";

/**
 * Assemble the decoder's top-level chunks in file order. A chunk spanning the
 * whole file can be published as-is, including any typed array storage.
 * @param {import("hyparquet").AsyncBuffer} file
 * @param {import("../../types/flowBatch.js").FileBatch} [batch]
 * @param {readonly string[]} [projection]
 * @returns {Promise<import("../columnar/block.js").Block>}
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
    // Keep Project's normal field diagnostics if a requested root is absent.
    const selected = projection?.every((name) => fields.includes(name))
        ? [...projection]
        : fields;
    /** @type {Record<string, import("../columnar/block.js").Column>} */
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
    const input = await openParquetUrl(file.url, signal, download);
    return readParquetColumns(input, file, fields);
}

/**
 * Probe with a one-byte GET and reuse the full response if the server ignores Range.
 * @param {string} url
 * @param {AbortSignal} signal
 * @param {import("../sources/urlSource.js").ProjectedUrlRead["download"]} download
 * @returns {Promise<import("hyparquet").AsyncBuffer>}
 */
async function openParquetUrl(url, signal, download) {
    if (hasGzipExtension(url) || /^(?:blob|data):/i.test(url))
        return download();

    const request = async (/** @type {string} */ range) => {
        const response = await fetch(url, {
            signal,
            headers: { Range: "bytes=" + range },
        }).catch(/** @returns {undefined} */ () => undefined);
        signal.throwIfAborted();
        return response;
    };
    const probe = await request("0-0");
    if (probe?.status === 200) return download(probe);

    const byteLength = Number(
        probe?.headers.get("content-range")?.match(/^bytes 0-0\/(\d+)$/)?.[1]
    );
    const encoding = probe?.headers.get("content-encoding");
    await probe?.body?.cancel();
    if (
        probe?.status !== 206 ||
        !Number.isSafeInteger(byteLength) ||
        byteLength < 8 ||
        isGzipMimeType(probe.headers.get("content-type")) ||
        (encoding && encoding !== "identity")
    )
        return download();

    /** @type {Promise<ArrayBuffer> | undefined} */
    let full;
    return {
        byteLength,
        async slice(start, end = byteLength) {
            if (!full) {
                const range = `${start}-${end - 1}`;
                const response = await request(range);
                if (
                    response?.status === 206 &&
                    response.headers.get("content-range") ===
                        `bytes ${range}/${byteLength}`
                ) {
                    const bytes = await response
                        .arrayBuffer()
                        .catch(/** @returns {undefined} */ () => undefined);
                    if (bytes?.byteLength === end - start) return bytes;
                } else if (response?.status === 200 && !full) {
                    full = download(response);
                } else {
                    await response?.body?.cancel();
                }
                signal.throwIfAborted();
                full ??= download();
            }
            return (await full).slice(start, end);
        },
    };
}
