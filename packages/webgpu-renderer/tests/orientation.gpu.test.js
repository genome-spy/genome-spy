/* global document */
import { expect, test } from "@playwright/test";
import { ensureWebGPU } from "./gpuTestUtils.js";

test("one retained triangle turns with its draw through clipping, opacity, picking and export", async ({
    page,
}) => {
    await ensureWebGPU(page);
    const result = await page.evaluate(async () => {
        const { createRenderer } = await import("/src/index.js");
        const { pointMark } = await import("/src/marks/point.js");
        const { identityScale } = await import("/src/scales/identity.js");
        const canvas = document.createElement("canvas");
        canvas.width = 240;
        canvas.height = 160;
        const renderer = await createRenderer(canvas);
        renderer.updateGlobals({ width: 240, height: 160, dpr: 1 });
        const mark = renderer.createMark(pointMark, {
            shape: "triangle-right",
            channels: {
                uniqueId: { data: new Uint32Array([23]), type: "u32" },
                x: { value: 80, scale: identityScale() },
                y: { value: 20, scale: identityScale() },
                size: { value: 900 },
                fill: { value: [1, 0, 0, 1] },
                strokeOpacity: { value: 0 },
            },
        });
        const normal = {
            mark,
            viewport: { x: 20, y: 10, width: 120, height: 40 },
        };
        const turned = {
            mark,
            viewport: { x: 176, y: 26, width: 40, height: 120 },
            orientation: "rotate-90-ccw",
            scissor: { x: 190, y: 0, width: 50, height: 160 },
        };
        const frame = {
            items: [
                normal,
                { bounds: turned.viewport, opacity: 0.5, items: [turned] },
            ],
        };
        renderer.render(frame);
        const hits = await Promise.all(
            [
                [100, 30],
                [196, 66],
                [80, 20],
                [189, 72],
            ].map(([x, y]) => renderer.pick(x, y))
        );
        const output = document.createElement("canvas");
        output.width = 480;
        output.height = 320;
        const target = renderer.createDetachedTarget(output, {
            width: 240,
            height: 160,
            dpr: 2,
        });
        target.render(frame);
        await target.onSubmittedWorkDone();
        const ctx = new OffscreenCanvas(480, 320).getContext("2d");
        ctx.drawImage(output, 0, 0);
        const red = (x, y) => {
            const [r, , b] = ctx.getImageData(2 * x, 2 * y, 1, 1).data;
            return r - b;
        };
        const pixels = [
            red(100, 30),
            red(196, 66),
            red(189, 72),
            red(204, 73),
            red(204, 58),
        ];
        target.destroy();
        renderer.destroy();
        return { hits, pixels };
    });
    expect(result.hits).toEqual([23, 23, null, null]);
    // The upper tip is narrower than the base. The left edge is scissored.
    const [normal, center, clipped, base, tip] = result.pixels;
    expect(normal).toBeGreaterThan(240);
    expect(center).toBeGreaterThan(110);
    expect(center).toBeLessThan(145);
    expect(clipped).toBe(0);
    expect(base).toBeGreaterThan(100);
    expect(tip).toBe(0);
});
