import { inferSeriesCount, packSeries } from "./packedSeriesLayout.js";
import { asGpuBufferSource } from "../../../utils/webgpuTextureUtils.js";
import { validateStorageBufferSize } from "../../../utils/bufferLimits.js";
import { gpuLabel } from "../../../utils/gpuLabel.js";

/**
 * @typedef {import("./packedSeriesLayout.js").PackedSeriesLayout} PackedSeriesLayout
 * @typedef {import("../../../index.d.ts").TypedArray} TypedArray
 */

/**
 * Owns device limits, storage allocation and upload for one retained mark.
 */
export class SeriesBufferManager {
    /** @type {GPUDevice} */
    #device;

    finite = true;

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
     * @param {PackedSeriesLayout} layout
     * @param {string} [label]
     */
    constructor(device, layout, label = "mark") {
        this.#device = device;
        this.#label = label;
        this.#packedSeriesLayout = layout;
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
     * @param {Record<string, TypedArray>} channels
     * @returns {number | null}
     */
    inferCount(channels) {
        return inferSeriesCount(this.#packedSeriesLayout, channels);
    }

    /**
     * @param {Record<string, TypedArray>} channels
     * @param {number} count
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

        return packSeries(layout, channels, count);
    }

    /** @param {ReturnType<typeof packSeries>} packet */
    validateUpload(packet) {
        const { words, count, finite } = packet;
        const size = count * this.#packedSeriesLayout.stride * 4;
        if (
            !Number.isSafeInteger(count) ||
            count < 0 ||
            !Number.isSafeInteger(size) ||
            typeof finite !== "boolean" ||
            !(words instanceof Uint32Array) ||
            !(words.buffer instanceof ArrayBuffer) ||
            words.buffer.detached ||
            words.byteOffset !== 0 ||
            words.byteLength !== size ||
            words.buffer.byteLength !== size
        ) {
            throw new Error("Invalid prepared series upload.");
        }
        validateStorageBufferSize(
            this.#device,
            Math.max(4, size),
            this.#label + " series"
        );
        return packet;
    }

    /**
     * @param {ReturnType<SeriesBufferManager["prepareSeries"]>} prepared
     * @returns {boolean} Whether a packed buffer identity changed.
     */
    applySeries(prepared) {
        if (!prepared) return false;
        const changed = this.#ensurePackedBuffer(prepared.words);
        this.finite = prepared.finite;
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
