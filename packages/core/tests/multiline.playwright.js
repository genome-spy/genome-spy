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
    const hits = await page.evaluate(async () => {
        const { marks } = globalThis.browserFixture.views.get({
            scope: [],
            view: "labels",
        });
        const result = [];
        for (const y of [25, 50, 75])
            result.push((await marks.pick({ x: 70, y })).status === "hit");
        return result;
    });
    expect(hits).toEqual([false, true, false]);
});
