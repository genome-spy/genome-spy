/* global document */
import { expect, test } from "@playwright/test";
import { ensureWebGPU } from "./gpuTestUtils.js";

test("retained ribbon changes shape without changing the picked row", async ({
    page,
}) => {
    await ensureWebGPU(page);
    const ids = await page.evaluate(async () => {
        const { createRenderer } = await import("/src/index.js");
        const { ribbonMark } = await import("/src/marks/ribbon.js");
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 200;
        document.body.appendChild(canvas);
        const renderer = await createRenderer(canvas);
        renderer.updateGlobals({ width: 100, height: 100, dpr: 2 });
        try {
            const mark = renderer.createMark(ribbonMark, {
                count: 1,
                channels: {
                    uniqueId: { value: 17, type: "u32" },
                    x: { value: 0 },
                    x2: { value: 100 },
                    y: { value: 10 },
                    yEnd: { value: 22 },
                    y2: { value: 78 },
                    y2End: { value: 90 },
                },
            });
            // One quarter of the way along, the cubic stays near the source.
            renderer.render({ draws: [{ mark }] });
            const before = await renderer.pick(25, 21);
            mark.properties.linkShape.set("line");
            renderer.render({ draws: [{ mark }] });
            return [
                before,
                await renderer.pick(25, 21),
                await renderer.pick(25, 33),
            ];
        } finally {
            renderer.destroy();
            canvas.remove();
        }
    });
    expect(ids).toEqual([17, null, 17]);
});
