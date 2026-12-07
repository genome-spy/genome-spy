import { isShareableCategorySeries } from "./webGpuMarkAdapter.js";
import {
    POINT_SERIES_SHARING_MIN_COUNT,
    prepareCoordinate,
} from "./webGpuMarkData.js";

/** @typedef {import("@genome-spy/webgpu-renderer").Float32SeriesSource} Coordinate */
/** @typedef {import("@genome-spy/webgpu-renderer").SharedSeriesInput} Source */
/** @typedef {import("@genome-spy/webgpu-renderer").SharedSeries<string>} Handle */
/** @typedef {{ key: string, handle: Handle, users: number }} Group */
/** @typedef {{ config: any, group?: Group, shape?: string }} SharedSeriesBinding */

/** @param {unknown} value @returns {value is Coordinate} */
function isWriter(value) {
    return (
        typeof value === "object" &&
        value !== null &&
        "writeTo" in value &&
        typeof value.writeTo === "function"
    );
}

/**
 * Visit visual, conditional, and predicate inputs. Scale metadata belongs to
 * the original Core config, so only translated renderer configs are copied.
 * @param {any} config
 * @param {(value: any, name: string) => any} map
 */
function visitSeries(config, map) {
    /** @param {any} channel @param {string} name @returns {any} */
    function visit(channel, name) {
        if (!channel) return channel;
        const data = map(channel.data, name);
        const conditions =
            /** @type {import("@genome-spy/webgpu-renderer").ChannelConfigInput["conditions"]} */ (
                channel.conditions
            )?.map((condition, i) => {
                if (!condition.channel) return condition;
                const input = visit(condition.channel, name + "." + i);
                return input === condition.channel
                    ? condition
                    : { ...condition, channel: input };
            });
        if (
            data === channel.data &&
            (!conditions ||
                conditions.every(
                    (condition, i) => condition === channel.conditions[i]
                ))
        ) {
            return channel;
        }
        return { ...channel, data, conditions };
    }
    /** @param {Record<string, any>} entries @param {string} prefix */
    function visitEntries(entries, prefix) {
        return Object.fromEntries(
            Object.entries(entries).map(([name, channel]) => [
                name,
                visit(channel, prefix + name),
            ])
        );
    }
    return {
        ...config,
        channels: visitEntries(config.channels, "channel."),
        ...(config.inputs && { inputs: visitEntries(config.inputs, "input.") }),
    };
}

/** Renderer-local ownership for groups shared by retained marks. */
export default class WebGpuSharedSeries {
    /** @type {WeakMap<Source, number>} */
    #identities = new WeakMap();

    /** @type {Map<string, Group>} */
    #groups = new Map();

    #nextId = 0;

    /**
     * @param {import("@genome-spy/webgpu-renderer").Renderer} renderer
     * @param {any} config
     * @returns {SharedSeriesBinding}
     */
    prepare(renderer, config) {
        if (
            config.shape !== "circle" ||
            config.count < POINT_SERIES_SHARING_MIN_COUNT ||
            typeof renderer.createSharedSeries !== "function"
        )
            return { config };

        /** @type {Map<Source, number>} */
        const sources = new Map();
        let writer = false;
        visitSeries(config, (value) => {
            const coordinate = isWriter(value);
            writer ||= coordinate;
            if (coordinate || isShareableCategorySeries(value)) {
                let id = this.#identities.get(value);
                if (id === undefined) {
                    id = this.#nextId++;
                    this.#identities.set(value, id);
                }
                sources.set(value, id);
            }
            return value;
        });
        if (!writer) return { config };

        const ordered = [...sources].sort((a, b) => a[1] - b[1]);
        const key = ordered.map(([, id]) => id).join(",");
        let group = this.#groups.get(key);
        if (!group) {
            const handle = renderer.createSharedSeries(
                Object.fromEntries(ordered.map(([source], i) => [i, source]))
            );
            if (handle) {
                group = { key, handle, users: 0 };
                this.#groups.set(key, group);
            }
        }

        if (!group) {
            // Preserve mark-local alias partitions on a device size fallback.
            const used = new Set();
            return {
                config: visitSeries(config, (value) => {
                    if (!isWriter(value)) return value;
                    const array = prepareCoordinate(value);
                    if (used.has(array)) return array.slice();
                    used.add(array);
                    return array;
                }),
            };
        }

        const slots = new Map(ordered.map(([source], i) => [source, i]));
        const shape = ordered.map(([source]) =>
            isWriter(source) ? "f4" : "u" + source.BYTES_PER_ELEMENT
        );
        const bound = visitSeries(config, (value, name) => {
            const slot = slots.get(value);
            if (slot === undefined) return value;
            shape.push(name + ":" + slot);
            return group.handle.column(String(slot));
        });
        return { config: bound, group, shape: JSON.stringify(shape) };
    }

    /** @param {Group | undefined} group */
    retain(group) {
        if (group) group.users++;
    }

    /** @param {Group | undefined} group */
    release(group) {
        if (group) group.users--;
        this.discardUnused(group);
    }

    /** @param {Group | undefined} group */
    discardUnused(group) {
        if (group?.users === 0 && this.#groups.get(group.key) === group) {
            this.#groups.delete(group.key);
            group.handle.release();
        }
    }

    clear() {
        for (const group of this.#groups.values()) group.handle.release();
        this.#groups.clear();
    }
}
