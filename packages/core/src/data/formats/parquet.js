import { registerReader } from "./builtInReader.js";

/*
 * Adapted from: https://github.com/vega/vega-loader-parquet/blob/main/src/index.js
 */

/**
 * Load a data set in Apache Parquet format for use in Vega.
 * @param {ArrayBuffer|Uint8Array} data Parquet binary data.
 * @returns {Promise<Record<string,any>[]>} A promise that resolves to an array of data objects representing
 *  rows of a data table.
 */
export default async function parquet(data) {
    const { parquetReadObjects } = await import("./parquetRead.js");
    const buffer = data instanceof Uint8Array ? getExactBuffer(data) : data;

    return parquetReadObjects(buffer);
}

/**
 * Returns an ArrayBuffer containing exactly the bytes addressed by the view.
 *
 * @param {Uint8Array} data
 * @returns {ArrayBuffer}
 */
function getExactBuffer(data) {
    if (
        data.buffer instanceof ArrayBuffer &&
        data.byteOffset === 0 &&
        data.byteLength === data.buffer.byteLength
    ) {
        return data.buffer;
    } else {
        const copy = new Uint8Array(data.byteLength);
        copy.set(data);
        return copy.buffer;
    }
}

parquet.responseType = "arrayBuffer";

/**
 * @param {ArrayBuffer} buffer
 * @param {import("../../types/flowBatch.js").FileBatch} [batch]
 * @param {import("../sources/urlFiles.js").FileProjection} [projection]
 */
parquet.readColumns = async (buffer, batch, projection) => {
    const { readParquetColumns } = await import("./parquetColumns.js");
    return readParquetColumns(buffer, batch, projection);
};

/** @param {import("../sources/urlSource.js").ProjectedUrlRead} request */
parquet.readProjectedUrl = async (request) => {
    const { readProjectedParquetUrl } = await import("./parquetColumns.js");
    return readProjectedParquetUrl(request);
};

registerReader("parquet", parquet);
