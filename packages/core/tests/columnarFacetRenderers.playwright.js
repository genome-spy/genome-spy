import process from "node:process";
import { URL } from "node:url";
import { expect, test } from "playwright/test";
import {
    launchBrowserFixture,
    launchRendererBrowser,
} from "./columnarBrowserFixture.js";

const initial = [
    { id: "a", group: "A", visible: true },
    { id: "b", group: "B", visible: false },
    { id: "c", group: "C", visible: true },
];

const replacement = [
    { id: "a", group: "A", visible: false },
    { id: "new b", group: "B", visible: true },
    { id: "new c", group: "C", visible: true },
];

const spec = {
    name: "facets",
    padding: 0,
    spacing: 0,
    config: { view: { stroke: null } },
    data: { name: "points" },
    datasets: { points: initial },
    facet: { column: { field: "group", header: null } },
    spec: {
        name: "points",
        width: 80,
        height: 60,
        transform: [{ type: "filter", expr: "datum.visible" }],
        mark: { type: "point", size: 180, color: "red" },
        encoding: {
            x: { value: 0.5 },
            y: { value: 0.5 },
        },
    },
};

for (const renderer of ["webgl", "webgpu", "canvas"]) {
    test(`columnar facets render, pick, and refresh in ${renderer}`, async ({
        playwright,
        baseURL,
    }) => {
        const browser = await launchRendererBrowser(playwright, renderer);
        try {
            const columnar = await runFixture(
                await browser.newPage(),
                baseURL,
                renderer,
                "interleave"
            );
            const pinned = process.env.GENOMESPY_PINNED_ROW_URL;
            if (pinned) {
                const row = await runFixture(
                    await browser.newPage(),
                    pinned,
                    renderer
                );
                expect(columnar).toEqual(row);
            }
        } finally {
            await browser.close();
        }
    });
}

for (const renderer of ["webgl", "webgpu"]) {
    test(`worker facets render, pick, and refresh in ${renderer}`, async ({
        playwright,
        baseURL,
    }) => {
        const browser = await launchRendererBrowser(playwright, renderer);
        try {
            await runFixture(
                await browser.newPage(),
                baseURL,
                renderer,
                "worker"
            );
        } finally {
            await browser.close();
        }
    });
}

async function runFixture(page, origin, renderer, mode = "baseline") {
    const worker = mode === "worker";
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/facet-renderer-fixture", (route) =>
        route.fulfill({
            contentType: "text/html",
            body: "<body style='margin:0'><div id='host'></div></body>",
        })
    );
    await page.goto(new URL("/facet-renderer-fixture", origin).href);
    await page.evaluate(launchBrowserFixture, {
        spec: worker
            ? { ...spec, spec: { ...spec.spec, execution: "worker" } }
            : spec,
        renderer,
        worker,
    });

    // The three equal-width cells have no headers, spacing, or axes.
    const pick = () =>
        page.evaluate(async () => {
            const mark = globalThis.browserFixture.views.get({
                scope: [],
                view: "points",
            }).marks;
            const picks = [];
            for (const x of [40, 120, 200]) {
                const result = await mark.pick({ x, y: 30 });
                picks.push(
                    result.status === "hit" ? result.hit.datum.id : null
                );
            }
            return picks;
        });
    const svgPoints = () =>
        page.evaluate(async () => {
            const { blob } = await globalThis.browserFixture.imageExport.svg();
            const svg = new globalThis.DOMParser().parseFromString(
                await blob.text(),
                "image/svg+xml"
            );
            return Array.from(
                svg.querySelectorAll('[data-mark-type="point"] circle'),
                (point) => Number(point.getAttribute("cx"))
            );
        });

    const canvas = page.locator("#host canvas");
    const capture = async () => (await canvas.screenshot()).toString("base64");

    const interleave = mode === "interleave" && renderer !== "canvas";
    const hoveredId = () => page.evaluate(() => globalThis.hoveredId);
    try {
        await expect.poll(pick).toEqual(["a", null, "c"]);
        if (interleave) {
            await page.evaluate(() =>
                globalThis.browserFixture.views
                    .get({ scope: [], view: "points" })
                    .marks.observeHover((hit) => {
                        globalThis.hoveredId = hit?.datum.id;
                    })
            );
            await canvas.hover({ position: { x: 40, y: 30 } });
            await expect.poll(hoveredId).toBe("a");
        }
        const beforeFrame = await capture();
        const before = await svgPoints();
        expect(before).toEqual([40, 200]);

        const update = page.evaluate(
            async ({ rows, interleave, worker }) => {
                const { views, debug } = globalThis.browserFixture;
                const dataset = views.get({
                    scope: [],
                    view: "facets",
                }).datasets;
                if (!interleave) {
                    dataset.set("points", rows);
                    // No reply can arrive in the same JS turn as the update.
                    if (worker)
                        views
                            .get({ scope: [], view: "points" })
                            .data.read({ scope: "all", limit: 10 });
                    return;
                }

                const root = debug.getViewRoot();
                const readout = root
                    .getDescendants()
                    .find((view) => view.name === "points")
                    .getDataReadout();
                const mark = views.get({ scope: [], view: "points" }).marks;
                const pickLeft = () => mark.pick({ x: 40, y: 30 });
                const revision = readout.dataRevision;
                const outstanding = pickLeft();
                dataset.set("points", rows);
                const published = readout.dataRevision > revision;
                const beforeFrame = pickLeft();
                const picks = await Promise.all([outstanding, beforeFrame]);
                return {
                    published,
                    hits: picks.map((pick) =>
                        pick.status === "hit" ? pick.hit.datum.id : pick.status
                    ),
                };
            },
            { rows: replacement, interleave, worker }
        );
        if (worker)
            await expect(update).rejects.toThrow("View data is not ready");
        else if (interleave) {
            const interleaved = await update;
            expect(interleaved.published).toBe(true);
            expect(interleaved.hits).toEqual(["invalidated", "invalidated"]);
        } else await update;

        await expect.poll(pick).toEqual([null, "new b", "new c"]);
        if (interleave) {
            await canvas.hover({ position: { x: 120, y: 30 } });
            await expect.poll(hoveredId).toBe("new b");
            await page.mouse.move(0, 100);
        }
        const after = await svgPoints();
        const afterFrame = await capture();
        expect(after).toEqual([120, 200]);
        expect(afterFrame).not.toBe(beforeFrame);
        expect(errors).toEqual([]);
        return { beforeFrame, afterFrame };
    } finally {
        await page.evaluate(() => globalThis.browserFixture.finalize());
        await page.close();
    }
}
