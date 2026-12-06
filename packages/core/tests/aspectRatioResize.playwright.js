import { expect, test } from "playwright/test";

test.use({
    launchOptions: {
        ignoreDefaultArgs: ["--hide-scrollbars"],
        args: ["--disable-features=OverlayScrollbar"],
    },
});

test("a classic scrollbar settles around a width-driven chart", async ({
    page,
}) => {
    await page.route("**/aspect-ratio-fixture", (route) =>
        route.fulfill({
            contentType: "text/html",
            body: `<!doctype html>
                <style>
                    body { margin: 0 }
                    html::-webkit-scrollbar { width: 15px }
                </style>
                <div id="host"></div>`,
        })
    );
    // The full-width layout is 620 px tall, and the gutter reduces it to 612.5 px.
    await page.setViewportSize({ width: 900, height: 616 });
    await page.goto("/aspect-ratio-fixture");
    await page.evaluate(async () => {
        const { embed } = await import("/index.js");
        const plot = { width: "container", aspectRatio: 1, mark: "point" };
        await embed(
            "#host",
            {
                padding: 0,
                spacing: 20,
                data: { values: [{}] },
                vconcat: [
                    { spacing: 20, hconcat: [plot, { ...plot }] },
                    { width: "container", height: 160, mark: "rect" },
                ],
            },
            { renderer: "canvas" }
        );
    });

    const canvas = page.locator("#host canvas");
    await expect(canvas).toHaveCSS("width", "885px");
    const widths = await canvas.evaluate(async (element) => {
        const widths = new Set();
        for (let frame = 0; frame < 8; frame++) {
            await new Promise((resolve) =>
                globalThis.requestAnimationFrame(resolve)
            );
            widths.add(globalThis.getComputedStyle(element).width);
        }
        return [...widths];
    });
    expect(widths).toEqual(["885px"]);
    await expect(canvas).toHaveCSS("height", "612.5px");

    await page.setViewportSize({ width: 900, height: 650 });
    await expect(canvas).toHaveCSS("width", "900px");
    await expect(canvas).toHaveCSS("height", "620px");
});
