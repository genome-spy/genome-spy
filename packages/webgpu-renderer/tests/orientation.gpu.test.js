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

test("local placement clips turn with retained draws and instances", async ({
    page,
}) => {
    await ensureWebGPU(page);
    const result = await page.evaluate(async () => {
        const { createRenderer } = await import("/src/index.js");
        const { rectMark } = await import("/src/marks/rect.js");
        const canvas = document.createElement("canvas");
        canvas.width = 240;
        canvas.height = 320;
        const renderer = await createRenderer(canvas);
        renderer.updateGlobals({ width: 120, height: 160, dpr: 2 });
        const set = renderer.createPlacementSet({
            rectangles: new Float32Array([0.25, 0.5, 0.5, 0.25]),
        });
        const viewport = { x: 20, y: 12, width: 64, height: 128 };
        const results = [];
        for (const perDraw of [true, false]) {
            const mark = renderer.createMark(rectMark, {
                count: 1,
                placementIndex: perDraw
                    ? { source: "draw" }
                    : { data: new Uint32Array([0]), type: "u32" },
                channels: {
                    uniqueId: { value: 42, type: "u32" },
                    x: { value: 0, scale: undefined },
                    x2: { value: 160, scale: undefined },
                    y: { value: 0, scale: undefined },
                    y2: { value: 96, scale: undefined },
                    fill: { value: [1, 0, 0, 1] },
                },
            });
            const draw = {
                mark,
                viewport,
                orientation: "rotate-90-ccw",
                placement: {
                    set,
                    index: perDraw ? 0 : undefined,
                    clipToPlacement: "x",
                },
            };
            const frame = {
                items: [{ bounds: viewport, opacity: 0.5, items: [draw] }],
            };
            renderer.render(frame);
            // After turning, x spans 52..76, y is clipped to 44..108.
            const ctx = new OffscreenCanvas(240, 320).getContext("2d");
            ctx.drawImage(canvas, 0, 0);
            const red = (x, y) => {
                const [r, , b] = ctx.getImageData(x * 2, y * 2, 1, 1).data;
                return r - b > 90;
            };
            const pixels = [red(56, 60), red(72, 60), red(56, 36)];
            const hits = await Promise.all(
                [
                    [56, 60],
                    [72, 60],
                    [56, 36],
                ].map(([x, y]) => renderer.pick(x, y))
            );
            set.replace({ rectangles: new Float32Array([0, 0, 0.5, 0.25]) });
            renderer.render(frame);
            const moved = await renderer.pick(26, 104);
            // The moved placement occupies the bottom right after a half
            // turn and the top right after a clockwise turn.
            draw.orientation = "rotate-180";
            renderer.render(frame);
            const half = [
                await renderer.pick(66, 134),
                await renderer.pick(44, 134),
            ];
            draw.orientation = "rotate-90-cw";
            renderer.render(frame);
            const clockwise = [
                await renderer.pick(78, 48),
                await renderer.pick(78, 84),
            ];
            results.push({ pixels, hits, moved, half, clockwise });
            set.replace({
                rectangles: new Float32Array([0.25, 0.5, 0.5, 0.25]),
            });
        }
        renderer.destroy();
        return results;
    });
    for (const entry of result)
        expect(entry).toEqual({
            pixels: [true, true, false],
            hits: [42, 42, null],
            moved: 42,
            half: [42, null],
            clockwise: [42, null],
        });
});
