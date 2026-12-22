import {
    buildPackedSeriesLayout,
    describeSeries,
    inferSeriesFormat,
    inferSeriesCount,
    packSeriesArrays,
} from "./packedSeriesLayout.js";
import { asGpuBufferSource } from "../../../utils/webgpuTextureUtils.js";
import { validateStorageBufferSize } from "../../../utils/bufferLimits.js";
import { gpuLabel } from "../../../utils/gpuLabel.js";

/**
 * @typedef {import("../../../index.d.ts").ChannelConfigResolved} ChannelConfigResolved
 * @typedef {import("../../../index.d.ts").TypedArray} TypedArray
 */

/**
 * Owns device limits, storage allocation and upload for one retained mark.
 */
export class SeriesBufferManager {
    /** @type {GPUDevice} */
    #device;

    /** @type {Record<string, ChannelConfigResolved>} */
    #channels;

    /** @type {string} */
    #label;

    /**
     * One packed layout for all channels, including any separate paint region.
     * @type {import("./packedSeriesLayout.js").PackedSeriesLayout}
     */
    #packedSeriesLayout;

    /** @type {GPUBuffer | null} */
    #buffer = null;

    /**
     * @param {GPUDevice} device
     * @param {Record<string, ChannelConfigResolved>} channels
     * @param {string} [label]
     * @param {boolean} [aliasByIdentity]
     * @param {ReadonlySet<string>} [paintChannels]
     */
    constructor(
        device,
        channels,
        label = "mark",
        aliasByIdentity = true,
        paintChannels
    ) {
        this.#device = device;
        this.#channels = channels;

        this.#label = label;

        const { fields, arrays } = describeSeries(channels, paintChannels);
        this.#packedSeriesLayout = buildPackedSeriesLayout(
            fields,
            inferSeriesFormat(fields, arrays, aliasByIdentity)
        );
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
                        alias: entry.name,
                    })),
                },
            ],
        ]);
    }

    /** @returns {GPUBuffer | null} */
    getBuffer() {
        return this.#buffer;
    }

    /**
     * Infer the instance count from series buffers when possible.
     *
     * @param {Record<string, TypedArray>} [channels]
     * @returns {number | null}
     */
    inferCount(channels) {
        return inferSeriesCount(
            this.#packedSeriesLayout,
            channels ?? describeSeries(this.#channels).arrays
        );
    }

    /**
     * @param {Record<string, TypedArray>} channels
     * @param {number} count
     * @returns {{ arrays: Record<string, TypedArray>, words: Uint32Array } | undefined}
     */
    prepareSeries(channels, count) {
        const layout = this.#packedSeriesLayout;
        if (!layout.stride) {
            return;
        }

        validateStorageBufferSize(
            this.#device,
            Math.max(4, count * layout.stride * 4),
            this.#label + " series"
        );

        const arrays = Object.keys(channels).length
            ? channels
            : describeSeries(this.#channels).arrays;
        const words = packSeriesArrays(layout, arrays, count);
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
        if (!array.byteLength) return changed;

        const { geometryStride, stride: totalStride } =
            this.#packedSeriesLayout;
        if (geometryStride && requiredSize < this.#buffer.size) {
            // Staging packs the live rows together. The shader finds the paint
            // region from the bound buffer's capacity, so a shrink keeps its offset.
            const paintStart = (array.length / totalStride) * geometryStride;
            const paintByteOffset =
                (this.#buffer.size / totalStride) * geometryStride;
            this.#device.queue.writeBuffer(
                this.#buffer,
                0,
                asGpuBufferSource(array.subarray(0, paintStart))
            );
            this.#device.queue.writeBuffer(
                this.#buffer,
                paintByteOffset,
                asGpuBufferSource(array.subarray(paintStart))
            );
        } else {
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
        this.#buffer?.destroy();
        this.#buffer = null;
    }
}
