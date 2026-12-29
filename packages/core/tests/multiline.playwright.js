import { expect, test } from "playwright/test";
import {
    launchBrowserFixture,
    launchRendererBrowser,
} from "./columnarBrowserFixture.js";

for (const renderer of ["webgl", "webgpu", "canvas"]) {
    test(
        "picks one rotated ranged label across line count changes in " +
            renderer,
        async ({ playwright, baseURL }) => {
            const browser = await launchRendererBrowser(playwright, renderer);
            try {
                const page = await browser.newPage();
                await page.goto(baseURL);
                await page.setContent('<div id="host"></div>');
                await page.evaluate(launchBrowserFixture, {
                    renderer,
                    spec: {
                        name: "labels",
                        padding: 0,
                        width: 140,
                        height: 100,
                        data: { name: "rows" },
                        datasets: { rows: [{ label: "HHH" }] },
                        mark: {
                            type: "text",
                            x: 0,
                            x2: 1,
                            size: 30,
                            angle: 90,
                            clip: true,
                        },
                        encoding: { text: { field: "label" } },
                    },
                });
                const picks = (multiline) =>
                    page.evaluate(async (multiline) => {
                        const { marks } = globalThis.browserFixture.views.get({
                            scope: [],
                            view: "labels",
                        });
                        const labels = [];
                        for (const x of multiline ? [45, 95] : [70]) {
                            const result = await marks.pick({ x, y: 50 });
                            labels.push(
                                result.status === "hit"
                                    ? result.hit.datum.label
                                    : null
                            );
                        }
                        return labels;
                    }, multiline);
                // Keep the character capacity fixed while the width attribute changes shape.
                for (const label of ["HHH", "H\nH", "HHH"]) {
                    await page.evaluate(
                        (label) =>
                            globalThis.browserFixture.views
                                .get({ scope: [], view: "labels" })
                                .datasets.set("rows", [{ label }]),
                        label
                    );
                    const multiline = label.includes("\n");
                    await expect
                        .poll(() => picks(multiline))
                        .toEqual(multiline ? [label, label] : [label]);
                }
            } finally {
                await browser.close();
            }
        }
    );
}

test("exports margin labels after browser data initialization", async ({
    page,
    baseURL,
}) => {
    await page.goto(baseURL);
    await page.setContent('<div id="host"></div>');
    await page.evaluate(launchBrowserFixture, {
        spec: {
            vconcat: [
                {
                    height: 90,
                    title: {
                        frame: "margin",
                        orient: "left",
                        text: "ATAC",
                        subtitle: "Read count\nK562 cells",
                    },
                    mark: "point",
                    data: { values: [{}] },
                },
            ],
        },
    });
    const svg = await page.evaluate(async () => {
        const { blob } = await globalThis.browserFixture.imageExport.svg();
        return blob.text();
    });
    expect(svg).toContain('aria-label="Read count K562 cells"');
});

test("WebGL applies an explicit empty D3 format before laying out lines", async ({
    page,
    baseURL,
}) => {
    await page.goto(baseURL);
    await page.setContent('<div id="host"></div>');
    await page.evaluate(launchBrowserFixture, {
        spec: {
            name: "labels",
            width: 140,
            height: 100,
            padding: 0,
            data: { values: [{ label: "8\n8" }] },
            mark: { type: "text", size: 30 },
            encoding: { text: { field: "label", format: "" } },
        },
    });
    // D3 formats the nonnumeric label as a single centered "NaN".
    const hits = () =>
        page.evaluate(async () => {
            const { marks } = globalThis.browserFixture.views.get({
                scope: [],
                view: "labels",
            });
            const result = [];
            for (const y of [25, 50, 75])
                result.push((await marks.pick({ x: 70, y })).status === "hit");
            return result;
        });
    await expect.poll(hits).toEqual([false, true, false]);
});

for (const renderer of ["webgl", "webgpu", "canvas"]) {
    test(
        "restores wrapped labels after export and resize in " + renderer,
        async ({ playwright, baseURL }) => {
            const browser = await launchRendererBrowser(playwright, renderer);
            try {
                const page = await browser.newPage();
                await page.goto(baseURL);
                await page.setContent(
                    '<div id="host" style="width:240px;height:100px"></div>'
                );
                await page.evaluate(launchBrowserFixture, {
                    renderer,
                    spec: {
                        name: "labels",
                        padding: 0,
                        width: "container",
                        height: 100,
                        params: [{ name: "leading", value: 1.2 }],
                        config: {
                            style: {
                                caption: {
                                    size: 20,
                                    lineHeight: { expr: "leading" },
                                },
                            },
                        },
                        data: { values: [{ label: "MMMM MMMM" }] },
                        transform: [
                            {
                                type: "wrapText",
                                field: "label",
                                style: "caption",
                                limit: { expr: "width - 16" },
                            },
                        ],
                        mark: { type: "text", style: "caption" },
                        encoding: { text: { field: "label" } },
                    },
                });
                const picks = (x, ys) =>
                    page.evaluate(
                        async ({ x, ys }) => {
                            const { marks } =
                                globalThis.browserFixture.views.get({
                                    scope: [],
                                    view: "labels",
                                });
                            const labels = [];
                            for (const y of ys) {
                                const result = await marks.pick({ x, y });
                                labels.push(
                                    result.status === "hit"
                                        ? result.hit.datum.label
                                        : null
                                );
                            }
                            return labels;
                        },
                        { x, ys }
                    );
                const wide = () =>
                    expect.poll(() => picks(100, [50])).toEqual(["MMMM MMMM"]);
                await wide();
                const exported = await page.evaluate(async () => {
                    const { imageExport } = globalThis.browserFixture;
                    const read = async (logicalWidth) => {
                        const { blob } = await imageExport.svg({
                            logicalWidth,
                        });
                        const svg = new globalThis.DOMParser().parseFromString(
                            await blob.text(),
                            "image/svg+xml"
                        );
                        return Array.from(
                            svg.querySelectorAll(
                                "text:not(:has(tspan)), tspan"
                            ),
                            (s) => [s.textContent, s.getAttribute("y")]
                        );
                    };
                    return [await read(240), await read(110)];
                });
                expect(exported[0].map(([label]) => label)).toEqual([
                    "MMMM MMMM",
                ]);
                expect(exported[1].map(([label]) => label)).toEqual([
                    "MMMM",
                    "MMMM",
                ]);
                expect(exported[1][0][1]).not.toBe(exported[1][1][1]);
                await wide();
                const resize = async (width, expected) => {
                    await page.locator("#host").evaluate((host, width) => {
                        host.style.width = width + "px";
                    }, width);
                    await expect
                        .poll(() =>
                            page.evaluate(
                                () =>
                                    globalThis.browserFixture.views
                                        .get({ scope: [], view: "labels" })
                                        .data.read({ scope: "all", limit: 1 })
                                        .rows[0].label
                            )
                        )
                        .toBe(expected);
                };
                await resize(110, "MMMM\nMMMM");
                expect(await picks(55, [38, 62])).toEqual([
                    "MMMM\nMMMM",
                    "MMMM\nMMMM",
                ]);
                // Only spacing changes. The retained text and its font size stay fixed.
                await page.evaluate(() =>
                    globalThis.browserFixture.params
                        .get("leading")
                        .setValue(2.8)
                );
                await expect
                    .poll(() => picks(55, [22, 78]))
                    .toEqual(["MMMM\nMMMM", "MMMM\nMMMM"]);
                await resize(12, "");
                await resize(240, "MMMM MMMM");
                await wide();
            } finally {
                await browser.close();
            }
        }
    );
}
