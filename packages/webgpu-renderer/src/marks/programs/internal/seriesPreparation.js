import {
    buildPackedSeriesLayout,
    inferSeriesCount,
    inferSeriesFormat,
    packSeries,
} from "./packedSeriesLayout.js";

/**
 * @typedef {import("./packedSeriesLayout.js").SeriesField} SeriesField
 * @typedef {import("./packedSeriesLayout.js").SeriesArrays} SeriesArrays
 */

const marker = Object.freeze({});
const packetKind = "webgpu-series-v1";

/**
 * @param {ReturnType<typeof prepareSeries>} packet
 * @param {string} layoutKey
 * @param {number} fieldCount
 */
export function matchesLayout(packet, layoutKey, fieldCount) {
    return (
        packet?.kind === packetKind &&
        packet.layoutKey === layoutKey &&
        Array.isArray(packet.format) &&
        packet.format.length === fieldCount
    );
}

/** Mark a channel whose data will be supplied by prepareSeries. */
export function series() {
    return marker;
}

/**
 * @param {SeriesField[]} fields
 * @param {SeriesArrays} inputs
 * @param {number} [count]
 */
export function prepareSeries(fields, inputs, count) {
    /** @type {SeriesArrays} */
    const arrays = Object.create(null);
    if (!Array.isArray(fields) || !fields.length)
        throw new Error("Expected a series layout.");
    for (const { key, name } of fields) {
        if (!Object.hasOwn(inputs, key))
            throw new Error(`Missing series "${key}".`);
        arrays[name] = inputs[key];
    }
    if (Object.keys(inputs).length !== fields.length)
        throw new Error("Unexpected series input.");

    const format = inferSeriesFormat(fields, arrays);
    const layout = buildPackedSeriesLayout(fields, format);
    const rows = count ?? inferSeriesCount(layout, arrays);
    const packed = packSeries(layout, arrays, rows);
    return {
        kind: packetKind,
        layoutKey: JSON.stringify(fields),
        format,
        ...packed,
        transferables: [packed.words.buffer],
    };
}
