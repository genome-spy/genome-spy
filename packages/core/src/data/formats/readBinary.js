import { getReader } from "./builtInReader.js";

/**
 * Decode one in-memory payload for DataSource.stageResult(). Copy the addressed
 * bytes before the first await so the producer can reuse its buffer immediately.
 * All blocks share the file identity and any schema supplied by the reader.
 *
 * @param {ArrayBuffer | ArrayBufferView} data
 * @param {import("../../spec/data.js").BinaryDataFormat} format
 * @returns {Promise<import("../sources/sourcePublication.js").FileResult>}
 */
export async function readBinaryData(data, format) {
    const type = format?.type;

    if (type !== "arrow" && type !== "parquet") {
        throw new Error("Unsupported binary data format: " + String(type));
    }

    const reader = getReader(type, format.parse);
    if (!reader) {
        throw new Error("Data format is not registered: " + type);
    }

    /** @type {import("../../types/flowBatch.js").FileBatch} */
    const file = { type: "file" };
    const decoded = await reader.readColumns(
        toUint8Array(data).slice().buffer,
        file
    );
    const blocks = Array.isArray(decoded) ? decoded : [decoded];
    return { files: blocks.map((block) => ({ file, block })) };
}

/**
 * @param {ArrayBuffer | ArrayBufferView} data
 */
function toUint8Array(data) {
    if (ArrayBuffer.isView(data)) {
        return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    } else if (data instanceof ArrayBuffer) {
        return new Uint8Array(data);
    } else {
        throw new TypeError(
            "Binary data must be an ArrayBuffer or ArrayBufferView."
        );
    }
}
