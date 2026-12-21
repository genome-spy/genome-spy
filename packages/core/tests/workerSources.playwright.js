import { expect, test } from "playwright/test";
import { launchBrowserFixture } from "./columnarBrowserFixture.js";

test("loads a relative BED URL in a dedicated worker with its own format registry", async ({
    page,
}) => {
    await page.route("**/example/index.html", (route) =>
        route.fulfill({
            contentType: "text/html",
            body: '<div id="host" style="width:300px;height:120px"></div>',
        })
    );
    await page.route("**/example/features.bed", (route) =>
        route.fulfill({ body: "chr1\t1\t10\nchr1\t12\t20\n" })
    );
    await page.goto("/example/index.html");
    await page.evaluate(launchBrowserFixture, {
        renderer: "canvas",
        worker: true,
        spec: {
            name: "summary",
            execution: "worker",
            data: { url: "features.bed" },
            transform: [{ type: "aggregate" }],
            mark: "point",
        },
    });
    const rows = await page.evaluate(
        () =>
            globalThis.browserFixture.views
                .get({ scope: [], view: "summary" })
                .data.read({ scope: "all", limit: 1 }).rows
    );
    expect(rows).toMatchObject([{ count: 2 }]);
});
