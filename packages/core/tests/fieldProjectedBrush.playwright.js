import { expect, test } from "playwright/test";
import process from "node:process";

for (const renderer of ["webgl", "webgpu"]) {
    test(`${renderer} brushes linked points using fields outside their position encoding`, async ({
        playwright,
        baseURL,
    }) => {
        const softwareWebGpu =
            renderer === "webgpu" && process.platform === "linux";
        const browser = await playwright.chromium.launch({
            channel: renderer === "webgpu" ? "chrome" : undefined,
            args: [
                "--enable-unsafe-webgpu",
                "--ignore-gpu-blocklist",
                ...(softwareWebGpu
                    ? [
                          "--enable-features=Vulkan",
                          "--use-angle=swiftshader",
                          "--enable-unsafe-swiftshader",
                          "--use-vulkan=swiftshader",
                          "--use-webgpu-adapter=swiftshader",
                          "--disable-vulkan-surface",
                      ]
                    : process.platform === "darwin" && renderer === "webgpu"
                      ? ["--use-angle=metal", "--enable-features=WebGPU"]
                      : []),
            ],
        });
        try {
            const page = await browser.newPage();
            await page.goto(baseURL + "/screenshot.html");
            const result = await page.evaluate(async (renderer) => {
                const { embed, intervalSelection } = await import("/index.js");
                const rows = [
                    { rnaX: 2, rnaY: 4, atacX: 10, atacY: 4 },
                    { rnaX: 6, rnaY: 4, atacX: 4, atacY: 4 },
                    { rnaX: 3, rnaY: 6, atacX: 7, atacY: 4 },
                    { rnaX: null, rnaY: 4, atacX: 2, atacY: 4 },
                ];
                const position = (field, hi) => ({
                    field,
                    type: "quantitative",
                    axis: null,
                    scale: { domain: [0, hi], nice: false },
                });
                const api = await embed(
                    globalThis.document.querySelector("#frame"),
                    {
                        data: { name: "cells" },
                        datasets: { cells: rows },
                        padding: 0,
                        spacing: 0,
                        resolve: {
                            scale: { x: "independent", y: "independent" },
                        },
                        params: [{ name: "brush" }],
                        hconcat: ["rna", "atac"].map((name) => ({
                            name,
                            width: 120,
                            height: 80,
                            mark: { type: "point", filled: true, size: 64 },
                            ...(name === "rna"
                                ? {
                                      params: [
                                          {
                                              name: "brush",
                                              push: "outer",
                                              select: {
                                                  type: "interval",
                                                  encodings: ["x", "y"],
                                                  mark: {
                                                      fillOpacity: 0,
                                                      strokeOpacity: 0,
                                                  },
                                              },
                                          },
                                      ],
                                  }
                                : {}),
                            encoding: {
                                x: position(name + "X", 12),
                                y: position(name + "Y", 8),
                                color: {
                                    condition: {
                                        param: "brush",
                                        ...(name === "atac"
                                            ? {
                                                  project: {
                                                      x: { field: "rnaX" },
                                                      y: { field: "rnaY" },
                                                  },
                                              }
                                            : {}),
                                        value: "red",
                                    },
                                    value: "lightgray",
                                },
                            },
                        })),
                    },
                    { renderer }
                );
                try {
                    const root = api.debug.getViewRoot();
                    const panels = ["rna", "atac"].map((name) =>
                        root.findDescendantByName(name)
                    );
                    const readouts = panels.map((view) =>
                        view.getDataReadout()
                    );
                    const revisions = () =>
                        readouts.map((readout) => readout.dataRevision);
                    const capture = async () => {
                        const { blob } = await api.imageExport.raster({
                            pixelRatio: 1,
                        });
                        const image = await globalThis.createImageBitmap(blob);
                        const context = new globalThis.OffscreenCanvas(
                            image.width,
                            image.height
                        ).getContext("2d");
                        context.drawImage(image, 0, 0);
                        image.close();
                        const pixel = (x, y) => {
                            const [red, green] = context.getImageData(
                                x,
                                y,
                                1,
                                1
                            ).data;
                            return red - green > 100;
                        };
                        const [rna, atac] = panels.map(
                            (panel) => panel.layoutCoords
                        );
                        return {
                            rna: [
                                pixel(rna.x + 20, rna.y + 40),
                                pixel(rna.x + 60, rna.y + 40),
                            ],
                            atac: [100, 40, 70, 20].map((x) =>
                                pixel(atac.x + x, atac.y + 40)
                            ),
                        };
                    };

                    const before = revisions();
                    const brush = api.params.get("brush");
                    // The upper x boundary excludes the second row, and null must not become zero.
                    brush.setValue(
                        intervalSelection({ x: [-1, 6], y: [3, 5] })
                    );
                    const brushed = await capture();
                    brush.setValue(intervalSelection({ x: [1, 7], y: [0, 8] }));
                    const extended = await capture();
                    brush.setValue(intervalSelection({}));
                    const cleared = await capture();
                    const after = revisions();

                    brush.setValue(intervalSelection({ x: [1, 4], y: [3, 5] }));
                    api.datasets.set("cells", [
                        { ...rows[1], rnaX: 2 },
                        { ...rows[0], rnaX: 6 },
                        ...rows.slice(2),
                    ]);
                    const replaced = await capture();
                    return {
                        brushed,
                        extended,
                        cleared,
                        replaced,
                        stable: before.every(
                            (revision, i) => revision === after[i]
                        ),
                    };
                } finally {
                    api.finalize();
                }
            }, renderer);

            expect(result).toEqual({
                brushed: {
                    rna: [true, false],
                    atac: [true, false, false, false],
                },
                extended: {
                    rna: [true, true],
                    atac: [true, true, true, false],
                },
                cleared: { rna: [true, true], atac: [true, true, true, true] },
                replaced: {
                    rna: [true, false],
                    atac: [false, true, false, false],
                },
                stable: true,
            });
        } finally {
            await browser.close();
        }
    });
}
