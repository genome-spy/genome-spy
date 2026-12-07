import { isSeriesChannelConfig } from "../../../types.js";
import {
    buildPackedSeriesLayout,
    packSeriesArrays,
} from "./packedSeriesLayout.js";
import { asGpuBufferSource } from "../../../utils/webgpuTextureUtils.js";
import { validateStorageBufferSize } from "../../../utils/bufferLimits.js";
import { gpuLabel } from "../../../utils/gpuLabel.js";
import { getSharedSeriesColumn } from "./sharedSeries.js";

/**
 * @typedef {import("../../../index.d.ts").ChannelConfigResolved} ChannelConfigResolved
 * @typedef {import("../../../index.d.ts").TypedArray} TypedArray
 * @typedef {import("../../utils/channelSpecUtils.js").ChannelSpec} ChannelSpec
 */

/**
 * Manages per-mark series buffers: alias grouping, packing, validation,
 * and GPU buffer upload/reuse for columnar storage.
 */
export class SeriesBufferManager {
    /** @type {GPUDevice} */
    #device;

    /** @type {Record<string, ChannelConfigResolved>} */
    #channels;

    /** @type {string} */
    #label;

    /**
     * Channel name -> alias group key (single source of truth).
     * @type {Map<string, string>}
     */
    #seriesBufferAliases = new Map();

    /**
     * One word layout shared by all scalar representations.
     * @type {import("./packedSeriesLayout.js").PackedSeriesLayout}
     */
    #packedSeriesLayout;

    /** @type {NonNullable<ReturnType<typeof getSharedSeriesColumn>>["group"] | undefined} */
    #shared;

    /** @type {(() => void) | undefined} */
    #releaseShared;

    /** @type {GPUBuffer | null} */
    #buffer = null;

