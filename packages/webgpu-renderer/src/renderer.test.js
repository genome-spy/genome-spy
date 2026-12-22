import { series, prepareSeries } from "./series.js";
import { rectMark } from "./marks/rect.js";
import { pointMark } from "./marks/point.js";
import { identityScale } from "./scales/identity.js";
import { mockGpuLimits } from "./testUtils/mockRenderer.js";
import { linearScale } from "./scales/linear.js";
import { afterEach, describe, expect, test, vi } from "vitest";

import { TransientTexturePool } from "./renderGroups.js";
import { Renderer, createRenderer } from "./renderer.js";
import { bandScale } from "./scales/band.js";

const renderers = new Set();
afterEach(() => {
    for (const renderer of renderers) renderer.destroy();
    renderers.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

test.each([134217728, 536870912])(
    "startup requests supported byte capacity %i without binding overrides",
    async (maxStorageBufferBindingSize) => {
        const limits = {
            maxStorageBufferBindingSize,
            maxBufferSize: Math.max(268435456, maxStorageBufferBindingSize),
        };
        const requestDevice = vi.fn(async () => ({}));
        vi.stubGlobal("navigator", {
            gpu: { requestAdapter: async () => ({ limits, requestDevice }) },
        });
        try {
            // Stop after device negotiation: no data or full renderer mock is needed.
            const canvas = /** @type {HTMLCanvasElement} */ (
                /** @type {unknown} */ ({ getContext: vi.fn() })
            );
            await expect(createRenderer(canvas)).rejects.toThrow(
                "Could not create a WebGPU context"
            );
            expect(requestDevice).toHaveBeenCalledWith({
                requiredLimits: limits,
            });
        } finally {
            vi.unstubAllGlobals();
        }
    }
);

describe("transferable series", () => {
    const constant = { value: 1, scale: identityScale() };
    const position = { data: series(), scale: identityScale() };
    const config = {
        channels: {
            x: position,
            x2: position,
            y: constant,
            y2: constant,
            uniqueId: { data: series() },
        },
        inputs: { category: { data: series(), type: "u32" } },
    };
    test("transfers only packed storage and detects structural changes before replacement", () => {
        const { renderer } = createRendererHarness();
        const { queue, createBuffer } = renderer.device;
        const before = vi.mocked(createBuffer).mock.calls.length;
        const layout = structuredClone(renderer.seriesLayout(rectMark, config));
        expect(createBuffer).toHaveBeenCalledTimes(before);
        const x = new Float32Array([1, 2]);
        const columns = {
            x,
            x2: x,
            uniqueId: new Uint32Array([0xffff_ffff, 0x80000001]),
            category: new Uint8Array([0, 5]),
        };
        expect(() => prepareSeries(layout, columns, 3)).toThrow(/length/);
        const prepared = prepareSeries(layout, columns);
        const packet = structuredClone(prepared, {
            transfer: prepared.transferables,
        });
        expect(prepared.transferables[0].byteLength).toBe(0);
        expect(x.length).toBe(2);
        // Three words per row since x and x2 share one field.
        expect(packet.transferables[0].byteLength).toBe(24);
        const mark = renderer.createMark(rectMark, config, { series: packet });
        const writes = vi.mocked(queue.writeBuffer);
        expect(new Uint32Array(packet.transferables[0])[0]).toBe(0xffff_ffff);
        const wider = prepareSeries(layout, {
            ...columns,
            category: new Uint16Array([0, 256]),
        });
        const split = prepareSeries(layout, { ...columns, x2: x.subarray() });
        expect(mark.series.canReplace(wider)).toBe(false);
        expect(mark.series.canReplace(split)).toBe(false);
        const other = renderer.seriesLayout(rectMark, {
            ...config,
            inputs: { other: config.inputs.category },
        });
        const wrong = prepareSeries(other, {
            x,
            x2: x,
            uniqueId: columns.uniqueId,
            other: columns.category,
        });
        writes.mockClear();
        for (const invalid of [
            wider,
            split,
            wrong,
            prepared,
            { ...packet, count: 1 },
        ]) {
            expect(() => mark.series.replace(invalid)).toThrow();
        }
        expect(() =>
            renderer.createMark(rectMark, config, { series: wrong })
        ).toThrow();
        // Simulate a malformed message that references a missing column.
        const corrupt = /** @type {any} */ (structuredClone(packet));
        corrupt.format[0] = "invalid";
        expect(() =>
            renderer.createMark(rectMark, config, { series: corrupt })
        ).toThrow(/alias/);
        expect(() => mark.series.replace(columns, 1.5)).toThrow(/count/);
        const category = new Uint8Array(2);
        category.buffer.transfer();
        expect(() => mark.series.replace({ ...columns, category }, 0)).toThrow(
            /detached/
        );
        expect(() =>
            prepareSeries(layout, { ...columns, category }, 0)
        ).toThrow(/detached/);
        Object.defineProperty(
            renderer.device.limits,
            "maxStorageBufferBindingSize",
            { value: 12 }
        );
        expect(() => mark.series.replace(packet)).toThrow(
            /maxStorageBufferBindingSize/
        );
        expect(writes).not.toHaveBeenCalled();
        const next = prepareSeries(layout, columns, 1);
        expect(mark.series.canReplace(next)).toBe(true);
        mark.series.replace(next);
        next.transferables[0].transfer();
        mark.series.replace(columns, 1);
        expect(writes).toHaveBeenCalledTimes(2);
    });

    test("rejects markers lost to normalization and mixed sources", () => {
        const { renderer } = createRendererHarness();
        const when = { selection: "selected", type: "single" };
        const layout = (/** @type {object} */ channels) =>
            renderer.seriesLayout(rectMark, {
                channels: { ...config.channels, ...channels },
            });
        expect(() => layout({ typo: position })).toThrow(/typo/);
        expect(() =>
            layout({
                uniqueId: {
                    conditions: [
                        { when, channel: { type: "u32", data: series() } },
                    ],
                },
            })
        ).toThrow(/unresolved channel: uniqueId/);
        expect(() =>
            layout({
                x: {
                    ...position,
                    conditions: [
                        { when, channel: { ...position, type: "f32" } },
                    ],
                },
            })
        ).toThrow(/exactly one/);
        expect(() =>
            layout({ x: { ...position, data: new Float32Array(2) } })
        ).toThrow(/exactly one/);
        expect(() =>
            renderer.seriesLayout(pointMark, {
                shape: "square",
                channels: { shape: { data: series() } },
            })
        ).toThrow("overrides");
        expect(() =>
            renderer.seriesLayout(rectMark, {
                ...config,
                placementIndex: { data: series(), type: "u32" },
                inputs: { __placementIndex: config.inputs.category },
            })
        ).toThrow("conflicts");
    });
});

describe("Renderer mark definitions", () => {
    test("rejects a repeated invalid shared gap update before writing", () => {
        const { renderer } = createRendererHarness();
        const shared = renderer.createSharedScale(
            bandScale({ domain: [1, 2], range: [0, 100], gapEnabled: true })
        );
        const writes = vi.mocked(renderer.device.queue.writeBuffer);
        writes.mockClear();
        const invalid = { gapPositions: [-1] };

        expect(() => shared.update(invalid)).toThrow("Gap positions");
        expect(() => shared.update(invalid)).toThrow("Gap positions");
        expect(writes).not.toHaveBeenCalled();
        const valid = { ...invalid, gapPositions: [1] };
        shared.update(valid);
        shared.update({ ...valid, gapPositions: [1] });
        expect(writes).toHaveBeenCalledOnce();
    });

    test("rejects a shared update that would require a different shader layout", () => {
        const { renderer } = createRendererHarness();
        const band = renderer.createSharedScale(
            bandScale({ domain: [1, 2], range: [0, 100] })
        );
        const linear = renderer.createSharedScale(
            linearScale({ domain: [0, 1], range: [0, 100] })
        );
        const writes = vi.mocked(renderer.device.queue.writeBuffer);
        writes.mockClear();

        expect(() => band.update({ gapPositions: [1], gapWidth: 10 })).toThrow(
            "without grouping gaps"
        );
        expect(() =>
            linear.update({ viewport: { interval: [0, 0.5] } })
        ).toThrow("band scale");
        expect(writes).not.toHaveBeenCalled();
    });

    test("renders detached targets without replacing live or picking draws", async () => {
        const { renderer, pass } = createRendererHarness();
        renderer.format = "bgra8unorm";
        renderer.alphaMode = "premultiplied";
        renderer.device.queue.onSubmittedWorkDone = vi.fn();
        const context = {
            configure: vi.fn(),
            getCurrentTexture: () => ({ createView: vi.fn() }),
            unconfigure: vi.fn(),
        };
        const canvas = /** @type {HTMLCanvasElement} */ (
            /** @type {unknown} */ ({
                width: 300,
                height: 150,
                getContext: vi.fn(() => context),
            })
        );
        const program = createProgram();
        const definition = Object.freeze({
            type: "custom",
            createProgram: vi.fn(() => program),
        });
        const mark = renderer.createMark(definition, { channels: {} });
        const target = renderer.createDetachedTarget(canvas, {
            width: 200,
            height: 100,
            dpr: 1.5,
        });
        const liveDraw = {
            mark,
            viewport: { x: 10, y: 5, width: 20, height: 10 },
            firstInstance: 1,
            instanceCount: 2,
        };
        renderer.render({ draws: [liveDraw] });

        target.render({
            draws: [
                { mark, scissor: { x: 0.6, y: 1.1, width: 10.2, height: 9.2 } },
            ],
        });
        await target.onSubmittedWorkDone();

        expect(context.configure).toHaveBeenCalledWith({
            device: renderer.device,
            format: "bgra8unorm",
            alphaMode: "premultiplied",
        });
        expect(pass.setViewport).toHaveBeenCalledWith(0, 0, 300, 150, 0, 1);
        expect(pass.setScissorRect).toHaveBeenCalledWith(0, 1, 17, 15);
        const writes = vi.mocked(renderer.device.queue.writeBuffer).mock.calls;
        expect(
            new Float32Array(/** @type {ArrayBuffer} */ (writes.at(-1)[2]))[2]
        ).toBe(1.5);
        expect(renderer._globals).toEqual({ width: 100, height: 50, dpr: 2 });
        expect(
            renderer.device.queue.onSubmittedWorkDone
        ).toHaveBeenCalledOnce();

        await renderer.pick(15, 10);
        expect(program.preparePick).toHaveBeenLastCalledWith(
            expect.anything(),
            {
                firstInstance: 1,
                instanceCount: 2,
                sampleCount: 1,
            }
        );
        expect(pass.setViewport).toHaveBeenLastCalledWith(0, 0, 200, 100, 0, 1);

        renderer.renderPicking({
            draws: [{ ...liveDraw, firstInstance: 3, instanceCount: 4 }],
        });
        target.render({ draws: [{ mark }] });
        await renderer.pick(15, 10);
        expect(program.preparePick).toHaveBeenLastCalledWith(
            expect.anything(),
            {
                firstInstance: 3,
                instanceCount: 4,
                sampleCount: 1,
            }
        );

        target.destroy();
        target.destroy();
        expect(context.unconfigure).toHaveBeenCalledOnce();
        expect(() => target.render()).toThrow("has been destroyed");
    });

    test("notifies the host instead of submitting an implicit frame", () => {
        const { renderer, onInvalidate } = createRendererHarness();

        renderer._invalidate();

        expect(onInvalidate).toHaveBeenCalledOnce();
        expect(renderer.device.queue.submit).not.toHaveBeenCalled();
    });

    test("creates a mark through an imported definition", () => {
        const program = createProgram();
        /** @type {import("./index.d.ts").MarkDefinition<{ channels: Record<string, never> }>} */
        const definition = Object.freeze({
            type: "custom",
            createProgram: vi.fn(() => program),
        });
        const { renderer } = createRendererHarness();
        const config = { channels: {} };

        const handle = renderer.createMark(definition, config, {
            label: "root/points [point]",
        });

        expect(definition.createProgram).toHaveBeenCalledWith(
            renderer,
            config,
            { label: "root/points [point]" }
        );
        expect(handle.markId).toBe(1);
        expect(handle.series).toBe(program.getSlotHandles().series);
        expect(handle.scales).toEqual({});
        expect(renderer._marks.get(handle.markId)).toBe(program);
    });

    test("generates a stable standalone mark label", () => {
        const definition = Object.freeze({
            type: "custom",
            createProgram: vi.fn(() => createProgram()),
        });
        const { renderer } = createRendererHarness();

        renderer.createMark(definition, { channels: {} });

        expect(definition.createProgram).toHaveBeenCalledWith(
            renderer,
            { channels: {} },
            { label: "custom #1" }
        );
    });

    test("retains placement-set identity while replacing and destroying data", () => {
        const { renderer } = createRendererHarness();
        renderer._placementSets = new Map();
        renderer._placementBindGroupLayout = /** @type {GPUBindGroupLayout} */ (
            /** @type {unknown} */ ({})
        );

        const placements = renderer.createPlacementSet({
            rectangles: new Float32Array([0, 0, 1, 1]),
        });
        const buffers = vi.mocked(renderer.device.createBuffer).mock.results;
        const initialBuffer = buffers.at(-1).value;

        expect(placements.placementSetId).toBe(1);
        expect(placements.count).toBe(1);
        expect(() =>
            placements.replace({ rectangles: new Float32Array([0, 0, 1]) })
        ).toThrow("four values per entry");

        renderer._renderFrame = /** @type {any} */ ([{}]);
        renderer._pickingFrame = /** @type {any} */ ([{}]);
        placements.replace({
            rectangles: new Float32Array([0, 0, 0.5, 1, 0.5, 0, 0.5, 1]),
        });

        expect(placements.placementSetId).toBe(1);
        expect(placements.count).toBe(2);
        expect(initialBuffer.destroy).toHaveBeenCalledOnce();
        expect(renderer._renderFrame).toBeNull();
        expect(renderer._pickingFrame).toBeNull();

        placements.destroy();
        placements.destroy();
        expect(buffers.at(-1).value.destroy).toHaveBeenCalledOnce();
        expect(renderer._placementSets.size).toBe(0);
        expect(renderer._renderFrame).toBeNull();
        expect(renderer._pickingFrame).toBeNull();
        expect(() =>
            placements.replace({ rectangles: new Float32Array() })
        ).toThrow("destroyed");
    });

    test("uses logical placement count after a set shrinks", () => {
        const { renderer } = createRendererHarness();
        renderer._placementSets = new Map();
        renderer._placementBindGroupLayout = /** @type {GPUBindGroupLayout} */ (
            /** @type {unknown} */ ({})
        );
        const placements = renderer.createPlacementSet({
            rectangles: new Float32Array([0, 0, 1, 1, 0, 0, 1, 1]),
        });
        const program = Object.assign(createProgram(), {
            _placementIndex:
                /** @type {import("./index.d.ts").MarkProgram["_placementIndex"]} */ ({
                    source: "draw",
                }),
        });
        const definition = Object.freeze({
            type: "custom",
            createProgram: vi.fn(() => program),
        });
        const mark = renderer.createMark(definition, { channels: {} });
        const draw = { mark, placement: { set: placements, index: 1 } };

        renderer.renderPicking({ draws: [draw] });
        expect(renderer._pickingFrame).toHaveLength(1);
        placements.replace({
            rectangles: new Float32Array([0, 0, 1, 1]),
        });
        expect(renderer._renderFrame).toBeNull();
        expect(renderer._pickingFrame).toBeNull();
        expect(() => renderer.render({ draws: [draw] })).toThrow(
            "exceeds set count"
        );

        renderer.render({
            draws: [{ mark, placement: { set: placements, index: 0 } }],
        });
        expect(renderer._renderFrame?.[0].placement).toMatchObject({
            bindGroup: placements.bindGroup,
            count: 1,
            index: 0,
        });
    });

    test("accepts a separate ordered pick draw list", () => {
        const { renderer } = createRendererHarness();

        renderer.renderPicking({ draws: [] });

        expect(renderer._pickingFrame).toEqual([]);
    });

    test("serializes concurrent pick readbacks without dropping requests", async () => {
        let releaseFirst = () => {};
        const firstReadback = new Promise((resolve) => {
            releaseFirst = () => resolve(undefined);
        });
        const mapAsync = vi
            .fn()
            .mockImplementationOnce(() => firstReadback)
            .mockResolvedValue(undefined);
        const { renderer, readbacks } = createRendererHarness({ mapAsync });
        renderer.createMark(
            { type: "custom", createProgram: () => createProgram() },
            { channels: {} }
        );
        const first = renderer.pick(1, 2);
        const second = renderer.pick(3, 4);
        const third = renderer.pick(5, 6);
        await Promise.resolve();
        expect(readbacks).toEqual([[2, 4]]);
        releaseFirst();
        await expect(Promise.all([first, second, third])).resolves.toEqual([
            3, 7, 11,
        ]);
        expect(readbacks).toEqual([
            [2, 4],
            [6, 8],
            [10, 12],
        ]);
    });

    test("reports device loss once and rejects picks before deferred work starts", async () => {
        const { renderer, loseDevice, onDeviceLoss, readbacks } =
            createRendererHarness();
        const info = { reason: "unknown", message: "gone" };
        loseDevice(info);
        const first = renderer.pick(1, 2);
        const second = renderer.pick(3, 4);
        await expect(first).rejects.toThrow(
            "WebGPU device was lost (unknown): gone"
        );
        await expect(second).rejects.toThrow(
            "WebGPU device was lost (unknown): gone"
        );
        expect(readbacks).toEqual([]);
        expect(onDeviceLoss).toHaveBeenCalledOnce();
        expect(onDeviceLoss).toHaveBeenCalledWith(info);
        loseDevice(info);
        expect(onDeviceLoss).toHaveBeenCalledOnce();
        expect(() => renderer.render()).toThrow("device was lost");
        expect(() =>
            renderer.createPlacementSet({ rectangles: new Float32Array() })
        ).toThrow("device was lost");
    });

    test("settles an active pick once when loss races GPU readback", async () => {
        let release = () => {};
        const mapAsync = vi.fn(
            () =>
                new Promise((resolve) => {
                    release = () => resolve(undefined);
                })
        );
        const { renderer, loseDevice, onDeviceLoss } = createRendererHarness({
            mapAsync,
        });
        renderer.createMark(
            { type: "custom", createProgram: () => createProgram() },
            { channels: {} }
        );
        const pick = renderer.pick(1, 2);
        await Promise.resolve();
        expect(mapAsync).toHaveBeenCalledOnce();
        loseDevice({ reason: "unknown", message: "" });
        await expect(pick).rejects.toThrow("device was lost");
        release();
        await Promise.resolve();
        await Promise.resolve();
        expect(onDeviceLoss).toHaveBeenCalledOnce();
    });

    test("resolves active and queued picks to null on intentional destruction", async () => {
        let release = () => {};
        const mapAsync = vi.fn(
            () =>
                new Promise((resolve) => {
                    release = () => resolve(undefined);
                })
        );
        const { renderer, loseDevice, onDeviceLoss } = createRendererHarness({
            mapAsync,
        });
        renderer.createMark(
            { type: "custom", createProgram: () => createProgram() },
            { channels: {} }
        );
        const active = renderer.pick(1, 2);
        const queued = renderer.pick(3, 4);
        await Promise.resolve();
        expect(mapAsync).toHaveBeenCalledOnce();
        renderer.destroy();
        loseDevice({ reason: "destroyed", message: "" });
        await expect(active).resolves.toBeNull();
        await expect(queued).resolves.toBeNull();
        release();
        await Promise.resolve();
        await Promise.resolve();
        expect(onDeviceLoss).not.toHaveBeenCalled();
    });

    test("draws retained mark occurrences in the requested order", () => {
        const firstProgram = createProgram();
        const secondProgram = createProgram();
        const definition = Object.freeze({
            type: "custom",
            createProgram: vi
                .fn()
                .mockReturnValueOnce(firstProgram)
                .mockReturnValueOnce(secondProgram),
        });
        const { renderer, pass } = createRendererHarness();
        const first = renderer.createMark(definition, { channels: {} });
        const second = renderer.createMark(definition, { channels: {} });

        renderer.render({
            draws: [
                {
                    mark: second,
                    viewport: { x: 50, y: 0, width: 50, height: 50 },
                    scissor: { x: 75, y: 0, width: 25, height: 50 },
                    firstInstance: 2,
                    instanceCount: 3,
                },
                { mark: first },
                { mark: second },
            ],
        });

        expect(secondProgram.draw.mock.invocationCallOrder[0]).toBeLessThan(
            firstProgram.draw.mock.invocationCallOrder[0]
        );
        expect(secondProgram.draw).toHaveBeenCalledTimes(2);
        expect(secondProgram.draw).toHaveBeenNthCalledWith(
            1,
            expect.anything(),
            { firstInstance: 2, instanceCount: 3, sampleCount: 1 }
        );
        expect(pass.setViewport).toHaveBeenCalledExactlyOnceWith(
            0,
            0,
            200,
            100,
            0,
            1
        );
        expect(pass.setScissorRect).toHaveBeenNthCalledWith(1, 150, 0, 50, 100);
        expect(pass.setBindGroup).toHaveBeenNthCalledWith(
            3,
            0,
            expect.anything(),
            [512]
        );
        expect(renderer._renderFrame?.map((draw) => draw.markId)).toEqual([
            second.markId,
            first.markId,
            second.markId,
        ]);
    });

    test("expands active mark ordering and skips its second partition for picking", async () => {
        const program = /** @type {any} */ (
            Object.assign(createProgram(), {
                _order: {
                    when: { selection: "picked", type: "single" },
                    matching: "last",
                },
                _orderActive: false,
            })
        );
        const definition = Object.freeze({
            type: "custom",
            createProgram: () => program,
        });
        const { renderer } = createRendererHarness();
        const mark = renderer.createMark(definition, { channels: {} });

        renderer.render({ draws: [{ mark }] });
        expect(program.draw).toHaveBeenCalledOnce();
        program._orderActive = true;
        renderer.render({ draws: [{ mark }] });

        expect(program.draw).toHaveBeenCalledTimes(3);
        expect(renderer._renderFrame?.map((draw) => draw.orderPass)).toEqual([
            2, 5,
        ]);
        expect(renderer._renderFrame?.map((draw) => draw.uniformIndex)).toEqual(
            [0, 1]
        );

        program.draw.mockClear();
        renderer.render({
            items: [
                {
                    items: [{ mark }],
                    bounds: { x: 0, y: 0, width: 100, height: 50 },
                    opacity: 0.5,
                },
            ],
        });
        expect(program.draw).toHaveBeenCalledTimes(2);
        program.draw.mockClear();
        renderer.renderPicking();
        await renderer.pick(1, 2);
        expect(program.draw).toHaveBeenCalledOnce();

        program._order.matching = "first";
        renderer.render({ draws: [{ mark }] });
        expect(renderer._renderFrame?.map((draw) => draw.orderPass)).toEqual([
            1, 6,
        ]);
    });

    test("retains effective state across consecutive placement draws", () => {
        const pipeline = /** @type {GPURenderPipeline} */ ({});
        const markBindGroup = /** @type {GPUBindGroup} */ ({});
        const program = Object.assign(createProgram(), {
            _placementIndex:
                /** @type {import("./index.d.ts").MarkProgram["_placementIndex"]} */ ({
                    source: "draw",
                }),
        });
        program.prepareDraw.mockImplementation((state) => {
            state.setPipeline(pipeline);
            state.setBindGroup(1, markBindGroup);
        });
        const definition = Object.freeze({
            type: "custom",
            createProgram: () => program,
        });
        const { renderer, pass } = createRendererHarness();
        renderer._placementBindGroupLayout =
            /** @type {GPUBindGroupLayout} */ ({});
        const placements = renderer.createPlacementSet({
            rectangles: new Float32Array([0, 0, 1, 0.5, 0, 0.5, 1, 0.5]),
        });
        const mark = renderer.createMark(definition, { channels: {} });

        renderer.render({
            draws: [
                { mark, placement: { set: placements, index: 0 } },
                { mark, placement: { set: placements, index: 1 } },
            ],
        });

        expect(pass.setViewport).toHaveBeenCalledOnce();
        expect(pass.setScissorRect).toHaveBeenCalledOnce();
        expect(pass.setPipeline).toHaveBeenCalledOnce();
        expect(
            pass.setBindGroup.mock.calls.filter(([index]) => index === 0)
        ).toEqual([
            [0, expect.anything(), [0]],
            [0, expect.anything(), [256]],
        ]);
        expect(
            pass.setBindGroup.mock.calls.filter(([index]) => index === 1)
        ).toEqual([[1, markBindGroup]]);
        expect(
            pass.setBindGroup.mock.calls.filter(([index]) => index === 2)
        ).toEqual([[2, placements.bindGroup]]);
        expect(program.draw).toHaveBeenCalledTimes(2);

        renderer.render({
            draws: [{ mark, placement: { set: placements, index: 0 } }],
        });

        expect(pass.setViewport).toHaveBeenCalledTimes(2);
        expect(pass.setScissorRect).toHaveBeenCalledTimes(2);
        expect(pass.setPipeline).toHaveBeenCalledTimes(2);
    });

    test("labels frame encoding resources", () => {
        const { renderer, commandEncoderDescriptors, renderPassDescriptors } =
            createRendererHarness();

        renderer.render({ draws: [] });

        expect(commandEncoderDescriptors).toContainEqual({
            label: "webgpu-renderer: main command encoder",
        });
        expect(renderPassDescriptors[0].label).toBe(
            "webgpu-renderer: main render pass"
        );
    });

    test("ends transient texture frames when encoding aborts", () => {
        const { renderer } = createRendererHarness();
        const beginFrame = vi.spyOn(
            TransientTexturePool.prototype,
            "beginFrame"
        );
        const endFrame = vi.spyOn(TransientTexturePool.prototype, "endFrame");
        const program = createProgram();
        program.draw.mockImplementation(() => {
            throw new Error("encoding failed");
        });
        const mark = renderer.createMark(
            { type: "custom", createProgram: () => program },
            { channels: {} }
        );
        expect(() => renderer.render({ draws: [{ mark }] })).toThrow(
            "encoding failed"
        );
        expect(beginFrame).toHaveBeenCalledOnce();
        expect(endFrame).toHaveBeenCalledOnce();
        expect(renderer.device.queue.submit).not.toHaveBeenCalled();
    });

    test("reuses draw-global CPU staging while capacity is unchanged", () => {
        const { renderer } = createRendererHarness();
        const mark = renderer.createMark(
            { type: "custom", createProgram: () => createProgram() },
            { channels: {} }
        );
        const draw = {
            mark,
            viewport: { x: 2, y: 3, width: 40, height: 30 },
            visibleRange: {
                x1: 4,
                y1: 5,
                x2: 20,
                y2: 25,
                cullX: true,
                cullY: false,
            },
        };
        renderer.render({ draws: [draw] });
        const writes = vi.mocked(renderer.device.queue.writeBuffer);
        const first = writes.mock.calls.at(-1);
        draw.viewport.width = 50;
        renderer.render({ draws: [draw] });
        const second = writes.mock.calls.at(-1);
        expect(second[0]).toBe(first[0]);
        expect(second[2]).toBe(first[2]);
        const floats = new Float32Array(/** @type {ArrayBuffer} */ (second[2]));
        expect(floats[0]).toBe(50);
        expect(Array.from(floats.slice(4, 10))).toEqual([4, 5, 20, 25, 1, 0]);
        expect(second[4]).toBe(256);
    });

    test("clamps physical scissors to the render target", () => {
        const program = createProgram();
        const definition = Object.freeze({
            type: "custom",
            createProgram: vi.fn(() => program),
        });
        const { renderer, pass } = createRendererHarness();
        renderer.canvas = /** @type {HTMLCanvasElement} */ (
            /** @type {unknown} */ ({ width: 99, height: 100 })
        );
        const mark = renderer.createMark(definition, { channels: {} });

        renderer.render({
            draws: [{ mark, scissor: { x: 0, y: 0, width: 100, height: 50 } }],
        });

        expect(pass.setScissorRect).toHaveBeenCalledWith(0, 0, 99, 100);
    });

    test("renders a bounded multisampled group and retains flat picking coordinates", async () => {
        const program = createProgram("multisample");
        const definition = Object.freeze({
            type: "custom",
            createProgram: () => program,
        });
        const { renderer, pass, renderPassDescriptors, transientAcquires } =
            createRendererHarness();
        renderer.canvas.width = 150;
        renderer.canvas.height = 75;
        renderer.updateGlobals({ width: 100, height: 50, dpr: 1.5 });
        const mark = renderer.createMark(definition, { channels: {} });

        renderer.render({
            items: [
                {
                    label: "viewRoot/samples/copy-ratios",
                    bounds: { x: 10.25, y: 5.5, width: 20, height: 10 },
                    opacity: 0.5,
                    items: [
                        {
                            mark,
                            viewport: {
                                x: 10.25,
                                y: 5.5,
                                width: 20,
                                height: 10,
                            },
                            scissor: {
                                x: 12.5,
                                y: 6.25,
                                width: 15.5,
                                height: 7.5,
                            },
                        },
                    ],
                },
            ],
        });

        expect(program.draw).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ sampleCount: 4 })
        );
        expect(transientAcquires).toEqual([
            expect.objectContaining({ width: 31, height: 16, sampleCount: 1 }),
            expect.objectContaining({ width: 31, height: 16, sampleCount: 4 }),
        ]);
        expect(renderPassDescriptors).toHaveLength(2);
        expect(renderPassDescriptors[0].label).toBe(
            "viewRoot/samples/copy-ratios: multisample group pass"
        );
        expect(
            Array.from(renderPassDescriptors[0].colorAttachments)[0]
                .resolveTarget
        ).toBeDefined();
        expect(renderPassDescriptors[1].label).toBe(
            "viewRoot/samples/copy-ratios: group composite pass"
        );
        expect(pass.setViewport).toHaveBeenNthCalledWith(1, 0, 0, 31, 16, 0, 1);
        expect(pass.setScissorRect).toHaveBeenNthCalledWith(1, 3, 1, 24, 12);
        expect(pass.setViewport).toHaveBeenNthCalledWith(
            2,
            15,
            8,
            31,
            16,
            0,
            1
        );
        expect(renderer._renderFrame).toHaveLength(1);

        pass.setViewport.mockClear();
        pass.setScissorRect.mockClear();
        renderer.renderPicking();
        await renderer.pick(15, 10);
        expect(renderer._pickingFrame).toBe(renderer._renderFrame);
        expect(pass.setViewport).toHaveBeenCalledWith(0, 0, 150, 75, 0, 1);
        expect(pass.setScissorRect).toHaveBeenCalledWith(18, 9, 24, 12);
    });

    test("reuses grouped render textures across unchanged frames", () => {
        const program = createProgram("multisample");
        const definition = Object.freeze({
            type: "custom",
            createProgram: () => program,
        });
        const { renderer } = createRendererHarness();
        /** @type {(GPUTexture & {destroy: ReturnType<typeof vi.fn>})[]} */
        const textures = [];
        renderer.device.createTexture = vi.fn(() => {
            const texture =
                /** @type {GPUTexture & {destroy: ReturnType<typeof vi.fn>}} */ (
                    /** @type {unknown} */ ({
                        createView: vi.fn(() => ({})),
                        destroy: vi.fn(),
                    })
                );
            textures.push(texture);
            return texture;
        });
        const mark = renderer.createMark(definition, { channels: {} });
        const frame = {
            items: [
                {
                    bounds: { x: 10, y: 5, width: 20, height: 10 },
                    opacity: 0.5,
                    items: [{ mark }],
                },
            ],
        };

        renderer.render(frame);
        renderer.render(frame);

        expect(renderer.device.createTexture).toHaveBeenCalledTimes(2);
        expect(
            textures.every((texture) => !texture.destroy.mock.calls.length)
        ).toBe(true);

        renderer.destroy();
    });

    test("clamps opaque nested MSAA groups into one accumulation pass", () => {
        const program = createProgram("multisample");
        const definition = Object.freeze({
            type: "custom",
            createProgram: () => program,
        });
        const { renderer, renderPassDescriptors, transientAcquires } =
            createRendererHarness();
        const first = renderer.createMark(definition, { channels: {} });
        const second = renderer.createMark(definition, { channels: {} });
        const bounds = { x: 0, y: 0, width: 100, height: 50 };

        renderer.render({
            items: [
                {
                    bounds,
                    items: [
                        {
                            bounds,
                            opacity: 2,
                            items: [{ mark: first }],
                        },
                        {
                            bounds,
                            opacity: 2,
                            items: [{ mark: second }],
                        },
                    ],
                },
            ],
        });

        expect(transientAcquires).toEqual([
            expect.objectContaining({ sampleCount: 1 }),
            expect.objectContaining({ sampleCount: 4 }),
        ]);
        expect(renderPassDescriptors).toHaveLength(2);
        expect(program.draw).toHaveBeenCalledTimes(2);
    });

    test("composites an MSAA run with the following draw without reordering", () => {
        const firstProgram = createProgram("multisample");
        const middleProgram = createProgram();
        const lastProgram = createProgram("multisample");
        const definition = Object.freeze({
            type: "custom",
            createProgram: vi
                .fn()
                .mockReturnValueOnce(firstProgram)
                .mockReturnValueOnce(middleProgram)
                .mockReturnValueOnce(lastProgram),
        });
        const { renderer, renderPassDescriptors } = createRendererHarness();
        const first = renderer.createMark(definition, { channels: {} });
        const middle = renderer.createMark(definition, { channels: {} });
        const last = renderer.createMark(definition, { channels: {} });

        renderer.render({
            items: [{ mark: first }, { mark: middle }, { mark: last }],
        });

        expect(renderPassDescriptors.map((pass) => pass.label)).toEqual([
            "webgpu-renderer: multisample group pass",
            "webgpu-renderer: main render pass",
            "webgpu-renderer: multisample group pass",
            "webgpu-renderer: group composite pass",
        ]);
        expect(firstProgram.draw.mock.invocationCallOrder[0]).toBeLessThan(
            middleProgram.draw.mock.invocationCallOrder[0]
        );
        expect(middleProgram.draw.mock.invocationCallOrder[0]).toBeLessThan(
            lastProgram.draw.mock.invocationCallOrder[0]
        );
    });

    test("keeps a mixed semantic scope single-sampled around its MSAA child", () => {
        const exonProgram = createProgram("multisample");
        const bodyProgram = createProgram();
        const definition = Object.freeze({
            type: "custom",
            createProgram: vi
                .fn()
                .mockReturnValueOnce(exonProgram)
                .mockReturnValueOnce(bodyProgram),
        });
        const { renderer, renderPassDescriptors, transientAcquires } =
            createRendererHarness();
        const exon = renderer.createMark(definition, { channels: {} });
        const body = renderer.createMark(definition, { channels: {} });
        const bounds = Object.freeze({ x: 0, y: 0, width: 100, height: 50 });
        const scope = Object.freeze({
            label: "viewRoot/transcripts",
            bounds,
            opacity: 0.5,
            items: Object.freeze([
                Object.freeze({
                    bounds,
                    items: Object.freeze([Object.freeze({ mark: exon })]),
                }),
                Object.freeze({ mark: body }),
            ]),
        });
        renderer.render({ items: Object.freeze([scope]) });

        expect(transientAcquires).toEqual([
            expect.objectContaining({ sampleCount: 1 }),
            expect.objectContaining({ sampleCount: 1 }),
            expect.objectContaining({ sampleCount: 4 }),
        ]);
        expect(renderPassDescriptors.map((pass) => pass.label)).toEqual([
            "viewRoot/transcripts: multisample group pass",
            "viewRoot/transcripts: main render pass",
            "viewRoot/transcripts: group composite pass",
        ]);
        expect(exonProgram.draw).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ sampleCount: 4 })
        );
        expect(bodyProgram.draw).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ sampleCount: 1 })
        );

        renderer.render({ items: [{ ...scope, opacity: 1 }] });

        expect(
            renderPassDescriptors.slice(3).map((pass) => pass.label)
        ).toEqual([
            "viewRoot/transcripts: multisample group pass",
            "webgpu-renderer: main render pass",
        ]);
        expect(exonProgram.draw).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({ sampleCount: 4 })
        );
        expect(bodyProgram.draw).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({ sampleCount: 1 })
        );
        expect(exonProgram.draw.mock.invocationCallOrder.at(-1)).toBeLessThan(
            bodyProgram.draw.mock.invocationCallOrder.at(-1)
        );
    });

    test("keeps mixed scope sampling when its direct child is clipped away", () => {
        const coverageProgram = createProgram("multisample");
        const directProgram = createProgram();
        const definition = {
            type: "custom",
            createProgram: vi
                .fn()
                .mockReturnValueOnce(coverageProgram)
                .mockReturnValueOnce(directProgram),
        };
        const { renderer, transientAcquires } = createRendererHarness();
        const coverage = renderer.createMark(definition, { channels: {} });
        const direct = renderer.createMark(definition, { channels: {} });

        renderer.render({
            items: [
                {
                    bounds: { x: 0, y: 0, width: 100, height: 50 },
                    opacity: 0.5,
                    items: [
                        { mark: coverage },
                        {
                            bounds: { x: 200, y: 0, width: 10, height: 10 },
                            items: [{ mark: direct }],
                        },
                    ],
                },
            ],
        });

        expect(transientAcquires.map(({ sampleCount }) => sampleCount)).toEqual(
            [1, 1, 4]
        );
        expect(coverageProgram.draw).toHaveBeenCalledOnce();
        expect(directProgram.draw).not.toHaveBeenCalled();
    });

    test("clips inferred MSAA children to an opaque semantic scope", () => {
        const coverageProgram = createProgram("multisample");
        const directProgram = createProgram();
        const definition = Object.freeze({
            type: "custom",
            createProgram: vi
                .fn()
                .mockReturnValueOnce(coverageProgram)
                .mockReturnValueOnce(directProgram),
        });
        const { renderer, pass, transientAcquires } = createRendererHarness();
        const coverage = renderer.createMark(definition, { channels: {} });
        const direct = renderer.createMark(definition, { channels: {} });

        renderer.render({
            items: [
                {
                    bounds: { x: 10, y: 5, width: 20, height: 10 },
                    items: [{ mark: coverage }, { mark: direct }],
                },
            ],
        });

        expect(transientAcquires).toEqual([
            expect.objectContaining({ width: 40, height: 20, sampleCount: 1 }),
            expect.objectContaining({ width: 40, height: 20, sampleCount: 4 }),
        ]);
        expect(pass.setScissorRect).toHaveBeenNthCalledWith(1, 0, 0, 40, 20);
        expect(pass.setScissorRect).toHaveBeenNthCalledWith(3, 0, 0, 200, 100);
    });

    test("preserves draw order across nested opacity groups", () => {
        const firstProgram = createProgram();
        const nestedProgram = createProgram();
        const lastProgram = createProgram();
        const definition = Object.freeze({
            type: "custom",
            createProgram: vi
                .fn()
                .mockReturnValueOnce(firstProgram)
                .mockReturnValueOnce(nestedProgram)
                .mockReturnValueOnce(lastProgram),
        });
        const { renderer } = createRendererHarness();
        const first = renderer.createMark(definition, { channels: {} });
        const nested = renderer.createMark(definition, { channels: {} });
        const last = renderer.createMark(definition, { channels: {} });
        const bounds = { x: 0, y: 0, width: 100, height: 50 };

        renderer.render({
            items: [
                {
                    bounds,
                    opacity: 0.5,
                    items: [
                        { mark: first },
                        {
                            bounds,
                            opacity: 0.5,
                            items: [{ mark: nested }],
                        },
                        { mark: last },
                    ],
                },
            ],
        });

        expect(firstProgram.draw.mock.invocationCallOrder[0]).toBeLessThan(
            nestedProgram.draw.mock.invocationCallOrder[0]
        );
        expect(nestedProgram.draw.mock.invocationCallOrder[0]).toBeLessThan(
            lastProgram.draw.mock.invocationCallOrder[0]
        );
    });

    test("clamps negative-opacity groups before normalizing their draws", () => {
        const program = createProgram();
        const definition = Object.freeze({
            type: "custom",
            createProgram: () => program,
        });
        const { renderer, transientAcquires } = createRendererHarness();
        const mark = renderer.createMark(definition, { channels: {} });

        renderer.render({
            items: [
                {
                    bounds: { x: 0, y: 0, width: 100, height: 50 },
                    opacity: -1,
                    items: [{ mark }],
                },
            ],
        });

        expect(renderer._renderFrame).toEqual([]);
        expect(program.draw).not.toHaveBeenCalled();
        expect(transientAcquires).toEqual([]);
    });

    test("ignores empty scope bounds before normalizing their draws", () => {
        const program = createProgram("multisample");
        const definition = Object.freeze({
            type: "custom",
            createProgram: () => program,
        });
        const { renderer, transientAcquires } = createRendererHarness();
        const mark = renderer.createMark(definition, { channels: {} });

        renderer.render({
            items: [
                {
                    bounds: { x: 0, y: 0, width: 100, height: 0 },
                    items: [{ mark }],
                },
            ],
        });

        expect(renderer._renderFrame).toEqual([]);
        expect(program.draw).not.toHaveBeenCalled();
        expect(transientAcquires).toEqual([]);
    });

    test("clips nested groups to their parent before compositing", () => {
        const program = createProgram();
        const definition = Object.freeze({
            type: "custom",
            createProgram: () => program,
        });
        const { renderer, pass, transientAcquires } = createRendererHarness();
        const mark = renderer.createMark(definition, { channels: {} });

        renderer.render({
            items: [
                {
                    bounds: { x: 20, y: 10, width: 40, height: 20 },
                    opacity: 0.5,
                    items: [
                        {
                            bounds: { x: 10, y: 5, width: 30, height: 20 },
                            opacity: 0.5,
                            items: [{ mark }],
                        },
                    ],
                },
            ],
        });

        expect(transientAcquires).toEqual([
            expect.objectContaining({ width: 80, height: 40 }),
            expect.objectContaining({ width: 40, height: 30 }),
        ]);
        expect(pass.setScissorRect.mock.calls).toEqual([
            [0, 0, 40, 30],
            [0, 0, 40, 30],
            [40, 20, 80, 40],
        ]);
    });

    test("keeps ordinary frames on the direct single-sample path", () => {
        const program = createProgram();
        const definition = Object.freeze({
            type: "custom",
            createProgram: () => program,
        });
        const { renderer, renderPassDescriptors, transientAcquires } =
            createRendererHarness();
        const mark = renderer.createMark(definition, { channels: {} });

        renderer.render({ items: [{ mark }] });

        expect(transientAcquires).toEqual([]);
        expect(renderPassDescriptors).toHaveLength(1);
        expect(program.draw).toHaveBeenCalledWith(expect.anything(), {
            firstInstance: 0,
            instanceCount: 10,
            sampleCount: 1,
        });
    });

    test("rejects NaN render-scope opacity", () => {
        const { renderer } = createRendererHarness();
        expect(() =>
            renderer.render({
                items: [
                    {
                        bounds: { x: 0, y: 0, width: 10, height: 10 },
                        opacity: NaN,
                        items: [],
                    },
                ],
            })
        ).toThrow("opacity must be a number");
    });

    test("skips zero-sized scissors from empty clipped views", () => {
        const { renderer } = createRendererHarness();
        const program = createProgram();
        const mark = renderer.createMark(
            { type: "custom", createProgram: () => program },
            { channels: {} }
        );
        renderer.render({
            draws: [{ mark, scissor: { x: 0, y: 0, width: 0, height: 50 } }],
        });
        expect(program.draw).not.toHaveBeenCalled();
    });

    test("keeps grouped leaves at compact uniform offsets after clipping", () => {
        const { renderer, pass } = createRendererHarness();
        const program = createProgram();
        const definition = { type: "custom", createProgram: () => program };
        const skipped = renderer.createMark(definition, { channels: {} });
        const visible = renderer.createMark(definition, { channels: {} });
        renderer.render({
            items: [
                {
                    bounds: { x: 0, y: 0, width: 100, height: 50 },
                    opacity: 0.5,
                    items: [
                        {
                            mark: skipped,
                            scissor: { x: 0, y: 0, width: 0, height: 50 },
                        },
                        { mark: visible },
                    ],
                },
            ],
        });
        expect(program.draw).toHaveBeenCalledOnce();
        expect(pass.setBindGroup).toHaveBeenNthCalledWith(
            1,
            0,
            expect.anything(),
            [0]
        );
    });

    test("destroys owned resources exactly once and rejects later work", async () => {
        const firstProgram = createProgram();
        const secondProgram = createProgram();
        const definition = Object.freeze({
            type: "custom",
            createProgram: vi
                .fn()
                .mockReturnValueOnce(firstProgram)
                .mockReturnValueOnce(secondProgram),
        });
        const { renderer } = createRendererHarness();
        renderer.createMark(definition, { channels: {} });
        renderer.createMark(definition, { channels: {} });
        await renderer.pick(1, 2);
        const buffers = vi
            .mocked(renderer.device.createBuffer)
            .mock.results.map((result) => result.value);
        const textures = vi
            .mocked(renderer.device.createTexture)
            .mock.results.map((result) => result.value);
        const msdfAtlasGenerator = renderer._ownResource({ destroy: vi.fn() });

        renderer.destroy();
        renderer.destroy();

        expect(firstProgram.destroy).toHaveBeenCalledOnce();
        expect(secondProgram.destroy).toHaveBeenCalledOnce();
        expect(renderer._marks).toHaveLength(0);
        for (const buffer of buffers)
            expect(buffer.destroy).toHaveBeenCalledOnce();
        for (const texture of textures)
            expect(texture.destroy).toHaveBeenCalledOnce();
        expect(msdfAtlasGenerator.destroy).toHaveBeenCalledOnce();
        expect(renderer.context.unconfigure).toHaveBeenCalledOnce();
        expect(renderer.device.destroy).toHaveBeenCalledOnce();
        expect(() => renderer.render()).toThrow("Renderer has been destroyed.");
        expect(() => renderer.createMark(definition, { channels: {} })).toThrow(
            "Renderer has been destroyed."
        );
    });
});

