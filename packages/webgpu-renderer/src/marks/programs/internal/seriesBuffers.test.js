import { mockGpuLimits } from "../../../testUtils/mockRenderer.js";
import { describe, expect, it, vi } from "vitest";
import {
    buildPackedSeriesLayout,
    describeSeries,
    inferSeriesFormat,
} from "./packedSeriesLayout.js";
import { SeriesBufferManager } from "./seriesBuffers.js";

/**
 * @param {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} channels
 * @param {GPUDevice} [device]
 * @returns {SeriesBufferManager}
 */
function createManager(
    channels,
    device = /** @type {GPUDevice} */ (/** @type {unknown} */ ({}))
) {
    const { fields, arrays } = describeSeries(channels);
    return new SeriesBufferManager(
        device,
        buildPackedSeriesLayout(fields, inferSeriesFormat(fields, arrays))
    );
}

describe("SeriesBufferManager.inferCount", () => {
    it("infers count from input components", () => {
        const channels =
            /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ ({
                x: {
                    data: new Float32Array(6),
                    type: "f32",
                    components: 2,
                    inputComponents: 2,
                },
            });
        const manager = createManager(channels);

        expect(manager.inferCount(describeSeries(channels).arrays)).toBe(3);
    });

    it("throws when series counts mismatch", () => {
        const channels =
            /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ ({
                x: {
                    data: new Float32Array(2),
                    type: "f32",
                    components: 1,
                    inputComponents: 1,
                },
                y: {
                    data: new Float32Array(3),
                    type: "f32",
                    components: 1,
                    inputComponents: 1,
                },
            });
        const manager = createManager(channels);

        expect(() =>
            manager.inferCount(describeSeries(channels).arrays)
        ).toThrow('Channel "y" count (3) does not match inferred count (2).');
    });

    it("infers count from Float64 index series", () => {
        const channels =
            /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ ({
                x: {
                    data: new Float64Array(5),
                    type: "u32",
                    components: 1,
                    inputComponents: 2,
                    scale: { type: "index" },
                },
            });
        const manager = createManager(channels);

        expect(manager.inferCount(describeSeries(channels).arrays)).toBe(5);
    });

    it("returns null when there are no series channels", () => {
        const channels =
            /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ ({
                y: {
                    value: 1,
                    type: "f32",
                    components: 1,
                },
            });
        const manager = createManager(channels);

        expect(manager.inferCount(describeSeries(channels).arrays)).toBeNull();
    });
});

describe("SeriesBufferManager uploads", () => {
    it("rejects the 160 MB mixed-series payload before packing or allocation on a baseline device", () => {
        const { device, createBuffer, writeBuffer } = createDevice();
        const channels =
            /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ ({
                x: { data: new Float32Array(1), type: "f32", components: 1 },
                y: { data: new Float32Array(1), type: "f32", components: 1 },
                size: { data: new Float32Array(1), type: "f32", components: 1 },
                uniqueId: {
                    data: new Uint32Array(1),
                    type: "u32",
                    components: 1,
                },
            });
        const manager = createManager(channels, device);
        expect(() =>
            manager.updateSeries(describeSeries(channels).arrays, 10000000)
        ).toThrow(
            "requires 160000000 bytes; maxStorageBufferBindingSize allows 134217728 bytes"
        );
        expect(createBuffer).not.toHaveBeenCalled();
        expect(writeBuffer).not.toHaveBeenCalled();
    });

    it("checks later series growth before replacing the retained GPU buffer", () => {
        const { device, buffers } = createDevice();
        Object.defineProperty(device, "limits", {
            value: { ...mockGpuLimits, maxStorageBufferBindingSize: 8 },
        });
        const manager = createManager(
            { x: { data: new Float32Array(2), type: "f32", components: 1 } },
            device
        );
        manager.updateSeries({ x: new Float32Array(2) }, 2);
        const retained = manager.getBuffer();
        expect(() =>
            manager.updateSeries({ x: new Float32Array(3) }, 3)
        ).toThrow("requires 12 bytes");
        expect(manager.getBuffer()).toBe(retained);
        expect(buffers).toHaveLength(1);
    });

    it("uses a non-empty backing buffer for an empty series", () => {
        const { device, createBuffer, writeBuffer } = createDevice();
        const data = new Float32Array(0);
        const manager = createManager(
            /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ ({
                x: { data, type: "f32", components: 1 },
            }),
            device
        );

        manager.updateSeries({ x: data }, 0);

        expect(createBuffer).toHaveBeenCalledWith(
            expect.objectContaining({ size: 4 })
        );
        expect(writeBuffer).not.toHaveBeenCalled();
    });

    it("destroys a superseded buffer when a series grows", () => {
        const { device, buffers } = createDevice();
        const initial = new Float32Array([1]);
        const manager = createManager(
            /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ ({
                x: { data: initial, type: "f32", components: 1 },
            }),
            device
        );

        expect(manager.updateSeries({ x: initial }, 1)).toBe(true);
        const previous = buffers[0];
        expect(manager.updateSeries({ x: new Float32Array([1, 2]) }, 2)).toBe(
            true
        );

        expect(previous.destroy).toHaveBeenCalledOnce();
        expect(buffers[1].size).toBe(8);
    });

    it("reports unchanged identity when the packed buffer remains large enough", () => {
        const { device, createBuffer } = createDevice();
        const initial = new Float32Array([1, 2]);
        const manager = createManager(
            /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ ({
                x: { data: initial, type: "f32", components: 1 },
            }),
            device
        );

        expect(manager.updateSeries({ x: initial }, 2)).toBe(true);
        expect(manager.updateSeries({ x: new Float32Array([3, 4]) }, 2)).toBe(
            false
        );
        expect(manager.updateSeries({ x: new Float32Array([5]) }, 1)).toBe(
            false
        );
        expect(createBuffer).toHaveBeenCalledOnce();
    });

    it("destroys current buffers exactly once", () => {
        const { device, buffers } = createDevice();
        const data = new Float32Array([1]);
        const manager = createManager(
            /** @type {Record<string, import("../../../index.d.ts").ChannelConfigResolved>} */ ({
                x: { data, type: "f32", components: 1 },
            }),
            device
        );
        manager.updateSeries({ x: data }, 1);

        manager.destroy();
        manager.destroy();

        expect(buffers[0].destroy).toHaveBeenCalledOnce();
    });
});

function createDevice() {
    /** @type {Array<{ size: number, destroy: ReturnType<typeof vi.fn> }>} */
    const buffers = [];
    const createBuffer = vi.fn(({ size }) => {
        const buffer = { size, destroy: vi.fn() };
        buffers.push(buffer);
        return buffer;
    });
    const writeBuffer = vi.fn();
    const device = /** @type {GPUDevice} */ (
        /** @type {unknown} */ ({
            limits: mockGpuLimits,
            createBuffer,
            queue: { writeBuffer },
        })
    );
    return { device, buffers, createBuffer, writeBuffer };
}
