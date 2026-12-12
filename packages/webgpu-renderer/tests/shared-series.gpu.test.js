/* global document */

import { expect, test } from "@playwright/test";
import { ensureWebGPU } from "./gpuTestUtils.js";

test("circle marks draw and pick different subsets of one immutable interleaved buffer", async ({
    page,
}) => {
    await ensureWebGPU(page);
    const result = await page.evaluate(async () => {
        const [{ createRenderer }, { pointMark }, { identityScale }] =
            await Promise.all([
                import("/src/index.js"),
                import("/src/marks/point.js"),
                import("/src/scales/identity.js"),
            ]);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 96;
        document.body.appendChild(canvas);
        const renderer = await createRenderer(canvas);
        renderer.updateGlobals({ width: 96, height: 96, dpr: 1 });
        const { device } = renderer;
        device.pushErrorScope("validation");

        const createBuffer = device.createBuffer;
        let sharedAllocations = 0;
        device.createBuffer = function (descriptor) {
            if (descriptor.label === "renderer: shared series")
                sharedAllocations++;
            return createBuffer.call(this, descriptor);
        };
        const drawIndirect = GPURenderPassEncoder.prototype.drawIndirect;
        let indirect = 0;
        GPURenderPassEncoder.prototype.drawIndirect = function (...args) {
            indirect++;
            return drawIndirect.apply(this, args);
        };

        // Include both packed integer widths and leave most rows offscreen.
        const count = 100_001;
        const x = new Float32Array(count).fill(1000);
        const y = x.slice();
        x.set([18, 38, 58]);
        y.set([24, 44, 64]);
        const category = new Uint16Array(count);
        category.set([0, 257, 258]);
        const ids = new Uint32Array(count);
        ids.set([101, 102, 103]);
        const group = renderer.createSharedSeries({
            x,
            y,
            category,
            ids,
            extra: new Uint8Array(count),
        });
        x[1] = 4;
        const scale = identityScale();
        /** @param {"x" | "y"} name @param {number} y */
        const config = (name, y) => ({
            shape: /** @type {const} */ ("circle"),
            channels: {
                x: {
                    data: group.column(name),
                    type: /** @type {const} */ ("f32"),
                    scale,
                },
                y: { value: y, scale },
                uniqueId: {
                    data: group.column("ids"),
                    type: /** @type {const} */ ("u32"),
                },
                size: { value: 64 },
            },
            inputs: {
                category: {
                    data: group.column("category"),
                    type: /** @type {const} */ ("u32"),
                },
            },
            scalarSlots: {
                minimum: { value: 257, type: /** @type {const} */ ("u32") },
            },
            visibleWhen: {
                compare: /** @type {const} */ (">="),
                left: { input: "category" },
                right: { slot: "minimum" },
            },
        });
        try {
            const configX = config("x", 26);
            const first = renderer.createMark(pointMark, configX);
            const second = renderer.createMark(pointMark, config("y", 66));
            group.release();
            group.release();

            const visibleRange = {
                x1: 0,
                x2: 96,
                y1: 0,
                y2: 96,
                cullX: true,
                cullY: true,
            };
            renderer.render({
                draws: [first, second].map((mark) => ({
                    mark,
                    visibleRange,
                    compactVisibility: true,
                })),
            });
            const compactedDraws = indirect;
            const picks = [
                await renderer.pick(18, 26),
                await renderer.pick(38, 26),
                await renderer.pick(44, 66),
            ];
            let retired = false;
            try {
                renderer.createMark(pointMark, configX);
            } catch (error) {
                retired = /unavailable/i.test(String(error));
            }
            let immutable = false;
            try {
                second.series.replace({ x, uniqueId: ids, category });
            } catch (error) {
                immutable = /immutable/i.test(String(error));
            }
            renderer.destroyMark(first.markId);
            renderer.render({ draws: [{ mark: second }] });
            picks.push(await renderer.pick(64, 66));

            return {
                picks,
                sharedAllocations,
                compactedDraws,
                retired,
                immutable,
                validation: (await device.popErrorScope())?.message,
            };
        } finally {
            renderer.destroy();
            GPURenderPassEncoder.prototype.drawIndirect = drawIndirect;
        }
    });
    expect(result).toEqual({
        picks: [null, 102, 102, 103],
        sharedAllocations: 1,
        compactedDraws: 2,
        retired: true,
        immutable: true,
        validation: undefined,
    });
});
