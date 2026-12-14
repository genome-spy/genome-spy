import { expect, test } from "playwright/test";

test("WebGL rotates a clipped track, including point sprites and picking", async ({
    page,
    baseURL,
}) => {
    await page.goto(baseURL + "/");
    const result = await page.evaluate(async () => {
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
            { renderer: "webgl" }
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
    });
    expect(result.hit).toBe("arrow");
    expect(result.id).toBe("target");
    expect(result.rule).toEqual([false, true, true]);
    expect(result.widths[1]).toBeGreaterThan(result.widths[0] + 4);
});
