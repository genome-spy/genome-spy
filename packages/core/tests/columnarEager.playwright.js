import process from "node:process";
import { URL } from "node:url";
import { expect, test } from "playwright/test";
import { csv, data, eagerFixture } from "./columnarEagerFixture.js";

function browserSpec() {
    const spec = eagerFixture();
    spec.padding = 0;
    spec.spacing = 0;
    spec.config = { view: { stroke: null } };
    for (const view of spec.vconcat) {
        view.width = 100;
        view.height = 80;
        view.mark = { type: "point", color: "red" };
        view.encoding.x = {
            field: "pos",
            type: "quantitative",
            axis: null,
            scale: { domain: [0, 8] },
        };
        view.encoding.y.scale = { domain: [0, 100] };
    }
    return spec;
}

async function runScene(page, origin, columnar) {
    await page.route(new URL("/columnar-eager.html", origin).href, (route) =>
        route.fulfill({
            contentType: "text/html",
            body: "<body style='margin:0'><div id='host'></div></body>",
        })
    );
    for (const [i, url] of data.url.entries()) {
        await page.route(url, (route) =>
            route.fulfill({
                contentType: "text/csv",
                headers: { "access-control-allow-origin": "*" },
                body: csv[i],
            })
        );
    }
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(new URL("/columnar-eager.html", origin).href);

    const flow = await page.evaluate(
        async ({ spec, columnar }) => {
            const { GenomeSpy, embed } = await import("/index.js");
            let launch = embed;
            if (columnar) {
                const { initializeColumnarViewData } =
                    await import("/data/columnarViewBinding.js");
                const { createEmbed } = await import("/embedFactory.js");
                launch = createEmbed(
                    class extends GenomeSpy {
                        async initializeData(root, onDataFlowBuilt) {
                            await initializeColumnarViewData(
                                root,
                                onDataFlowBuilt
                            );
                        }
                    }
                );
            }

            const api = await launch("#host", spec, { renderer: "webgl" });
            globalThis.eagerScene = api;
            const root = api.debug.getViewRoot();
            const view = [...root.getDescendants()].find(
                (view) => view.name === "scaled"
            );
            return {
                readout: view.getDataReadout().constructor.name,
                rowCollectors: root.context.dataFlow.collectors.length,
            };
        },
        { spec: browserSpec(), columnar }
    );
    if (columnar) {
        expect(flow).toEqual({ readout: "ColumnarReadout", rowCollectors: 0 });
    } else {
        expect(flow.readout).toBe("Collector");
        expect(flow.rowCollectors).toBeGreaterThan(0);
    }

    // The lookup gives b and c scores of 42 and 64 in the 100 px wide view.
    const points = [
        { x: 50, y: 46 },
        { x: 75, y: 29 },
    ];
    const canvas = page.locator("#host canvas");
    const sample = async () => {
        const png = await canvas.screenshot();
        return page.evaluate(
            async ({ bytes, points }) => {
                const scene = globalThis.eagerScene;
                const bitmap = await globalThis.createImageBitmap(
                    new globalThis.Blob([new Uint8Array(bytes)], {
                        type: "image/png",
                    })
                );
                const context = new globalThis.OffscreenCanvas(
                    bitmap.width,
                    bitmap.height
                ).getContext("2d");
                context.drawImage(bitmap, 0, 0);
                bitmap.close();
                const scaled = scene.views.get({ scope: [], view: "scaled" });
                const samples = [];
                for (const point of points) {
                    const rgba = Array.from(
                        context.getImageData(point.x, point.y, 1, 1).data
                    );
                    const pick = await scaled.marks.pick(point);
                    samples.push({
                        rgba,
                        pick:
                            pick.status === "hit"
                                ? pick.hit.datum
                                : pick.status,
                    });
                }
                return samples;
            },
            { bytes: Array.from(png), points }
        );
    };

    try {
        const red = [255, 0, 0, 255];
        const kept = {
            rgba: red,
            pick: { key: "c", pos: 6, bonus: 4, score: 64 },
        };
        await expect
            .poll(sample)
            .toEqual([
                { rgba: red, pick: { key: "b", pos: 4, bonus: 2, score: 42 } },
                kept,
            ]);
        await page.evaluate(() =>
            globalThis.eagerScene.views
                .get({ scope: [], view: "scaled" })
                .params.get("cutoff")
                .setValue(5)
        );
        await expect
            .poll(sample)
            .toEqual([{ rgba: [255, 255, 255, 255], pick: "empty" }, kept]);
        const failedSources = await page.evaluate(() =>
            globalThis.eagerScene.dataLoading
                .getSnapshot()
                .filter((entry) => entry.status === "error")
        );
        expect(failedSources).toEqual([]);
        expect(errors).toEqual([]);
    } finally {
        await page.evaluate(() => globalThis.eagerScene.finalize());
    }
}

test("eager columnar data reaches the browser frame and picking after replay", async ({
    playwright,
    baseURL,
}) => {
    const browser = await playwright.chromium.launch({
        args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });
    try {
        await runScene(await browser.newPage(), baseURL, true);
        const pinned = process.env.GENOMESPY_PINNED_ROW_URL;
        if (pinned) await runScene(await browser.newPage(), pinned, false);
    } finally {
        await browser.close();
    }
});
