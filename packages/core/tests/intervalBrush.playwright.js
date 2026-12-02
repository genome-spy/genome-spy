import { expect, test } from "playwright/test";

test.use({
    reducedMotion: "reduce",
    hasTouch: true,
    launchOptions: {
        args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
});

/**
 * @param {import("playwright/test").Page} page
 * @param {"canvas" | "webgl"} [renderer]
 */
async function openBrush(page, renderer = "canvas") {
    await page.goto("/screenshot.html");
    await page.evaluate(async (renderer) => {
        await import("/rendering/registerCanvas.js");
        const { embed } = await import("/index.js");
        const api = await embed(
            globalThis.document.querySelector("#frame"),
            {
                width: 400,
                height: 120,
                padding: 0,
                data: { values: [{ x: 0 }, { x: 10 }] },
                params: [
                    {
                        name: "brush",
                        select: {
                            type: "interval",
                            encodings: ["x"],
                            touchDrag: true,
                        },
                    },
                ],
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        axis: null,
                        scale: { domain: [0, 10], nice: false, zoom: false },
                    },
                },
            },
            { renderer }
        );
        globalThis.brush = api.params.get("brush");
    }, renderer);
    return page.locator("#frame canvas");
}

for (const renderer of /** @type {const} */ (["canvas", "webgl"])) {
    test(`brush resize handles are centered on the stroke in ${renderer}`, async ({
        page,
    }) => {
        const canvas = await openBrush(page, renderer);
        const setBrush = () =>
            page.evaluate(() => {
                globalThis.brush.setValue({
                    type: "interval",
                    intervals: { x: [2, 6] },
                });
                return new Promise((resolve) => {
                    globalThis.requestAnimationFrame(() =>
                        globalThis.requestAnimationFrame(resolve)
                    );
                });
            });
        const read = () =>
            page.evaluate(() => globalThis.brush.getValue().intervals.x);
        await setBrush();
        const { x, y, height } = await canvas.boundingBox();
        const centerY = y + height / 2;

        await page.mouse.move(x + 82, centerY);
        await expect(canvas).toHaveCSS("cursor", "ew-resize");
        await page.mouse.down();
        await page.mouse.move(x + 162, centerY);
        await page.mouse.up();
        await expect.poll(read).toEqual([4, 6]);
        await expect(canvas).toHaveCSS("cursor", "ew-resize");

        // The right edge is at x + 240. Check the same offset on both sides.
        await page.mouse.move(x + 236.5, centerY);
        await expect(canvas).not.toHaveCSS("cursor", "ew-resize");
        for (const offset of [-2.5, 2.5]) {
            await page.mouse.move(x + 240 + offset, centerY);
            await expect(canvas).toHaveCSS("cursor", "ew-resize");
        }
        await page.mouse.click(x + 242.5, centerY);
        expect(await read()).toEqual([4, 6]);
        await page.mouse.down();
        await page.mouse.move(x + 282.5, centerY);
        await page.mouse.up();
        await expect.poll(read).toEqual([4, expect.closeTo(7)]);

        await page.mouse.move(x + 156.5, centerY);
        await expect(canvas).not.toHaveCSS("cursor", "ew-resize");
        await page.mouse.down();
        await page.mouse.move(x + 200, centerY);
        await page.mouse.up();
        expect((await read())[1]).toBe(5);
    });
}

test("a minimum-size brush can expand away from the plot boundary", async ({
    page,
}) => {
    const canvas = await openBrush(page);
    await page.evaluate(() => {
        globalThis.brush.setValue({
            type: "interval",
            intervals: { x: [0, 6] },
        });
    });
    const read = () =>
        page.evaluate(() => globalThis.brush.getValue().intervals.x);
    const { x, y, height } = await canvas.boundingBox();
    const centerY = y + height / 2;

    await page.mouse.move(x + 238, centerY);
    await page.mouse.down();
    await page.mouse.move(x - 3, centerY);
    await page.mouse.up();
    await expect.poll(read).toEqual([0, 0.025]);

    await page.mouse.move(x + 0.25, centerY);
    await expect(canvas).toHaveCSS("cursor", "ew-resize");
    await page.mouse.down();
    await page.mouse.move(x + 40.25, centerY);
    await page.mouse.up();
    await expect.poll(read).toEqual([0, 1.025]);
});

test("touch brushing tracks the pointer on a scaled canvas", async ({
    page,
}) => {
    const canvas = await openBrush(page);
    await canvas.evaluate((element) => {
        element.style.transformOrigin = "0 0";
        element.style.transform = "scale(.5)";
    });
    const { x, y, width, height } = await canvas.boundingBox();
    const session = await page.context().newCDPSession(page);
    for (const [type, fraction] of [
        ["touchStart", 0.2],
        ["touchMove", 0.5],
        ["touchMove", 0.8],
        ["touchEnd", undefined],
    ]) {
        await session.send("Input.dispatchTouchEvent", {
            type,
            touchPoints:
                fraction === undefined
                    ? []
                    : [
                          {
                              x: x + fraction * width,
                              y: y + height / 2,
                          },
                      ],
        });
    }
    await expect
        .poll(() =>
            page.evaluate(() => globalThis.brush.getValue().intervals.x)
        )
        .toEqual([2, 8]);
});