    /**
     * @param {GPUDevice} device
     * @param {Record<string, ChannelConfigResolved>} channels
     * @param {Record<string, ChannelSpec>} channelSpecs
     * @param {string} [label]
     * @param {boolean} [aliasByIdentity]
     * @param {import("../../../renderer.js").Renderer} [renderer] Shared series owner for analytic points.
     */
    constructor(
        device,
        channels,
        channelSpecs,
        label = "mark",
        aliasByIdentity = true,
        renderer
    ) {
        this.#device = device;
        this.#channels = channels;

        this.#label = label;

        const shared = Object.values(channels)
            .values()
            .map((channel) => getSharedSeriesColumn(channel.data))
            .find(Boolean);
        if (shared) {
            const { group, entry } = shared;
            if (!renderer || group.renderer !== renderer || group.released) {
                throw new Error("Shared series is unavailable to this mark.");
            }
            const entries = new Map();
            for (const [name, channel] of Object.entries(channels)) {
                if (!isSeriesChannelConfig(channel)) continue;
                const column = getSharedSeriesColumn(channel.data);
                if (column?.group !== group) {
                    throw new Error(
                        "All mark series must come from the same shared group."
                    );
                }
                if (
                    channel.type !== column.entry.scalarType ||
                    (channel.inputComponents ?? channel.components) !== 1
                ) {
                    throw new Error(
                        `Invalid shared series format for "${name}".`
                    );
                }
                entries.set(name, { ...column.entry, name });
            }
            this.#packedSeriesLayout = { entries, stride: entry.stride };
            this.#shared = group;
        } else {
            if (aliasByIdentity) this.#initializeSeriesAliases();
            this.#packedSeriesLayout = buildPackedSeriesLayout(
                channels,
                channelSpecs,
                this.#seriesBufferAliases
            );
        }
    }

    retainSharedSeries() {
        this.#releaseShared = this.#shared?.retain();
    }

    /**
     * @returns {Map<string, import("./packedSeriesLayout.js").PackedSeriesLayoutEntry>}
     */
    get packedSeriesLayoutEntries() {
        return this.#packedSeriesLayout.entries;
    }

    /**
     * @returns {Map<string, { stride: number, channels: Array<import("./packedSeriesLayout.js").PackedSeriesLayoutEntry & { alias: string }> }>}
     */
    getPackedSeriesInfo() {
        const layout = this.#packedSeriesLayout;
        return new Map([
            [
                "series",
                {
                    stride: layout.stride,
                    channels: Array.from(layout.entries, ([name, entry]) => ({
                        ...entry,
                        name,
                        alias: this.#seriesBufferAliases.get(name) ?? name,
                    })),
                },
            ],
        ]);
    }

    /** @returns {GPUBuffer | null} */
    getBuffer() {
        return this.#shared?.buffer ?? this.#buffer;
    }

    /**
     * Infer the instance count from series buffers when possible.
     *
     * @param {Record<string, TypedArray>} [channels]
     * @returns {number | null}
     */
    inferCount(channels) {
        if (this.#shared) return this.#shared.count;
        let inferred = null;

        for (const [name, channel] of Object.entries(this.#channels)) {
            if (!isSeriesChannelConfig(channel)) {
                continue;
            }
            const data = channels?.[name] ?? channel.data;
            if (!ArrayBuffer.isView(data)) {
                throw new Error(`Missing data for channel "${name}"`);
            }
            const inputComponents =
                channel.inputComponents ?? channel.components ?? 1;
            const scaleType = channel.scale?.type ?? "identity";
            const divisor =
                scaleType === "index" &&
                data instanceof Float64Array &&
                inputComponents === 2
                    ? 1
                    : inputComponents;
            if (divisor <= 0) {
                throw new Error(`Invalid input component count for "${name}"`);
            }
            if (data.length % divisor !== 0) {
                throw new Error(
                    `Channel "${name}" length (${data.length}) must be divisible by ${divisor}.`
                );
            }
            const count = data.length / divisor;
            if (inferred === null) {
                inferred = count;
            } else if (count !== inferred) {
                throw new Error(
                    `Channel "${name}" count (${count}) does not match inferred count (${inferred}).`
                );
            }
        }

        return inferred;
    }

    /**
     * @returns {void}
     */
    #initializeSeriesAliases() {
        this.#seriesBufferAliases.clear();

        const groupByArray = new Map();

        for (const [name, channel] of Object.entries(this.#channels)) {
            if (!isSeriesChannelConfig(channel)) {
                continue;
            }
            const array = channel.data;
            if (!array) {
                continue;
            }
            let group = groupByArray.get(array);
            if (!group) {
                group = name;
                groupByArray.set(array, group);
            }
            this.#seriesBufferAliases.set(name, group);
        }
    }

    /**
     * @param {Record<string, TypedArray>} channels
     * @param {number} count
     * @returns {{ arrays: Record<string, TypedArray>, words: Uint32Array } | undefined}
     */
    prepareSeries(channels, count) {
        if (this.#shared) {
            if (count !== this.#shared.count || Object.keys(channels).length) {
                throw new Error(
                    "Shared series is immutable. Create a new mark to replace it."
                );
            }
            return;
        }

        const layout = this.#packedSeriesLayout;
        if (!layout.stride) {
            return;
        }

        validateStorageBufferSize(
            this.#device,
            Math.max(4, count * layout.stride * 4),
            this.#label + " series"
        );

        /** @type {Map<string, TypedArray>} */
        const groupArrays = new Map();
        /** @type {Record<string, TypedArray>} */
        const arrays = {};

        for (const [name, channel] of Object.entries(this.#channels)) {
            if (!isSeriesChannelConfig(channel)) {
                continue;
            }
            const sourceArray = channels[name] ?? channel.data;
            if (!ArrayBuffer.isView(sourceArray)) {
                throw new Error(`Missing data for channel "${name}"`);
            }
            const group = this.#seriesBufferAliases.get(name) ?? name;
            const existing = groupArrays.get(group);
            if (existing && existing !== sourceArray) {
                const members = this.#getAliasMembers(group);
                throw new Error(
                    `Series channels ${members
                        .map((member) => `"${member}"`)
                        .join(", ")} must share the same buffer.`
                );
            }
            groupArrays.set(group, sourceArray);
            arrays[name] = sourceArray;
        }

        const words = packSeriesArrays({
            channels: this.#channels,
            arrays,
            layout,
            count,
        });
        return { arrays, words };
    }

    /**
     * @param {ReturnType<SeriesBufferManager["prepareSeries"]>} prepared
     * @returns {boolean} Whether a packed buffer identity changed.
     */
    applySeries(prepared) {
        if (!prepared) return false;
        const changed = this.#ensurePackedBuffer(prepared.words);
        for (const [name, data] of Object.entries(prepared.arrays)) {
            this.#channels[name].data = data;
        }
        return changed;
    }

    /**
     * @param {Record<string, TypedArray>} channels
     * @param {number} count
     */
    updateSeries(channels, count) {
        return this.applySeries(this.prepareSeries(channels, count));
    }

    /**
     * @param {string} group
     * @returns {string[]}
     */
    #getAliasMembers(group) {
        return this.#seriesBufferAliases
            .entries()
            .filter(([, alias]) => alias === group)
            .map(([name]) => name)
            .toArray();
    }

    /**
     * @param {Uint32Array} array
     * @returns {boolean} Whether the buffer identity changed.
     */
    #ensurePackedBuffer(array) {
        const requiredSize = Math.max(4, array.byteLength);
        const changed = !this.#buffer || this.#buffer.size < requiredSize;
        if (changed) {
            const previous = this.#buffer;
            this.#buffer = this.#device.createBuffer({
                label: gpuLabel(this.#label, "series"),
                size: requiredSize,
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
            });
            previous?.destroy();
        }
        if (array.byteLength) {
            this.#device.queue.writeBuffer(
                this.#buffer,
                0,
                asGpuBufferSource(array)
            );
        }
        return changed;
    }

    /** @returns {void} */
    destroy() {
        this.#releaseShared?.();
        this.#releaseShared = undefined;
        this.#buffer?.destroy();
        this.#buffer = null;
    }
}
