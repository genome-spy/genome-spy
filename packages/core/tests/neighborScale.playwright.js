import { expect, test } from "playwright/test";
import {
    launchBrowserFixture,
    launchRendererBrowser,
} from "./columnarBrowserFixture.js";
import { URL } from "node:url";

// The same numeric field is packed as a float at one end and an index at the other.
const spec = {
    width: 300,
    padding: 0,
    spacing: 0,
    resolve: { scale: { x: "independent" } },
    data: { values: [{ n: 2 }] },
    vconcat: [
        {
            name: "upper",
            height: 20,
            mark: "point",
            encoding: {
                x: {
                    field: "n",
                    type: "quantitative",
                    scale: { domain: [0, 10], nice: false, zoom: true },
                    axis: null,
                },
            },
        },
        {
            name: "bridge",
            height: 100,
            mark: { type: "rule", size: 6 },
            encoding: {
                x2: { field: "n", scale: { neighbor: "below" } },
                x: { field: "n", scale: { neighbor: "above" } },
                y: { value: 1 },
                y2: { value: 0 },
            },
        },
        {
            height: 20,
            mark: "point",
            encoding: {
                x: {
                    field: "n",
                    type: "index",
                    scale: { domain: [0, 4], padding: 0 },
                    axis: null,
                },
            },
        },
    ],
};

// Only y2 uses gaps. With a 30px gap, three 30px bands fill the 120px height.
const categories = {
    height: 120,
    padding: 0,
    spacing: 0,
    resolve: { scale: { y: "independent" } },
    data: { values: [{ id: "A", n: 1 }] },
    params: [{ name: "order", value: ["A", "B", "C"] }],
    hconcat: [
        {
            width: 200,
            name: "segment",
            mark: { type: "rule", size: 5 },
            encoding: {
                x: { value: 0 },
                x2: { value: 1 },
                y: {
                    field: "n",
                    type: "quantitative",
                    scale: { domain: [0, 2] },
                    axis: null,
                },
                y2: { field: "id", scale: { neighbor: "right" } },
            },
        },
        {
            width: 20,
            name: "categories",
            visible: false,
            mark: "point",
            encoding: {
                y: {
                    field: "id",
                    type: "nominal",
                    axis: null,
                    scale: {
                        type: "band",
                        domain: { expr: "order" },
                        padding: 0,
                        gapWidth: 30,
                        gapPositions: ["B"],
                    },
                },
            },
        },
    ],
};

