import { expect, test } from "playwright/test";
import {
    launchBrowserFixture,
    launchRendererBrowser,
} from "./columnarBrowserFixture.js";

for (const renderer of ["webgl", "webgpu", "canvas"]) {
    test(
        "picks one ranged label across line count changes in " + renderer,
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
                        for (const y of multiline ? [25, 75] : [50]) {
                            const result = await marks.pick({ x: 70, y });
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
