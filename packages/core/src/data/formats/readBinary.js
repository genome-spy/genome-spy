import { getReader } from "./builtInReader.js";

/**
 * Reads an in-memory binary dataset through a registered format reader.
 *
 * @param {ArrayBuffer | ArrayBufferView} data
 * @param {{ type: "arrow" | "parquet" }} format
 * @returns {Promise<import("../namedDataScope.js").NamedDatasetInput>}
 */
export async function readBinaryData(data, format) {
    const type = format?.type;

    if (type !== "arrow" && type !== "parquet") {
        throw new Error("Unsupported binary data format: " + String(type));
    }

    const reader = getReader(type);
    if (!reader) {
        throw new Error("Data format is not registered: " + type);
    }

    /** @type {import("../../types/flowBatch.js").FileBatch} */
    const file = { type: "file" };
    // Columns may borrow storage, so own just the addressed bytes.
    const blocks = await reader.readColumns(
        toUint8Array(data).slice().buffer,
        file
    );
    return { file, blocks: Array.isArray(blocks) ? blocks : [blocks] };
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