for (const renderer of ["webgl", "webgpu", "canvas"]) {
    test(`ribbon inversions, exports and zoom in ${renderer}`, async ({
        playwright,
        baseURL,
    }) => {
        const browser = await launchRendererBrowser(playwright, renderer);
        try {
            const page = await browser.newPage();
            await page.route("**/scale-fixture", (route) =>
                route.fulfill({
                    contentType: "text/html",
                    body: "<div id='host'></div>",
                })
            );
            await page.goto(new URL("/scale-fixture", baseURL).href);
            const ribbon = globalThis.structuredClone(spec);
            ribbon.data.values = [{ n: 1, end: 5, target: 18, to: 12 }];
            ribbon.vconcat[2].encoding.x = {
                field: "target",
                type: "quantitative",
                scale: { domain: [0, 20], nice: false },
                axis: null,
            };
            ribbon.vconcat[1] = {
                name: "bridge",
                height: 100,
                mark: { type: "ribbon", color: "#c02020", opacity: 0.5 },
                encoding: {
                    x2End: { field: "to" },
                    xEnd: { field: "end" },
                    x: { field: "n", scale: { neighbor: "above" } },
                    x2: { field: "target", scale: { neighbor: "below" } },
                },
            };
            await page.evaluate(launchBrowserFixture, {
                spec: ribbon,
                renderer,
            });
            const picks = (points) =>
                page.evaluate(async (points) => {
                    const view = globalThis.browserFixture.views.get({
                        scope: [],
                        view: "bridge",
                    });
                    return Promise.all(
                        points.map(async ([x, y]) => {
                            const pick = await view.marks.pick({ x, y });
                            return pick.status === "hit"
                                ? pick.hit.datum.n
                                : null;
                        })
                    );
                }, points);
            // Both lobes belong to one datum, with empty wedges around the pinch.
            await expect
                .poll(() =>
                    picks([
                        [90, 30],
                        [225, 110],
                        [105, 70],
                        [195, 70],
                    ])
                )
                .toEqual([1, 1, null, null]);
            const exported = await page.evaluate(async () => {
                const api = globalThis.browserFixture;
                const { blob } = await api.imageExport.raster({
                    background: null,
                    pixelRatio: 1,
                });
                const image = await globalThis.createImageBitmap(blob);
                const ctx = new globalThis.OffscreenCanvas(
                    image.width,
                    image.height
                ).getContext("2d");
                ctx.drawImage(image, 0, 0);
                const hybrid = await api.imageExport.svg({
                    rasterization: { maxVectorInstances: 0 },
                });
                return {
                    alpha: [
                        ctx.getImageData(90, 30, 1, 1).data[3],
                        ctx.getImageData(105, 70, 1, 1).data[3],
                    ],
                    hybrid: hybrid.rasterized.some((run) =>
                        run.targets.some(
                            (target) => target.markType === "ribbon"
                        )
                    ),
                };
            });
            expect(exported.alpha[0]).toBeCloseTo(128, -1);
            expect(exported.alpha[1]).toBe(0);
            expect(exported.hybrid).toBe(true);
            await page.evaluate(async () => {
                const root = globalThis.browserFixture.debug.getViewRoot();
                await root
                    .findDescendantByName("upper")
                    .getScaleResolution("x")
                    .zoomTo([2, 7], { renderImmediately: true });
            });
            await expect
                .poll(() =>
                    picks([
                        [10, 30],
                        [225, 110],
                    ])
                )
                .toEqual([1, 1]);

            // With stroke only, the clipped interior must miss.
            await page.goto(new URL("/scale-fixture", baseURL).href);
            await page.evaluate(launchBrowserFixture, {
                renderer,
                spec: {
                    name: "bridge",
                    width: 200,
                    height: 100,
                    padding: 0,
                    data: { values: [{ n: -2, end: 6 }] },
                    mark: {
                        type: "ribbon",
                        orient: "horizontal",
                        linkShape: "line",
                        filled: false,
                        strokeWidth: 6,
                    },
                    encoding: {
                        y: {
                            field: "n",
                            type: "quantitative",
                            scale: { domain: [0, 10], nice: false },
                            axis: null,
                        },
                        yEnd: { field: "end" },
                        y2: { field: "n" },
                        y2End: { field: "end" },
                    },
                },
            });
            await expect
                .poll(() =>
                    picks([
                        [100, 40],
                        [100, 65],
                    ])
                )
                .toEqual([-2, null]);

            // A thick, shallow curve can reach the top edge far from either cap.
            await page.goto(new URL("/scale-fixture", baseURL).href);
            await page.evaluate(launchBrowserFixture, {
                renderer,
                spec: {
                    name: "bridge",
                    width: 800,
                    height: 40,
                    padding: 0,
                    data: { values: [{ n: 1 }] },
                    mark: { type: "ribbon", filled: false, strokeWidth: 20 },
                    encoding: {
                        x: { value: 0.05 },
                        xEnd: { value: 0.1 },
                        x2: { value: 0.8 },
                        x2End: { value: 0.85 },
                    },
                },
            });
            await expect
                .poll(() =>
                    picks([
                        [140, 3],
                        [580, 37],
                        [140, 35],
                    ])
                )
                .toEqual([1, 1, null]);

            // A genomic end can remain visible when both starts lie outside the x index.
            await page.goto(new URL("/scale-fixture", baseURL).href);
            const base = 2_000_000_000;
            await page.evaluate(launchBrowserFixture, {
                renderer,
                spec: {
                    name: "bridge",
                    width: 200,
                    height: 100,
                    padding: 0,
                    data: { values: [{ n: base - 30, end: base + 6 }] },
                    mark: "ribbon",
                    encoding: {
                        x: {
                            field: "n",
                            type: "index",
                            scale: { domain: [base, base + 9], zoom: true },
                            axis: null,
                        },
                        xEnd: { field: "end" },
                        x2: { field: "n" },
                        x2End: { field: "end" },
                    },
                },
            });
            await expect
                .poll(() =>
                    picks([
                        [117, 50],
                        [124, 50],
                    ])
                )
                .toEqual([base - 30, null]);
        } finally {
            await browser.close();
        }
    });
}

