import { POINT_SERIES_SHARING_MIN_COUNT } from "./webGpuMarkAdapter.js";

/** @typedef {import("@genome-spy/webgpu-renderer").SharedSeriesInput} Source */
/** @typedef {import("@genome-spy/webgpu-renderer").SharedSeriesColumn} Column */
/** @typedef {{ columns: Map<Source, Column>, release: () => void, users: number }} Group */

/** @param {import("@genome-spy/webgpu-renderer").SeriesData} data @returns {data is Source} */
function isScalarArray(data) {
    return (
        data instanceof Float32Array ||
        data instanceof Uint32Array ||
        data instanceof Uint16Array ||
        data instanceof Uint8Array
    );
}

/** Renderer-local lookup for immutable buffers covering every series of a mark. */
export default class WebGpuSharedSeries {
    /** @type {Set<Group>} */
    #groups = new Set();

    /**
     * @param {import("@genome-spy/webgpu-renderer").Renderer} renderer
     * @param {any} config
     * @param {Record<string, import("@genome-spy/webgpu-renderer").SeriesData>} series
     */
    prepare(renderer, config, series) {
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

        for (const group of this.#groups) {
            if (arrays.every((array) => group.columns.has(array))) return group;
        }

        const packed = renderer.createSharedSeries(
            Object.fromEntries(arrays.map((array, i) => [String(i), array]))
        );
        if (!packed) return;
        const group = {
            columns: new Map(
                arrays.map((array, i) => [array, packed.column(String(i))])
            ),
            release: packed.release,
            users: 0,
        };
        this.#groups.add(group);
        return group;
    }

    /** @param {Group | undefined} group */
    release(group) {
        if (group) group.users--;
        this.discardUnused(group);
    }

    /** @param {Group | undefined} group */
    discardUnused(group) {
        if (group?.users === 0 && this.#groups.delete(group)) group.release();
    }

    clear() {
        for (const group of this.#groups) group.release();
        this.#groups.clear();
    }
}

/** @param {any} config @param {Group | undefined} group */
export function bindPackedSeries(config, group) {
    if (!group) return config;

    /** @param {any} channel @returns {any} */
    const bind = (channel) => {
        if (!channel) return channel;
        const data = group.columns.get(channel.data);
        if (!data && !channel.conditions) return channel;
        return {
            ...channel,
            ...(data && { data }),
            ...(channel.conditions && {
                conditions: channel.conditions.map(
                    (/** @type {any} */ condition) =>
                        condition.channel
                            ? { ...condition, channel: bind(condition.channel) }
                            : condition
                ),
            }),
        };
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
