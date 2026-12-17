import { URL } from "node:url";
import { expect, test } from "playwright/test";
import { launchBrowserFixture } from "./columnarBrowserFixture.js";

test("WebGL uses unscaled arrow directions from fields and datums", async ({
    page,
    baseURL,
}) => {
    await page.route("**/arrow-direction-fixture", (route) =>
        route.fulfill({
            contentType: "text/html",
            body: '<div id="host"></div>',
        })
    );
    await page.goto(new URL("/arrow-direction-fixture", baseURL).href);

    const spec = {
        width: 100,
        height: 100,
        padding: 0,
        data: {
            values: [
                { y: 0.75, direction: "forward" },
                { y: 0.5, direction: "none" },
                { y: 0.25, direction: "reverse" },
            ],
        },
        mark: { type: "arrow", style: "arrow-block", size: 12, strokeWidth: 0 },
        encoding: {
            x: { value: 0.2 },
            x2: { value: 0.8 },
            y: { field: "y", type: "quantitative", scale: null },
            direction: { field: "direction", type: "nominal", scale: null },
        },
    };

    async function pickCorners() {
        return page.evaluate(async () => {
            const api = globalThis.browserFixture;
            const view = api.views.root();
            const bounds = api.views.getLayoutBounds(view);
            const hits = [];
            // A flat end fills both corners. The pointed end misses the corner.
            for (const y of [30, 55, 80]) {
                for (const x of [22, 78]) {
                    const hit = await view.marks.pick({
                        x: bounds.x + x,
                        y: bounds.y + y,
                    });
                    hits.push(hit.status);
                }
            }
            return hits;
        });
    }

    await page.evaluate(launchBrowserFixture, { spec });
    // A pick can be invalidated while the initial layout settles.
    await expect
        .poll(pickCorners)
        .toEqual(["hit", "empty", "hit", "hit", "empty", "hit"]);
    await page.evaluate(() => globalThis.browserFixture.finalize());

    await page.evaluate(launchBrowserFixture, {
        spec: {
            ...spec,
            encoding: {
                ...spec.encoding,
                direction: { datum: "none", type: "nominal", scale: null },
            },
        },
    });
    await expect.poll(pickCorners).toEqual(Array(6).fill("hit"));
    await page.evaluate(() => globalThis.browserFixture.finalize());
});
