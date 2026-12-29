import { expect, test } from "playwright/test";

test.use({
    launchOptions: {
        args: [
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
            "--enable-unsafe-webgpu",
            "--use-webgpu-adapter=swiftshader",
        ],
    },
});

for (const renderer of ["webgl", "webgpu"]) {
    test(`${renderer} colors points using the legend selection and brush`, async ({
        page,
    }) => {
        await page.goto("/screenshot.html");
        const legendEntry = await page.evaluate(async (renderer) => {
            const { embed } = await import("/index.js");
            await import("/rendering/registerWebGL.js");

            const highlighted = {
                and: [{ param: "organs" }, { param: "brush" }],
            };
            const field = { field: "organ", type: "nominal" };
            const gray = { value: "#cccccc" };
            const plot = {
                width: 96,
                height: 80,
                mark: { type: "point", filled: true, size: 200 },
            };
            const position = (field) => ({
                field,
                type: "quantitative",
                scale: { domain: [0, 4], nice: false },
                axis: null,
            });
            const api = await embed(
                globalThis.document.body,
                {
                    data: {
                        values: [
                            { x: 1, y: 2, organ: "A\nsecond" },
                            { x: 3, y: 2, organ: "B" },
                        ],
                    },
                    params: [
                        { name: "brush" },
                        {
                            name: "organs",
                            select: { type: "point", encodings: ["color"] },
                            bind: "legend",
                        },
                    ],
                    resolve: {
                        scale: { color: "shared" },
                        legend: { color: "shared" },
                    },
                    scales: {
                        color: {
                            type: "ordinal",
                            domain: ["B", "A\nsecond"],
                            range: ["blue", "red"],
                        },
                    },
                    legends: { color: { title: "Organ" } },
                    encoding: { x: position("x"), y: position("y") },
                    hconcat: [
                        {
                            name: "first",
                            ...plot,
                            params: [
                                {
                                    name: "brush",
                                    push: "outer",
                                    select: {
                                        type: "interval",
                                        encodings: ["x", "y"],
                                    },
                                },
                            ],
                            encoding: {
                                color: {
                                    condition: { ...field, test: highlighted },
                                    ...gray,
                                },
                                order: {
                                    condition: { value: 1, test: highlighted },
                                    value: 0,
                                },
                            },
                        },
                        {
                            name: "second",
                            ...plot,
                            encoding: {
                                color: {
                                    condition: {
                                        ...gray,
                                        test: { not: highlighted },
                                    },
                                    ...field,
                                },
                            },
                        },
                    ],
                },
                { renderer }
            );
            const root = api.debug.getViewRoot();
            const plots = ["first", "second"].map((name) =>
                root.findDescendantByName(name)
            );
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
                return plots.map(({ layoutCoords: { x, y, width, height } }) =>
                    [0.25, 0.75].map((fraction) =>
                        Array.from(
                            context
                                .getImageData(
                                    x + width * fraction,
                                    y + height / 2,
                                    1,
                                    1
                                )
                                .data.slice(0, 3)
                        )
                    )
                );
            };

            globalThis.legendTest = { api, capture, before: await capture() };
            // Hit the lower line of the final legend entry.
            const entries = root.findDescendantByName("entries");
            const { x, y } = entries.layoutCoords;
            const last = Array.from(entries.getDataReadout().getData()).at(-1);
            const canvas = globalThis.document
                .querySelector("canvas")
                .getBoundingClientRect();
            return {
                x: canvas.left + x + 3,
                y: canvas.top + y + last.entryY + last.entryHeight - 4,
            };
        }, renderer);

        await page.mouse.click(legendEntry.x, legendEntry.y);
        await expect
            .poll(() =>
                page.evaluate(
                    () =>
                        globalThis.legendTest.api.params
                            .getSelection("organs")
                            .getValue().values
                )
            )
            .toEqual([["A\nsecond"]]);

        const result = await page.evaluate(async () => {
            const { api, capture, before } = globalThis.legendTest;
            try {
                const selected = await capture();
                api.params.get("brush").setValue({
                    type: "interval",
                    intervals: { x: [1.5, 2.5], y: [1, 3] },
                });

                return [before, selected, await capture()];
            } finally {
                api.finalize();
            }
        });

        const red = [255, 0, 0];
        const blue = [0, 0, 255];
        const gray = [204, 204, 204];
        const bothPlots = (left, right) => [
            [left, right],
            [left, right],
        ];
        expect(result).toEqual([
            bothPlots(red, blue),
            bothPlots(red, gray),
            bothPlots(gray, gray),
        ]);
    });
}
