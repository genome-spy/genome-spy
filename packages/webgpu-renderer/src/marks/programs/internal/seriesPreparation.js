import {
    buildPackedSeriesLayout,
    inferSeriesCount,
    inferSeriesFormat,
    packSeries,
} from "./packedSeriesLayout.js";

/**
 * @typedef {import("./packedSeriesLayout.js").SeriesField & {key:string}} InputField
 * @typedef {import("./packedSeriesLayout.js").SeriesArrays} SeriesArrays
 */

const marker = Object.freeze({});

/** Mark a channel whose data will be supplied by prepareSeries. */
export function series() {
    return marker;
}

/**
 * @param {InputField[]} fields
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
        const data = inputs[key];
        if (
            !ArrayBuffer.isView(data) ||
            (data.buffer instanceof ArrayBuffer && data.buffer.detached)
        )
            throw new Error(`Expected a live typed array for "${key}".`);
        // Reject impossible prefixes before allocating the staging buffer.
        if (count > data.length)
            throw new Error(`Series "${key}" length is less than count.`);
        arrays[name] = data;
    }
    if (Object.keys(inputs).length !== fields.length)
        throw new Error("Unexpected series input.");

    const format = inferSeriesFormat(fields, arrays);
    const layout = buildPackedSeriesLayout(fields, format);
    const rows = count ?? inferSeriesCount(layout, arrays);
    if (!Number.isSafeInteger(rows) || rows < 0)
        throw new Error("Invalid series count.");
    const packed = packSeries(layout, arrays, rows);
    return {
        kind: "webgpu-series-v1",
        layoutKey: JSON.stringify(fields),
        format,
        ...packed,
        transferables: [packed.words.buffer],
    };
}
