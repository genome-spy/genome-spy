/* global document, window */

import { expect, test } from "@playwright/test";
import { scaleLinear } from "d3-scale";

import { ensureWebGPU } from "./gpuTestUtils.js";

test("fixed circles keep the analytic path without MSDF resources", async ({
    page,
}) => {
    await ensureWebGPU(page);

    const result = await page.evaluate(async () => {
        const [
            { createRenderer },
            { pointMark },
            { linearScale },
            { indexScale },
        ] = await Promise.all([
            import("/src/index.js"),
            import("/src/marks/point.js"),
            import("/src/scales/linear.js"),
            import("/src/scales/index.js"),
        ]);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 64;
        document.body.appendChild(canvas);
        const renderer = await createRenderer(canvas, { format: "rgba8unorm" });
        renderer.context.configure({
            device: renderer.device,
            format: renderer.format,
            alphaMode: "premultiplied",
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        });
        renderer.updateGlobals({ width: 64, height: 64, dpr: 1 });
        renderer.device.pushErrorScope("validation");
        // The small offsets would disappear if the position stream lost precision.
        const start = 2 ** 32;
        // The same column supplies geometry and opacity.
        const positionAndOpacity = new Float32Array([0.5, 0.5]);
        const handle = renderer.createMark(pointMark, {
            shape: "circle",
            channels: {
                uniqueId: { data: new Uint32Array([99, 41]), type: "u32" },
                x: {
                    data: new Float64Array([start, start + 32]),
                    type: "u32",
                    inputComponents: 2,
                    scale: indexScale({
                        domain: [start, start + 64],
                        range: [0, 64],
                        band: 0,
                    }),
                },
                y: {
                    data: positionAndOpacity,
                    type: "f32",
                    scale: linearScale({ domain: [0, 1], range: [0, 64] }),
                },
                opacity: { data: positionAndOpacity, type: "f32" },
                size: { value: 400 },
                fill: { value: [1, 0, 0, 1] },
                strokeOpacity: { value: 0 },
            },
        });
        renderer.render({
            draws: [{ mark: handle, firstInstance: 1, instanceCount: 1 }],
            clearColor: { r: 0, g: 0, b: 0, a: 0 },
        });
        const buffer = renderer.device.createBuffer({
            size: 64 * 64 * 4,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const encoder = renderer.device.createCommandEncoder();
        encoder.copyTextureToBuffer(
            { texture: renderer.context.getCurrentTexture() },
            { buffer, bytesPerRow: 256 },
            { width: 64, height: 64 }
        );
        renderer.device.queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);
        const data = new Uint8Array(buffer.getMappedRange());
        // Cover both triangles and their shared diagonal without double blending.
        const positions = [
            [28, 28],
            [36, 28],
            [28, 36],
            [36, 36],
            [32, 32],
            [44, 44],
        ];
        const pixels = positions.map(([x, y]) =>
            Array.from(data.slice((y * 64 + x) * 4, (y * 64 + x) * 4 + 4))
        );
        buffer.unmap();
        buffer.destroy();
        const picks = [];
        for (const [x, y] of positions) picks.push(await renderer.pick(x, y));
        // Shrinking a retained series reuses its allocation and relocates rows.
        const retained = positionAndOpacity.subarray(0, 1);
        handle.series.replace({
            y: retained,
            opacity: retained,
            uniqueId: new Uint32Array([57]),
            x: new Float64Array([start + 33]),
        });
        renderer.render({ draws: [{ mark: handle }] });
        const retainedPick = await renderer.pick(33, 32);
        const validation = await renderer.device.popErrorScope();
        const program = renderer._marks.get(handle.markId);
        const result = {
            program: program.constructor.name,
            pixels,
            picks,
            retainedPick,
            validation: validation?.message,
        };
        renderer.destroy();
        canvas.remove();
        return result;
    });

    expect(result).toEqual({
        program: "PointProgram",
        pixels: Array.from({ length: 5 }, () => [128, 0, 0, 128]).concat([
            [0, 0, 0, 0],
        ]),
        picks: [41, 41, 41, 41, 41, null],
        retainedPick: 57,
        validation: undefined,
    });
});

test("moves a high-precision index datum through its retained value slot", async ({
    page,
}) => {
    await ensureWebGPU(page);
    const result = await page.evaluate(async () => {
        const [
            { createRenderer },
            { pointMark },
            { indexScale },
            { identityScale },
        ] = await Promise.all([
            import("/src/index.js"),
            import("/src/marks/point.js"),
            import("/src/scales/index.js"),
            import("/src/scales/identity.js"),
        ]);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 64;
        document.body.appendChild(canvas);
        const renderer = await createRenderer(canvas);
        renderer.updateGlobals({ width: 64, height: 64, dpr: 1 });
        renderer.device.pushErrorScope("validation");
        const start = 2 ** 32;
        const packed = new Uint32Array([1048576, 16]);
        const mark = renderer.createMark(pointMark, {
            shape: "circle",
            channels: {
                uniqueId: { value: 42, type: "u32" },
                x: {
                    value: packed,
                    type: "u32",
                    inputComponents: 2,
                    dynamic: true,
                    scale: indexScale({
                        domain: [start, start + 64],
                        range: [0, 64],
                        band: 0,
                    }),
                },
                y: { value: 32, scale: identityScale() },
                size: { value: 64 },
                fill: { value: [1, 0, 0, 1] },
                strokeOpacity: { value: 0 },
            },
        });
        renderer.render({ draws: [{ mark }] });
        const before = await Promise.all([
            renderer.pick(16, 32),
            renderer.pick(48, 32),
        ]);
        mark.batchUpdates(() => {
            packed[1] = 48;
            mark.values.x.set(packed);
            packed.fill(0);
        });
        renderer.render({ draws: [{ mark }] });
        const after = await Promise.all([
            renderer.pick(16, 32),
            renderer.pick(48, 32),
        ]);
        const validation = await renderer.device.popErrorScope();
        renderer.destroy();
        canvas.remove();
        return { before, after, validation: validation?.message };
    });
    expect(result).toEqual({
        before: [42, null],
        after: [null, 42],
        validation: undefined,
    });
});

test("fixed named and SVG point shapes use the shared path program", async ({
    page,
}) => {
    await ensureWebGPU(page);

    const result = await page.evaluate(async () => {
        const [{ createRenderer }, { pointMark }, { linearScale }] =
            await Promise.all([
                import("/src/index.js"),
                import("/src/marks/point.js"),
                import("/src/scales/linear.js"),
            ]);
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 64;
        document.body.appendChild(canvas);
        const renderer = await createRenderer(canvas);
        renderer.updateGlobals({ width: 64, height: 64, dpr: 1 });
        const channels = {
            uniqueId: { data: new Uint32Array([23]), type: "u32" },
            x: {
                value: 32,
                scale: linearScale({ domain: [0, 64], range: [0, 64] }),
            },
            y: {
                value: 32,
                scale: linearScale({ domain: [0, 64], range: [0, 64] }),
            },
            size: { value: 400 },
            strokeOpacity: { value: 0 },
        };
        const named = renderer.createMark(pointMark, {
            shape: "square",
            channels,
        });
        renderer.createMark(pointMark, {
            shape: "M-1-1H1V1H-1Z",
            channels,
        });
        const programs = Array.from(renderer._marks.values());
        renderer.render({ draws: [{ mark: named }] });
        await renderer.device.queue.onSubmittedWorkDone();
        const corner = await renderer.pick(40, 40);
        const result = {
            programs: programs.map((program) => program.constructor.name),
            sharedAtlas:
                programs[0]._extraTextures.get("pathAtlas").texture ===
                programs[1]._extraTextures.get("pathAtlas").texture,
            corner,
        };
        renderer.destroy();
        canvas.remove();
        return result;
    });

    expect(result).toEqual({
        programs: ["PathPointProgram", "PathPointProgram"],
        sharedAtlas: true,
        corner: 23,
    });
});

test("retained scale updates keep rendered WGSL mapping aligned with d3", async ({
    page,
}) => {
    await ensureWebGPU(page);

    const value = 0.75;
    const initialX = scaleLinear().domain([0, 1]).range([0, 64])(value);
    const updatedX = scaleLinear().domain([0, 3]).range([0, 32])(value);
    const picks = await page.evaluate(
        async ({ value, initialX, updatedX }) => {
            const [{ createRenderer }, { pointMark }, { linearScale }] =
                await Promise.all([
                    import("/src/index.js"),
                    import("/src/marks/point.js"),
                    import("/src/scales/linear.js"),
                ]);

            const canvas = document.createElement("canvas");
            canvas.width = 128;
            canvas.height = 128;
            document.body.appendChild(canvas);

            const renderer = await createRenderer(canvas);
            renderer.updateGlobals({ width: 64, height: 64, dpr: 2 });
            const handle = renderer.createMark(pointMark, {
                count: 1,
                channels: {
                    uniqueId: { data: new Uint32Array([41]), type: "u32" },
                    x: {
                        data: new Float32Array([value]),
                        type: "f32",
                        scale: linearScale({
                            domain: [0, 1],
                            range: [0, 64],
                        }),
                    },
                    y: {
                        value: 0.5,
                        scale: linearScale({
                            domain: [0, 1],
                            range: [0, 64],
                        }),
                    },
                    size: { value: 16 },
                },
            });

            renderer.render({ draws: [{ mark: handle }] });
            await renderer.device.queue.onSubmittedWorkDone();
            const before = await renderer.pick(initialX, 32);

            handle.scales.x.setDomain([0, 3]);
            handle.scales.x.setRange([0, 32]);
            renderer.render({ draws: [{ mark: handle }] });
            await renderer.device.queue.onSubmittedWorkDone();
            const stale = await renderer.pick(initialX, 32);
            const updated = await renderer.pick(updatedX, 32);

            renderer.destroy();
            canvas.remove();
            return { before, stale, updated };
        },
        { value, initialX, updatedX }
    );

    expect(picks).toEqual({ before: 41, stale: null, updated: 41 });
});

test("one retained point mark renders into two draw occurrences", async ({
    page,
}) => {
    await ensureWebGPU(page);

    const pickedIds = await page.evaluate(async () => {
        const [{ createRenderer }, { pointMark }, { linearScale }] =
            await Promise.all([
                import("/src/index.js"),
                import("/src/marks/point.js"),
                import("/src/scales/linear.js"),
            ]);

        const canvas = document.createElement("canvas");
        canvas.width = 128;
        canvas.height = 128;
        document.body.appendChild(canvas);

        const renderer = await createRenderer(canvas);
        renderer.updateGlobals({ width: 64, height: 64, dpr: 2 });
        const handle = renderer.createMark(pointMark, {
            count: 2,
            channels: {
                uniqueId: {
                    data: new Uint32Array([41, 42]),
                    type: "u32",
                },
                x: {
                    data: new Float32Array([0.5, 0.5]),
                    type: "f32",
                    scale: linearScale({ domain: [0, 1], range: [0, 32] }),
                },
                y: {
                    data: new Float32Array([0.5, 0.5]),
                    type: "f32",
                    scale: linearScale({ domain: [0, 1], range: [0, 64] }),
                },
                size: { value: 400 },
            },
        });

        renderer.render({
            draws: [
                {
                    mark: handle,
                    viewport: { x: 0, y: 0, width: 32, height: 64 },
                    scissor: { x: 0, y: 0, width: 32, height: 64 },
                    firstInstance: 0,
                    instanceCount: 1,
                },
                {
                    mark: handle,
                    viewport: { x: 32, y: 0, width: 32, height: 64 },
                    scissor: { x: 32, y: 0, width: 32, height: 64 },
                    firstInstance: 1,
                    instanceCount: 1,
                },
            ],
        });
        await renderer.device.queue.onSubmittedWorkDone();
        const ids = [await renderer.pick(16, 32), await renderer.pick(48, 32)];
        renderer.destroy();
        canvas.remove();
        return ids;
    });

    expect(pickedIds).toEqual([41, 42]);
});

test("visibility predicates cull point instances from rendering and picking", async ({
    page,
}) => {
    await ensureWebGPU(page);

    await page.evaluate(async () => {
        const [{ createRenderer }, { pointMark }, { linearScale }] =
            await Promise.all([
                import("/src/index.js"),
                import("/src/marks/point.js"),
                import("/src/scales/linear.js"),
            ]);

        const canvas = document.createElement("canvas");
        canvas.width = 128;
        canvas.height = 128;
        canvas.dataset.test = "visibility-point";
        document.body.appendChild(canvas);

        const renderer = await createRenderer(canvas);
        renderer.updateGlobals({ width: 64, height: 64, dpr: 2 });
        const handle = renderer.createMark(pointMark, {
            count: 2,
            channels: {
                uniqueId: {
                    data: new Uint32Array([41, 42]),
                    type: "u32",
                },
                x: {
                    data: new Float32Array([0.25, 0.75]),
                    type: "f32",
                    scale: linearScale({ domain: [0, 1], range: [0, 64] }),
                },
                y: {
                    value: 0.5,
                    scale: linearScale({ domain: [0, 1], range: [0, 64] }),
                },
                size: { value: 400 },
            },
            inputs: {
                score: { data: new Float32Array([0.25, 0.75]), type: "f32" },
            },
            scalarSlots: {
                threshold: { value: 0.5, type: "f32" },
            },
            visibleWhen: {
                compare: ">=",
                left: { input: "score" },
                right: { slot: "threshold" },
            },
        });

        renderer.render({ draws: [{ mark: handle }] });
        await renderer.device.queue.onSubmittedWorkDone();
        window.__visibilityPointRenderer = renderer;
        window.__visibilityPointHandle = handle;
    });

    const visibleFramebuffer = await page
        .locator('canvas[data-test="visibility-point"]')
        .screenshot();
    const pickedIds = await page.evaluate(async () => {
        const renderer = window.__visibilityPointRenderer;
        const handle = window.__visibilityPointHandle;
        const ids = [await renderer.pick(16, 32), await renderer.pick(48, 32)];
        handle.scalarSlots.threshold.set(Infinity);
        renderer.render({ draws: [{ mark: handle }] });
        await renderer.device.queue.onSubmittedWorkDone();
        const afterInfinity = [
            await renderer.pick(16, 32),
            await renderer.pick(48, 32),
        ];
        return { ids, afterInfinity };
    });
    const hiddenFramebuffer = await page
        .locator('canvas[data-test="visibility-point"]')
        .screenshot();
    await page.evaluate(() => {
        window.__visibilityPointRenderer.destroy();
        document.querySelector('canvas[data-test="visibility-point"]').remove();
    });

    expect(pickedIds).toEqual({
        ids: [null, 42],
        afterInfinity: [null, null],
    });
    expect(visibleFramebuffer).not.toEqual(hiddenFramebuffer);
});

for (const dpr of [1, 2]) {
    test(`negative circles cannot steal picks at DPR ${dpr}`, async ({
        page,
    }) => {
        await ensureWebGPU(page);
        const result = await page.evaluate(async (dpr) => {
            const [{ createRenderer }, { pointMark }, { identityScale }] =
                await Promise.all([
                    import("/src/index.js"),
                    import("/src/marks/point.js"),
                    import("/src/scales/identity.js"),
                ]);
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 64 * dpr;
            document.body.append(canvas);
            const renderer = await createRenderer(canvas);
            renderer.updateGlobals({ width: 64, height: 64, dpr });
            renderer.device.pushErrorScope("validation");
            const config = {
                shape: "circle",
                channels: {
                    x: { value: 32.25, scale: identityScale() },
                    y: { value: 32.25, scale: identityScale() },
                    size: { value: 64, dynamic: true },
                    uniqueId: { value: 17, type: "u32" },
                    strokeWidth: { value: 2 },
                    minPickingSize: { value: 2, dynamic: true },
                },
            };
            const visible = renderer.createMark(pointMark, config);
            // A later invalid occurrence must not replace the valid datum underneath it.
            const invalid = renderer.createMark(pointMark, {
                ...config,
                channels: {
                    ...config.channels,
                    size: { value: -1, dynamic: true },
                    uniqueId: { value: 18, type: "u32" },
                },
            });
            const paint = async (marks) => {
                renderer.render({ items: marks.map((mark) => ({ mark })) });
                await renderer.device.queue.onSubmittedWorkDone();
                return canvas.toDataURL("image/png");
            };
            try {
                const empty = await paint([]);
                const baseline = await paint([visible]);
                const alone = await renderer.pick(32.25, 32.25);
                const negative = await paint([visible, invalid]);
                const negativePick = await renderer.pick(32.25, 32.25);
                invalid.values.size.set(0);
                await paint([visible, invalid]);
                const zeroPick = await renderer.pick(32.25, 32.25);
                invalid.values.size.set(16);
                await paint([visible, invalid]);
                const positivePick = await renderer.pick(32.25, 32.25);
                invalid.values.size.set(4);
                invalid.values.minPickingSize.set(14);
                await paint([visible, invalid]);
                const enlargedPick = await renderer.pick(37.25, 32.25);
                invalid.values.size.set(-1);
                const restored = await paint([visible, invalid]);
                const restoredPick = await renderer.pick(32.25, 32.25);
                await paint([invalid]);
                const emptyPick = await renderer.pick(32.25, 32.25);
                return {
                    alone,
                    negativePick,
                    zeroPick,
                    positivePick,
                    restoredPick,
                    enlargedPick,
                    emptyPick,
                    visible: baseline !== empty,
                    unchanged: baseline === negative && baseline === restored,
                    validation: await renderer.device.popErrorScope(),
                };
            } finally {
                renderer.destroy();
                canvas.remove();
            }
        }, dpr);
        expect(result).toEqual({
            alone: 17,
            negativePick: 17,
            zeroPick: 18,
            positivePick: 18,
            restoredPick: 17,
            enlargedPick: 18,
            emptyPick: null,
            visible: true,
            unchanged: true,
            validation: null,
        });
    });
}
