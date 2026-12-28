import { registerReader } from "./builtInReader.js";

/**
 * Load an Apache Arrow IPC file or stream as plain row objects.
 *
 * @param {ArrayBuffer | Uint8Array | Uint8Array[]} data Arrow IPC binary data.
 * @param {{file?:import("../../types/flowBatch.js").FileBatch}} [format]
 * @returns {Promise<Record<string, any>[]>}
 */
export default async function arrow(data, format) {
    const { readArrow } = await import("./arrowRead.js");
    return readArrow(data, format?.file);
}

arrow.responseType = "arrayBuffer";

/** @param {ArrayBuffer} buffer @param {import("../../types/flowBatch.js").FileBatch} [file] */
arrow.readColumns = async (buffer, file) => {
    const { readArrowColumns } = await import("./arrowRead.js");
    return readArrowColumns(buffer, file);
};

registerReader("arrow", arrow);