for (const renderer of ["webgl", "webgpu", "canvas"]) {
    test(`mixed endpoints render and pick after zoom in ${renderer}`, async ({
        playwright,
        baseURL,
    }) => {
        const browser = await launchRendererBrowser(playwright, renderer);
        try {
            const page = await browser.newPage();
            const errors = [];
            page.on("pageerror", (error) => errors.push(error.message));
            await page.route("**/scale-fixture", (route) =>
                route.fulfill({
                    contentType: "text/html",
                    body: "<body style='margin:0'><div id='host'></div></body>",
                })
            );
            await page.goto(new URL("/scale-fixture", baseURL).href);
            await page.evaluate(launchBrowserFixture, { spec, renderer });
            const pick = (x) =>
                page.evaluate(async (x) => {
                    const bridge = globalThis.browserFixture.views.get({
                        scope: [],
                        view: "bridge",
                    });
                    const result = await bridge.marks.pick({ x, y: 70 });
                    return result.status === "hit" ? result.hit.datum.n : null;
                }, x);
            await expect.poll(() => pick(105)).toBe(2);
            // Zoom until the top endpoint is offscreen. The lower part must remain pickable.
            await page.evaluate(async () => {
                const upper = globalThis.browserFixture.debug
                    .getViewRoot()
                    .findDescendantByName("upper");
                await upper
                    .getScaleResolution("x")
                    .zoomTo([3, 8], { renderImmediately: true });
            });
            await expect.poll(() => pick(45)).toBe(2);
            expect(await pick(105)).toBeNull();
            await page.goto(new URL("/scale-fixture", baseURL).href);
            await page.evaluate(launchBrowserFixture, {
                spec: categories,
                renderer,
            });
            const endpoint = async () =>
                page.evaluate(async () => {
                    const api = globalThis.browserFixture;
                    const { blob } = await api.imageExport.svg();
                    const svg = new globalThis.DOMParser().parseFromString(
                        await blob.text(),
                        "image/svg+xml"
                    );
                    const point = svg.querySelector(
                        '[data-name="categories"] circle'
                    );
                    const line = svg.querySelector(
                        '[data-name="segment"] line'
                    );
                    if (!line) return null;
                    const y = Number(point.getAttribute("cy"));
                    const pick = await api.views
                        .get({ scope: [], view: "segment" })
                        .marks.pick({ x: 199, y });
                    return [Number(line.getAttribute("y2")), y, pick.status];
                });
            expect(await endpoint()).toBeNull();
            await page.evaluate(() =>
                globalThis.browserFixture.views
                    .get({ scope: [], view: "categories" })
                    .visibility.setOverride(true)
            );
            await expect.poll(endpoint).toEqual([15, 15, "hit"]);
            await page.evaluate(() =>
                globalThis.browserFixture.params
                    .get("order")
                    .setValue(["C", "B", "A"])
            );
            await expect.poll(endpoint).toEqual([105, 105, "hit"]);
            expect(errors).toEqual([]);
        } finally {
            await browser.close();
        }
    });
}

for (const renderer of ["webgl", "webgpu", "canvas"]) {
    test(`mapped links preserve row identity after a narrow zoom in ${renderer}`, async ({
        playwright,
        baseURL,
    }) => {
        const browser = await launchRendererBrowser(playwright, renderer);
        try {
            const page = await browser.newPage();
            await page.route("**/scale-fixture", (route) =>
                route.fulfill({
                    contentType: "text/html",
                    body: "<body style='margin:0'><div id='host'></div></body>",
                })
            );
            await page.goto(new URL("/scale-fixture", baseURL).href);
            const plot = {
                ...spec.vconcat[0],
                encoding: {
                    x: {
                        ...spec.vconcat[0].encoding.x,
                        scale: { domain: [0, 10000], zoom: true, nice: false },
                    },
                },
                data: { values: [] },
            };
            const bridge = {
                ...spec.vconcat[1],
                mark: { type: "link", linkShape: "diagonal", size: 4 },
                mapNavigation: true,
                data: {
                    values: Array.from({ length: 10000 }, (_, n) => ({ n })),
                },
            };
            await page.evaluate(launchBrowserFixture, {
                renderer,
                spec: {
                    ...spec,
                    vconcat: [plot, bridge, { ...plot, name: "lower" }],
                },
            });
            const result = await page.evaluate(async () => {
                const api = globalThis.browserFixture;
                const root = api.debug.getViewRoot();
                await root
                    .findDescendantByName("upper")
                    .getScaleResolution("x")
                    .zoomTo([4995, 5005], { renderImmediately: true });
                const { blob } = await api.imageExport.svg();
                const svg = new globalThis.DOMParser().parseFromString(
                    await blob.text(),
                    "image/svg+xml"
                );
                const hit = await api.views
                    .get({ scope: [], view: "bridge" })
                    .marks.pick({ x: 150, y: 70 });
                return {
                    domain: root
                        .findDescendantByName("lower")
                        .getScaleResolution("x")
                        .getDomain(),
                    n: hit.hit?.datum.n,
                    paths: svg.querySelectorAll('[data-name="bridge"] path')
                        .length,
                };
            });
            expect(result.domain).toEqual([4995, 5005]);
            expect(result.n).toBe(5000);
            expect(result.paths).toBeGreaterThan(0);
            expect(result.paths).toBeLessThan(20);
        } finally {
            await browser.close();
        }
    });
}
