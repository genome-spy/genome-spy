import { registerReader } from "./builtInReader.js";

/**
 * Load an Apache Arrow IPC file or stream as plain row objects.
 *
 * @param {ArrayBuffer | Uint8Array | Uint8Array[]} data Arrow IPC binary data.
 * @returns {Promise<Record<string, any>[]>}
 */
export default async function arrow(data) {
    const { readArrow } = await import("./arrowRead.js");
    return readArrow(data);
}

arrow.responseType = "arrayBuffer";

/** @param {ArrayBuffer} buffer */
arrow.readColumns = async (buffer) => {
    const { readArrowColumns } = await import("./arrowRead.js");
    return readArrowColumns(buffer);
};

registerReader("arrow", arrow);
