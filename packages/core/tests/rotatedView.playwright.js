import process from "node:process";
import { expect, test } from "playwright/test";

test.use({
    reducedMotion: "reduce",
    launchOptions: {
        args: [
            "--enable-unsafe-webgpu",
            "--enable-features=WebGPU",
            "--ignore-gpu-blocklist",
            ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
        ],
    },
});

for (const renderer of ["webgl", "webgpu"]) {
    test(
        renderer +
            " rotates a clipped track, including point sprites and picking",
        async ({ page, baseURL }) => {
            await checkDrawing(page, baseURL, renderer);
        }
    );
}

/**
 * @param {import("playwright/test").Page} page
 * @param {string} baseURL
 * @param {string} renderer
 */
async function checkDrawing(page, baseURL, renderer) {
    await page.goto(baseURL + "/");
    if (renderer === "webgpu")
        test.skip(
            !(await page.evaluate(
                async () => !!(await globalThis.navigator.gpu?.requestAdapter())
            )),
            "No WebGPU adapter"
        );
    const result = await page.evaluate(async (renderer) => {
        if (renderer === "webgpu")
            await import("/rendering/webgpu/register.js");
        const { default: GenomeSpy } = await import("/genomeSpy.js");
        const host = globalThis.document.createElement("div");
        globalThis.document.body.replaceChildren(host);
        const engine = new GenomeSpy(
            host,
            {
                data: { values: [{ pos: 1, id: "target" }] },
                scales: { y: { type: "linear", domain: [0, 10] } },
                templates: {
                    track: {
                        height: 60,
                        opacity: 0.85,
                        layer: [
                            {
                                name: "segment",
                                mark: {
                                    type: "rule",
                                    color: "blue",
                                    size: 5,
                                    clip: true,
                                    y: 0.85,
                                },
                                encoding: {
                                    x: {
                                        datum: -5,
                                        type: "quantitative",
                                        axis: null,
                                    },
                                    x2: { datum: 5 },
                                },
                            },
                            {
                                name: "arrow",
                                mark: {
                                    type: "point",
                                    shape: "triangle-right",
                                    color: "red",
                                    size: 900,
                                    clip: true,
                                },
                                encoding: {
                                    x: {
                                        field: "pos",
                                        type: "quantitative",
                                        axis: null,
                                    },
                                },
                            },
                        ],
                    },
                },
                spacing: 10,
                hconcat: [
                    {
                        width: 50,
                        mark: "point",
                        encoding: {
                            y: {
                                field: "pos",
                                type: "quantitative",
                                axis: null,
                            },
                        },
                    },
                    {
                        name: "side",
                        import: { template: "track", transpose: true },
                    },
                ],
                height: 400,
            },
            { renderer }
        );
        engine.viewFactory.options.probeRotation = true;
        if (!(await engine.launch())) throw new Error("Launch failed");
        try {
            await new Promise((resolve) =>
                globalThis.requestAnimationFrame(() =>
                    globalThis.requestAnimationFrame(resolve)
                )
            );
            const { x, y, width, height } =
                engine.viewRoot.findDescendantByName("side").coords;
            const center = { x: x + width / 2, y: y + height * 0.9 };
            const picked = await engine.pick(center);
            const { blob } = await engine.exportRaster({ pixelRatio: 2 });
            const bitmap = await globalThis.createImageBitmap(blob);
            const ctx = new globalThis.OffscreenCanvas(
                bitmap.width,
                bitmap.height
            ).getContext("2d");
            ctx.drawImage(bitmap, 0, 0);
            const pixel = (x, y) => ctx.getImageData(x * 2, y * 2, 1, 1).data;
            const blue = (dx, dy) => {
                const [r, , b] = pixel(x + dx, y + dy);
                return b - r > 150;
            };
            // A rightward triangle becomes an upward one, wider below its center.
            const redWidth = (dy) =>
                Array.from({ length: 40 }, (_, i) => {
                    const [r, , b] = pixel(center.x - 20 + i, center.y + dy);
                    return r - b > 150;
                }).filter(Boolean).length;
            return {
                hit: picked.hit?.mark.unitView.name,
                id: picked.hit?.datum.id,
                rule: [blue(9, 100), blue(9, 300), blue(9, 398)],
                widths: [redWidth(-6), redWidth(6)],
            };
        } finally {
            engine.destroy();
        }
    }, renderer);
    expect(result.hit).toBe("arrow");
    expect(result.id).toBe("target");
    expect(result.rule).toEqual([false, true, true]);
    expect(result.widths[1]).toBeGreaterThan(result.widths[0] + 4);
}

