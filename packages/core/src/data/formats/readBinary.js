import { formats } from "vega-loader";
import { isBuiltInReader } from "./builtInReader.js";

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

    const reader = formats(type);
    if (!reader) {
        throw new Error("Data format is not registered: " + type);
    }

    const bytes = toUint8Array(data);
    if (reader.readColumns) {
        // Decoded columns can reference the input buffer. Copy only the bytes
        // addressed by the caller so the published dataset owns its storage.
        /** @type {import("../../types/flowBatch.js").FileBatch} */
        const file = { type: "file" };
        const buffer = bytes.slice().buffer;
        const blocks = await (isBuiltInReader(type)
            ? reader.readColumns(buffer, file)
            : reader.readColumns(buffer));
        return { file, blocks: Array.isArray(blocks) ? blocks : [blocks] };
    }

    const rows = await reader(bytes, format);

    if (!Array.isArray(rows)) {
        throw new Error(`The ${type} data reader did not return an array.`);
    }

    return { rows };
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
