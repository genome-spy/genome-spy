/* global document */

import { expect, test } from "@playwright/test";
import { ensureWebGPU } from "./gpuTestUtils.js";

test("large circle draws preserve visibility and stable paint order", async ({
    page,
}) => {
    await ensureWebGPU(page);
    const result = await page.evaluate(async () => {
        const [
            { createRenderer },
            { pointMark },
            { identityScale },
            { linearScale },
        ] = await Promise.all([
            import("/src/index.js"),
            import("/src/marks/point.js"),
            import("/src/scales/identity.js"),
            import("/src/scales/linear.js"),
        ]);
        const size = 64;
        // Removing the final row also removes the final workgroup.
        const count = 100_097;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        document.body.appendChild(canvas);
        const renderer = await createRenderer(canvas, { format: "rgba8unorm" });
        const { device } = renderer;
        renderer.context.configure({
            device,
            format: renderer.format,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        });
        renderer.updateGlobals({ width: size, height: size, dpr: 1 });
        device.pushErrorScope("validation");
        const readback = device.createBuffer({
            size: 12,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });

        // The visible rows overlap and have distinct colors. Row zero can be
        // omitted to force the ranged fallback without changing the image.
        const x = new Float32Array(count).fill(1000);
        x.set([32, 32, 32, 32, 32, 58], 1);
        x[count - 1] = 44;
        const uniqueId = new Uint32Array(count);
        uniqueId.set([1, 2, 3, 4, 5, 6], 1);
        uniqueId[count - 1] = 7;
        const fill = new Float32Array(count * 4);
        fill.set(
            [
                1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 0,
                1, 1, 1,
            ],
            4
        );
        fill.set([1, 0, 0, 1], (count - 1) * 4);
        const score = new Float32Array(count).fill(1);
        score[5] = 0;
        const visibleRange = {
            x1: 0,
            x2: 56,
            y1: 0,
            y2: size,
            cullX: true,
            cullY: false,
        };
        /** @type {import("../src/index.js").PointMarkConfig} */
        const config = {
            shape: "circle",
            channels: {
                x: { data: x, type: "f32", scale: identityScale() },
                y: { value: 32, scale: identityScale() },
                uniqueId: { data: uniqueId, type: "u32" },
                fill: { data: fill, type: "f32", components: 4 },
                size: { value: 64 },
                fillOpacity: { value: 0.5 },
                strokeWidth: { value: 0 },
            },
            inputs: { score: { data: score, type: "f32" } },
            scalarSlots: { minimum: { value: 0.5, type: "f32" } },
            visibleWhen: {
                compare: ">=",
                left: { input: "score" },
                right: { slot: "minimum" },
            },
        };

        const prototype = GPURenderPassEncoder.prototype;
        const drawIndirect = prototype.drawIndirect;
        const createBuffer = device.createBuffer;
        device.createBuffer = function (descriptor) {
            if (descriptor.label?.endsWith("order draw arguments")) {
                descriptor = {
                    ...descriptor,
                    usage: descriptor.usage | GPUBufferUsage.COPY_SRC,
                };
            }
            return createBuffer.call(this, descriptor);
        };
        /** @type {GPUBuffer | undefined} */
        let indirectArgs;
        let indirect = 0;
        prototype.drawIndirect = function (...args) {
            indirect++;
            indirectArgs = args[0];
            drawIndirect.apply(this, args);
        };
        const computePrototype = GPUComputePassEncoder.prototype;
        const dispatch = computePrototype.dispatchWorkgroups;
        let dispatches = 0;
        computePrototype.dispatchWorkgroups = function (...args) {
            dispatches++;
            dispatch.apply(this, args);
        };

        /** @param {import("../src/index.js").DrawCommand[]} draws */
        const render = async (draws) => {
            indirect = 0;
            renderer.render({ draws, clearColor: [0, 0, 0, 0] });
            const encoder = device.createCommandEncoder();
            const texture = renderer.context.getCurrentTexture();
            for (const [index, px] of [32, 44, 55].entries()) {
                encoder.copyTextureToBuffer(
                    { texture, origin: [px, 32] },
                    { buffer: readback, offset: index * 4 },
                    [1, 1]
                );
            }
            device.queue.submit([encoder.finish()]);
            await readback.mapAsync(GPUMapMode.READ);
            const pixels = Array.from(
                new Uint8Array(readback.getMappedRange())
            );
            readback.unmap();
            return { pixels, indirect };
        };

        try {
            const comparisons = [];
            for (const matching of /** @type {const} */ (["first", "last"])) {
                const mark = renderer.createMark(pointMark, {
                    ...config,
                    order: {
                        matching,
                        when: { selection: "highlight", type: "multi" },
                    },
                });
                const draw = { mark, visibleRange };
                mark.selections.highlight.set(new Uint32Array([1, 3]));
                const compact = await render([draw]);
                renderer.renderPicking({
                    draws: [{ ...draw, compactVisibility: true }],
                });
                const pick = await renderer.pick(32, 32);
                const fallback = await render([{ ...draw, firstInstance: 1 }]);

                // This slice starts after a visible point and ends in a
                // partial workgroup with a visible point in its last lane.
                const range = {
                    ...draw,
                    firstInstance: 2,
                    instanceCount: count - 2,
                };
                const compactRange = {
                    ...range,
                    compactVisibility: /** @type {const} */ ("scissor"),
                };
                const rangeDirect = await render([range]);
                const ranged = await render([compactRange]);
                const beforeShift = dispatches;
                const shifted = await render([
                    { ...compactRange, firstInstance: 1 },
                ]);
                const shiftBuild = dispatches - beforeShift;
                const shiftedDirect = await render([
                    { ...range, firstInstance: 1 },
                ]);
                renderer.renderPicking({ draws: [range] });
                const rangeDirectPick = await renderer.pick(44, 32);
                renderer.renderPicking({ draws: [compactRange] });
                const rangePick = await renderer.pick(44, 32);
                const small = await render([
                    { ...compactRange, instanceCount: 4 },
                ]);

                const repeated = await render([draw, draw]);
                // Reuse the allocated scratch buffers after discarding the last visible row.
                mark.series.replace({
                    x: x.subarray(0, count - 1),
                    uniqueId: uniqueId.subarray(0, count - 1),
                    fill: fill.subarray(0, (count - 1) * 4),
                    score: score.subarray(0, count - 1),
                });
                const shrunk = await render([draw]);
                mark.selections.highlight.set(new Uint32Array(0));
                const inactive = await render([draw]);
                comparisons.push({
                    compact,
                    pick,
                    fallback,
                    shrunk,
                    rangeDirect,
                    ranged,
                    shiftedDirect,
                    shifted,
                    shiftBuild,
                    rangeDirectPick,
                    rangePick,
                    small: small.indirect,
                    repeated: repeated.indirect,
                    inactive: inactive.indirect,
                });
            }

            const xScale = renderer.createSharedScale(
                linearScale({ domain: [0, size], range: [0, size] })
            );
            if (!xScale) throw new Error("Expected a shared linear scale.");
            const minPickingSize = new Float32Array(count).fill(2);
            minPickingSize[6] = 20;
            const mark = renderer.createMark(pointMark, {
                ...config,
                channels: {
                    ...config.channels,
                    x: { data: x, type: "f32", scale: xScale },
                    minPickingSize: { data: minPickingSize, type: "f32" },
                },
            });
            const draw = { mark, visibleRange, compactVisibility: true };
            const direct = await render([
                { ...draw, compactVisibility: false },
            ]);
            dispatches = 0;
            const compact = await render([draw]);
            const firstBuild = dispatches;
            const cached = await render([draw]);
            renderer.renderPicking({ draws: [draw] });
            const picked = await renderer.pick(32, 32);
            const afterPicking = dispatches;

            // Only the enlarged picking quad reaches the viewport. The visual
            // draw must build a list that the pick pass can reuse.
            const edgeDraw = {
                ...draw,
                firstInstance: 1,
                visibleRange: undefined,
                compactVisibility: /** @type {const} */ ("scissor"),
                viewport: { x: 5, y: 2, width: size, height: size },
                scissor: { x: 5, y: 2, width: 50, height: size - 2 },
            };
            await render([edgeDraw]);
            if (!indirectArgs) throw new Error("Expected a compacted draw.");
            const encoder = device.createCommandEncoder();
            encoder.copyBufferToBuffer(indirectArgs, 4, readback, 0, 4);
            device.queue.submit([encoder.finish()]);
            await readback.mapAsync(GPUMapMode.READ, 0, 4);
            const edgeInstances = new Uint32Array(
                readback.getMappedRange(0, 4)
            )[0];
            readback.unmap();
            const beforeEdgePicking = dispatches;
            renderer.renderPicking({ draws: [edgeDraw] });
            const edgePick = await renderer.pick(54, 34);
            const edgePickBuild = dispatches - beforeEdgePicking;

            // Pan at the same zoom and viewport so the edge point moves inward.
            xScale.update({ domain: [14, size + 14] });
            const panned = await render([draw]);
            const pannedDirect = await render([
                { ...draw, compactVisibility: false },
            ]);
            xScale.update({ domain: [0, size] });

            // Local (44,32) maps to (32,32) while the other rows move
            // outside the narrow horizontal scissor. The GPU culls in local axes.
            const turned = {
                ...draw,
                orientation: /** @type {const} */ ("rotate-90-ccw"),
                compactVisibility: /** @type {const} */ ("scissor"),
                viewport: { x: 0, y: 16, width: 40, height: 60 },
                scissor: { x: 0, y: 28, width: 64, height: 8 },
            };
            const rotated = await render([turned]);
            renderer.renderPicking({ draws: [turned] });
            const rotatedPick = await renderer.pick(32, 32);

            const beforeViewport = dispatches;
            renderer.renderPicking({
                draws: [{ ...draw, visibleRange: { ...visibleRange, x2: 38 } }],
            });
            const viewportPick = await renderer.pick(44, 32);
            const viewportBuild = dispatches - beforeViewport;

            mark.scalarSlots.minimum.set(2);
            const thresholdPick = await renderer.pick(32, 32);
            mark.scalarSlots.minimum.set(0.5);
            const restored = await renderer.pick(32, 32);
            mark.series.replace({
                x,
                uniqueId,
                fill,
                minPickingSize,
                score: new Float32Array(count),
            });
            const changedData = await renderer.pick(32, 32);
            const repeated = await render([
                draw,
                { mark, firstInstance: 1, instanceCount: 2 },
            ]);
            const validation = await device.popErrorScope();
            return {
                comparisons,
                visibility: {
                    direct,
                    compact,
                    cached,
                    picked,
                    firstBuild,
                    afterPicking,
                    edgeInstances,
                    edgePick,
                    edgePickBuild,
                    rotated,
                    rotatedPick,
                    panned,
                    pannedDirect,
                    viewportPick,
                    viewportBuild,
                    thresholdPick,
                    restored,
                    changedData,
                    repeated: repeated.indirect,
                },
                validation: validation?.message,
            };
        } finally {
            device.createBuffer = createBuffer;
            prototype.drawIndirect = drawIndirect;
            computePrototype.dispatchWorkgroups = dispatch;
            readback.destroy();
            renderer.destroy();
            canvas.remove();
        }
    });

    expect(result.validation).toBeUndefined();
    for (const {
        compact,
        fallback,
        shrunk,
        pick,
        rangeDirect,
        ranged,
        shiftedDirect,
        shifted,
        shiftBuild,
        rangeDirectPick,
        rangePick,
        small,
        repeated,
        inactive,
    } of result.comparisons) {
        expect(compact).toEqual({ pixels: fallback.pixels, indirect: 1 });
        expect(fallback.indirect).toBe(0);
        expect(ranged).toEqual({ pixels: rangeDirect.pixels, indirect: 1 });
        expect(shifted).toEqual({
            pixels: shiftedDirect.pixels,
            indirect: 1,
        });
        expect(shifted.pixels).not.toEqual(ranged.pixels);
        expect(shiftBuild).toBe(3);
        expect(rangePick).toBe(rangeDirectPick);
        expect(rangePick).toBe(7);
        expect(small).toBe(0);
        // The cyan circle's center is beyond x2, and its visible edge remains.
        expect(compact.pixels.slice(4)).toEqual([
            128, 0, 0, 128, 0, 128, 128, 128,
        ]);
        expect(shrunk).toEqual({
            pixels: [
                ...compact.pixels.slice(0, 4),
                0,
                0,
                0,
                0,
                ...compact.pixels.slice(8),
            ],
            indirect: 1,
        });
        expect(pick).toBe(4);
        expect(repeated).toBe(0);
        expect(inactive).toBe(0);
    }
    expect(result.comparisons[0].compact.pixels).not.toEqual(
        result.comparisons[1].compact.pixels
    );
    expect(result.visibility).toMatchObject({
        compact: { pixels: result.visibility.direct.pixels, indirect: 1 },
        cached: { pixels: result.visibility.direct.pixels, indirect: 1 },
        picked: 4,
        firstBuild: 3,
        afterPicking: 3,
        edgeInstances: 6,
        edgePick: 6,
        edgePickBuild: 0,
        rotatedPick: 7,
        viewportPick: null,
        viewportBuild: 3,
        thresholdPick: null,
        restored: 4,
        changedData: null,
        repeated: 0,
    });
    expect(result.visibility.rotated).toEqual({
        pixels: [128, 0, 0, 128, 0, 0, 0, 0, 0, 0, 0, 0],
        indirect: 1,
    });
    expect(result.visibility.panned).toEqual({
        pixels: result.visibility.pannedDirect.pixels,
        indirect: 1,
    });
    expect(result.visibility.pannedDirect.pixels.slice(4, 8)).toEqual([
        0, 128, 128, 128,
    ]);
});