test("a rotated XY brush and ruler keep local channels alongside a physical ruler", async ({
    page,
    baseURL,
}) => {
    await page.goto(baseURL + "/");
    const { x, y } = await page.evaluate(async () => {
        const { default: GenomeSpy } = await import("/genomeSpy.js");
        const host = globalThis.document.createElement("div");
        globalThis.document.body.replaceChildren(host);
        const engine = (globalThis.engine = new GenomeSpy(
            host,
            {
                data: { values: [{ pos: 10, score: 10 }] },
                params: [
                    {
                        name: "physical",
                        ruler: { encodings: ["y"], display: "none" },
                    },
                ],
                scales: { y: { type: "linear", domain: [0, 100] } },
                templates: {
                    track: {
                        name: "local",
                        height: 120,
                        params: [
                            { name: "cross", ruler: { encodings: ["x", "y"] } },
                            {
                                name: "box",
                                select: {
                                    type: "interval",
                                    encodings: ["x", "y"],
                                },
                            },
                        ],
                        mark: "point",
                        encoding: {
                            x: {
                                field: "pos",
                                type: "quantitative",
                                axis: null,
                            },
                            y: {
                                field: "score",
                                type: "quantitative",
                                scale: { domain: [0, 60] },
                                axis: null,
                            },
                        },
                    },
                },
                spacing: 10,
                hconcat: [
                    {
                        width: 50,
                        mark: "point",
                        encoding: {
                            y: {
                                field: "pos",
                                type: "quantitative",
                                axis: null,
                            },
                        },
                    },
                    {
                        name: "side",
                        import: { template: "track", transpose: true },
                    },
                ],
                height: 400,
            },
            { renderer: "webgl" }
        ));
        engine.viewFactory.options.probeRotation = true;
        if (!(await engine.launch())) throw new Error("Launch failed");
        const plot = engine.viewRoot.findDescendantByName("side").coords;
        const canvas = host.querySelector("canvas").getBoundingClientRect();
        return { x: plot.x + canvas.x, y: plot.y + canvas.y };
    });
    const read = () =>
        page.evaluate(() => {
            const engine = globalThis.engine;
            const local =
                engine.viewRoot.findDescendantByName("local").paramRuntime;
            return {
                cross: local.getValue("cross").values,
                box: local.getValue("box").intervals,
                physical: engine.getParam("physical").getValue().values.y,
            };
        });
    const drag = async (a, b, c, d) => {
        await page.mouse.move(x + a, y + b);
        await page.mouse.down();
        await page.mouse.move(x + c, y + d, { steps: 4 });
        await page.mouse.up();
    };
    try {
        // Local x runs bottom to top, local y runs right to left.
        await page.mouse.move(x + 30, y + 100);
        await expect
            .poll(read)
            .toMatchObject({ cross: { x: 75, y: 45 }, physical: 75 });
        await drag(30, 100, 90, 300);
        await expect
            .poll(read)
            .toMatchObject({ box: { x: [25, 75], y: [15, 45] } });
        // Resizing the left edge changes only the upper bound of local y.
        await drag(30, 200, 15, 200);
        await expect
            .poll(read)
            .toMatchObject({ box: { x: [25, 75], y: [15, 52.5] } });
        await drag(60, 200, 75, 150);
        await page.mouse.move(x - 30, y + 200);
        await expect.poll(read).toEqual({
            cross: { x: null, y: null },
            physical: 50,
            box: { x: [37.5, 87.5], y: [7.5, 45] },
        });
    } finally {
        await page.evaluate(() => globalThis.engine.destroy());
    }
});
