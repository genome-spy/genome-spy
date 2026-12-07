import { POINT_SERIES_SHARING_MIN_COUNT } from "./webGpuMarkAdapter.js";

/** @typedef {import("@genome-spy/webgpu-renderer").SharedSeriesInput} Source */
/** @typedef {import("@genome-spy/webgpu-renderer").SharedSeriesColumn} Column */
/** @typedef {{ columns: Map<Source, Column>, release: () => void }} Group */

/** @param {import("@genome-spy/webgpu-renderer").SeriesData} data @returns {data is Source} */
function isScalarArray(data) {
    return (
        data instanceof Float32Array ||
        data instanceof Uint32Array ||
        data instanceof Uint16Array ||
        data instanceof Uint8Array
    );
}

/**
 * Borrow a buffer from a retained mark or pack a new one for this mark.
 * @param {import("@genome-spy/webgpu-renderer").Renderer} renderer
 * @param {any} config
 * @param {Record<string, import("@genome-spy/webgpu-renderer").SeriesData>} series
 * @param {Iterable<{seriesGroup?: Group}>} marks
 * @returns {Group | undefined}
 */
export function preparePackedSeries(renderer, config, series, marks) {
    if (
        config.shape !== "circle" ||
        config.count < POINT_SERIES_SHARING_MIN_COUNT ||
        config.placementIndex ||
        typeof renderer.createSharedSeries !== "function"
    )
        return;

    const arrays = [...new Set(Object.values(series))];
    if (
        !arrays.length ||
        !arrays.every(isScalarArray) ||
        arrays.some((array) => array.length !== config.count)
    )
        return;

    for (const { seriesGroup: group } of marks) {
        if (group && arrays.every((array) => group.columns.has(array)))
            return group;
    }

    const packed = renderer.createSharedSeries(
        Object.fromEntries(arrays.map((array, i) => [i, array]))
    );
    if (packed) {
        return {
            columns: new Map(
                arrays.map((array, i) => [array, packed.column(String(i))])
            ),
            release: packed.release,
        };
    }
}

/** @param {any} config @param {Group | undefined} group */
export function bindPackedSeries(config, group) {
    if (!group) return config;

    /** @param {any} channel @returns {any} */
    const bind = (channel) => {
        const data = group.columns.get(channel?.data);
        const conditions = channel?.conditions?.map(
            (/** @type {any} */ condition) =>
                condition.channel
                    ? { ...condition, channel: bind(condition.channel) }
                    : condition
        );
        return data || conditions
            ? { ...channel, data: data ?? channel.data, conditions }
            : channel;
    };
    /** @param {Record<string, any>} entries */
    const bindEntries = (entries) =>
        Object.fromEntries(
            Object.entries(entries).map(([name, channel]) => [
                name,
                bind(channel),
            ])
        );
    return {
        ...config,
        channels: bindEntries(config.channels),
        ...(config.inputs && { inputs: bindEntries(config.inputs) }),
    };
}
