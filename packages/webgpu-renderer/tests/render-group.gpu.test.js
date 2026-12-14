/* global document, GPUBufferUsage, GPUMapMode, GPUTextureUsage */

import { expect, test } from "@playwright/test";

import { ensureWebGPU } from "./gpuTestUtils.js";

test("nested group opacity preserves MSAA overlap and subsequent draws", async ({
    page,
}) => {
    await ensureWebGPU(page);

    const pixels = await page.evaluate(async () => {
        const [
            { createRenderer },
            { rectMark },
            { pointMark },
            { identityScale },
        ] = await Promise.all([
            import("/src/index.js"),
            import("/src/marks/rect.js"),
            import("/src/marks/point.js"),
            import("/src/scales/identity.js"),
        ]);
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 64;
        document.body.appendChild(canvas);
        const renderer = await createRenderer(canvas);
        renderer.context.configure({
            device: renderer.device,
            format: renderer.format,
            alphaMode: "premultiplied",
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        });
        renderer.updateGlobals({ width: 32, height: 32, dpr: 2 });

        const createRect = (x, y, x2, y2, fill) =>
            renderer.createMark(rectMark, {
                count: 1,
                channels: {
                    x: { value: x, scale: identityScale() },
                    y: { value: y, scale: identityScale() },
                    x2: { value: x2, scale: identityScale() },
                    y2: { value: y2, scale: identityScale() },
                    fill: { value: fill },
                    strokeWidth: { value: 0 },
                },
            });
        const viewport = { x: 4, y: 4, width: 24, height: 24 };
        const red = createRect(0, 0, 16, 16, [1, 0, 0, 1]);
        const blue = createRect(8, 8, 24, 24, [0, 0, 1, 1]);
        const point = renderer.createMark(pointMark, {
            shape: "circle",
            channels: {
                x: { value: 16, scale: identityScale() },
                y: { value: 16, scale: identityScale() },
                size: { value: 16 },
                fill: { value: [0, 1, 0, 1] },
                strokeWidth: { value: 0 },
            },
        });
        const canvasTexture = renderer.context.getCurrentTexture();
        renderer.device.pushErrorScope("validation");
        renderer.render({
            clearColor: { r: 0, g: 0, b: 0, a: 0 },
            items: [
                {
                    bounds: { x: 2, y: 2, width: 28, height: 28 },
                    opacity: 0.5,
                    items: [
                        {
                            bounds: viewport,
                            opacity: 0.5,
                            items: [
                                { mark: red, viewport },
                                { mark: blue, viewport },
                                // This scissor misses the entire cropped target.
                                {
                                    mark: red,
                                    viewport,
                                    scissor: {
                                        x: 29,
                                        y: 29,
                                        width: 2,
                                        height: 2,
                                    },
                                },
                            ],
                        },
                        { mark: point },
                    ],
                },
            ],
        });
        const readback = renderer.device.createBuffer({
            size: 256 * 64,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const encoder = renderer.device.createCommandEncoder();
        encoder.copyTextureToBuffer(
            { texture: canvasTexture },
            { buffer: readback, bytesPerRow: 256 },
            { width: 64, height: 64 }
        );
        renderer.device.queue.submit([encoder.finish()]);
        await renderer.device.queue.onSubmittedWorkDone();
        const validationError = await renderer.device.popErrorScope();
        await readback.mapAsync(GPUMapMode.READ);
        const bytes = new Uint8Array(readback.getMappedRange());
        const read = (x, y) => {
            const offset = y * 256 + x * 4;
            const pixel = Array.from(bytes.subarray(offset, offset + 4));
            return renderer.format.startsWith("bgra")
                ? [pixel[2], pixel[1], pixel[0], pixel[3]]
                : pixel;
        };
        const result = {
            validationError: validationError?.message ?? null,
            red: read(12, 12),
            overlap: read(38, 38),
            point: read(32, 32),
            empty: read(2, 2),
        };
        readback.unmap();
        readback.destroy();
        renderer.destroy();
        canvas.remove();
        return result;
    });

    expect(pixels.validationError).toBeNull();
    expect(pixels.red).toEqual([64, 0, 0, 64]);
    expect(pixels.overlap).toEqual([0, 0, 64, 64]);
    expect(pixels.point).toEqual([0, 128, 0, 128]);
    expect(pixels.empty).toEqual([0, 0, 0, 0]);
});

test("dynamic plain rectangle retains shader edge coverage", async ({
    page,
}) => {
    await ensureWebGPU(page);

    const pixels = await page.evaluate(async () => {
        const [{ createRenderer }, { rectMark }, { identityScale }] =
            await Promise.all([
                import("/src/index.js"),
                import("/src/marks/rect.js"),
                import("/src/scales/identity.js"),
            ]);
        const canvas = document.createElement("canvas");
        canvas.width = 32;
        canvas.height = 32;
        document.body.appendChild(canvas);
        const renderer = await createRenderer(canvas);
        renderer.context.configure({
            device: renderer.device,
            format: renderer.format,
            alphaMode: "premultiplied",
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        });
        renderer.updateGlobals({ width: 32, height: 32, dpr: 1 });

        const rect = renderer.createMark(rectMark, {
            count: 1,
            channels: {
                x: { value: 8.25, scale: identityScale() },
                y: { value: 8, scale: identityScale() },
                x2: { value: 24, scale: identityScale() },
                y2: { value: 24, scale: identityScale() },
                fill: { value: [1, 1, 1, 1] },
                strokeWidth: { value: 0, dynamic: true },
            },
        });
        const canvasTexture = renderer.context.getCurrentTexture();
        renderer.device.pushErrorScope("validation");
        renderer.render({
            clearColor: { r: 0, g: 0, b: 0, a: 0 },
            items: [{ mark: rect }],
        });
        const readback = renderer.device.createBuffer({
            size: 256 * 32,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const encoder = renderer.device.createCommandEncoder();
        encoder.copyTextureToBuffer(
            { texture: canvasTexture },
            { buffer: readback, bytesPerRow: 256 },
            { width: 32, height: 32 }
        );
        renderer.device.queue.submit([encoder.finish()]);
        await renderer.device.queue.onSubmittedWorkDone();
        const validationError = await renderer.device.popErrorScope();
        await readback.mapAsync(GPUMapMode.READ);
        const bytes = new Uint8Array(readback.getMappedRange());
        const alpha = (x, y) => bytes[y * 256 + x * 4 + 3];
        const result = {
            validationError: validationError?.message ?? null,
            outside: alpha(7, 12),
            edge: alpha(8, 12),
            inside: alpha(12, 12),
        };
        readback.unmap();
        readback.destroy();
        renderer.destroy();
        canvas.remove();
        return result;
    });

    expect(pixels.validationError).toBeNull();
    expect(pixels.outside).toBe(0);
    expect(pixels.edge).toBeGreaterThan(0);
    expect(pixels.edge).toBeLessThan(255);
    expect(pixels.inside).toBe(255);
});