/** @param {{mapAsync?: () => Promise<unknown>}} [options] */
function createRendererHarness({ mapAsync = async () => {} } = {}) {
    vi.stubGlobal("window", { devicePixelRatio: 2 });
    vi.stubGlobal("GPUMapMode", { READ: 1 });
    const onInvalidate = vi.fn();
    const onDeviceLoss = vi.fn();
    let loseDevice = (/** @type {any} */ _info) => {};
    const lost = new Promise((resolve) => {
        loseDevice = resolve;
    });
    const pass = {
        draw: vi.fn(),
        end: vi.fn(),
        setPipeline: vi.fn(),
        setViewport: vi.fn(),
        setScissorRect: vi.fn(),
        setBindGroup: vi.fn(),
    };
    /** @type {GPUCommandEncoderDescriptor[]} */
    const commandEncoderDescriptors = [];
    /** @type {GPURenderPassDescriptor[]} */
    const renderPassDescriptors = [];
    /** @type {{width: number, height: number, sampleCount: number}[]} */
    const transientAcquires = [];
    /** @type {number[][]} */
    const readbacks = [];
    const pickData = new Uint32Array(1);
    const device = /** @type {GPUDevice} */ (
        /** @type {unknown} */ ({
            lost,
            limits: { ...mockGpuLimits, minUniformBufferOffsetAlignment: 256 },
            createBuffer: vi.fn(
                (/** @type {GPUBufferDescriptor} */ { size, label }) => ({
                    size,
                    label,
                    destroy: vi.fn(),
                    mapAsync,
                    getMappedRange: () => pickData.buffer,
                    unmap: vi.fn(),
                })
            ),
            createBindGroup: vi.fn(() => ({})),
            createBindGroupLayout: vi.fn(() => ({})),
            createShaderModule: vi.fn(() => ({})),
            createPipelineLayout: vi.fn(() => ({})),
            createRenderPipeline: vi.fn(() => ({})),
            createTexture: vi.fn((descriptor) => {
                if (descriptor.label.includes("transient"))
                    transientAcquires.push({
                        ...descriptor.size,
                        sampleCount: descriptor.sampleCount,
                    });
                return { createView: vi.fn(() => ({})), destroy: vi.fn() };
            }),
            createCommandEncoder: (descriptor = {}) => {
                commandEncoderDescriptors.push(descriptor);
                return {
                    beginRenderPass: (
                        /** @type {GPURenderPassDescriptor} */ descriptor
                    ) => {
                        renderPassDescriptors.push(descriptor);
                        return pass;
                    },
                    copyTextureToBuffer: (
                        /** @type {{ origin: {x: number, y: number} }} */ {
                            origin,
                        }
                    ) => {
                        readbacks.push([origin.x, origin.y]);
                        pickData[0] = (origin.x + origin.y) / 2 + 1;
                    },
                    finish: vi.fn(),
                };
            },
            queue: {
                submit: vi.fn(),
                writeBuffer: vi.fn(),
                onSubmittedWorkDone: vi.fn(async () => {}),
            },
            destroy: vi.fn(),
        })
    );
    const canvas = /** @type {HTMLCanvasElement} */ (
        /** @type {unknown} */ ({ width: 200, height: 100 })
    );
    const context = /** @type {GPUCanvasContext} */ (
        /** @type {unknown} */ ({
            configure: vi.fn(),
            getCurrentTexture: () => ({ createView: vi.fn() }),
            unconfigure: vi.fn(),
        })
    );
    const renderer = new Renderer({
        device,
        canvas,
        context,
        format: "rgba8unorm",
        alphaMode: "premultiplied",
        onInvalidate,
        onDeviceLoss,
    });
    renderers.add(renderer);
    return {
        renderer,
        pass,
        commandEncoderDescriptors,
        renderPassDescriptors,
        transientAcquires,
        onInvalidate,
        onDeviceLoss,
        loseDevice,
        readbacks,
    };
}

/** @param {"shader" | "multisample"} [antialiasing] */
function createProgram(antialiasing = "shader") {
    const series = { replace: vi.fn() };
    return {
        antialiasing,
        count: 10,
        drawCount: 10,
        /**
         * @param {number} firstInstance
         * @param {number} instanceCount
         */
        resolveDrawRange: (firstInstance, instanceCount) => ({
            firstInstance,
            instanceCount,
        }),
        getSlotHandles: () => ({
            batchUpdates: vi.fn((update) => update()),
            series,
            scales: {},
            values: {},
            properties: {},
            extraValues: {},
            scalarSlots: {},
            selections: {},
        }),
        replaceSeries: series.replace,
        debugResources: vi.fn(),
        prepareDraw: vi.fn(),
        preparePick: vi.fn(),
        draw: vi.fn(),
        destroy: vi.fn(),
    };
}
