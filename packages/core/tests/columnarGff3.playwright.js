import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { expect, test } from "playwright/test";
import { launchBrowserFixture } from "./columnarBrowserFixture.js";

const example = new URL(
    "../../../examples/docs/examples/genomic-data/gff3-gene-annotations.json",
    import.meta.url
);
const file = new URL("../testFixtures/tabix/genes.gff3.gz", import.meta.url);
const fixtureUrl = "https://probe.test/genes.gff3.gz";

function specForFixture() {
    const spec = JSON.parse(readFileSync(example, "utf8"));
    Object.assign(spec.data.lazy, {
        url: fixtureUrl,
        addChrPrefix: true,
        windowSize: 100,
        debounce: 0,
    });
    spec.scales.x.domain = [
        { chrom: "chr1", pos: 95 },
        { chrom: "chr1", pos: 125 },
    ];
    return spec;
}

test.use({
    launchOptions: {
        args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
    viewport: { width: 720, height: 400 },
});

test.beforeEach(async ({ page, baseURL }) => {
    const htmlUrl = new URL("/columnar-gff3.html", baseURL).href;
    await page.route(htmlUrl, (route) =>
        route.fulfill({
            contentType: "text/html",
            body: "<body style='margin:0'><div id='host' style='width:720px;height:400px'></div></body>",
        })
    );
    for (const [url, bytes] of [
        [fixtureUrl, readFileSync(file)],
        [fixtureUrl + ".tbi", readFileSync(new URL(file.href + ".tbi"))],
    ]) {
        await page.route(url, (route) => {
            const range = /^bytes=(\d+)-(\d*)$/.exec(
                route.request().headers().range ?? ""
            );
            const start = range ? +range[1] : 0;
            const end = Math.min(
                range?.[2] ? +range[2] + 1 : bytes.length,
                bytes.length
            );
            return route.fulfill({
                status: range ? 206 : 200,
                headers: {
                    "content-type": "application/octet-stream",
                    "access-control-allow-origin": "*",
                    "access-control-expose-headers": "content-range",
                    ...(range && {
                        "content-range": `bytes ${start}-${end - 1}/${bytes.length}`,
                    }),
                },
                body: bytes.subarray(start, end),
            });
        });
    }
    await page.goto(htmlUrl);
});

test("columnar GFF3 preserves a covered window and publishes an empty replacement", async ({
    page,
}) => {
    const spec = specForFixture();
    // Check coverage synchronously on pan. A deferred domain check could
    // run after invalidateData() and reload the window we just cleared.
    spec.data.lazy.debounceMode = "window";
    await page.evaluate(launchBrowserFixture, { spec });
    const result = await page.evaluate(async () => {
        const api = globalThis.browserFixture;
        const root = api.debug.getViewRoot();
        const track = [...root.getDescendants()].find(
            (view) => view.name === "gencode-tooltip-trap"
        );
        const readout = track.getDataReadout();
        const source = root.context.dataFlow.dataSources.find(
            (source) => source.label === "gff3Source"
        );
        const resolution = source.scaleResolution;
        const waitForData = () =>
            api.awaitVisibleLazyData(globalThis.AbortSignal.timeout(5000));
        const nextFrame = () =>
            new Promise((resolve) =>
                globalThis.requestAnimationFrame(() =>
                    globalThis.requestAnimationFrame(resolve)
                )
            );
        try {
            await waitForData();
            await nextFrame();
            const first = readout.snapshot;
            const firstDomain = resolution.getDomain();
            const { getScalePositionAdjustment } =
                await import("/scales/scalePosition.js");
            const datum = first.readRow(0);
            const point = () => {
                const bounds = track.layoutCoords;
                const y = track.mark.encoders.y;
                return {
                    // Position 115 hits the transcript past the fixture's exon.
                    x: bounds.x + bounds.width * resolution.getScale()(115),
                    y:
                        bounds.y +
                        bounds.height *
                            (1 -
                                y(datum) -
                                getScalePositionAdjustment(y.scale)),
                };
            };
            const view = api.views.get({ scope: [], view: track.name });
            const hit = await view.marks.pick(point());

            await resolution.zoomTo(
                firstDomain.map((position) => position + 4)
            );
            await waitForData();
            const reusedWindow = readout.snapshot === first;

            // Clearing the loader's coverage hides the old GPU range before reload.
            source.invalidateData();
            await root.paramRuntime.whenPropagated();
            await nextFrame();
            const invalidated = await view.marks.pick(point());

            await resolution.zoomTo([220, 250]);
            await waitForData();
            return {
                firstCount: first.rowCount,
                hit: hit.status === "hit" ? hit.hit.datum : hit.status,
                reusedWindow,
                invalidated: invalidated.status,
                replacementReady: readout.completed,
                replacementCount: readout.getItemCount(),
                advanced: readout.dataRevision > first.revision,
            };
        } finally {
            api.finalize();
        }
    });
    expect(result).toMatchObject({
        firstCount: 1,
        hit: { start: 101, end: 120, type: "mRNA" },
        reusedWindow: true,
        invalidated: "empty",
        replacementReady: true,
        replacementCount: 0,
        advanced: true,
    });
});

test("lazy columnar processing errors reject the browser readiness wait", async ({
    page,
}) => {
    const spec = specForFixture();
    spec.transform.push({
        type: "formula",
        expr: "datum.missing_field",
        as: "failure",
    });
    await page.evaluate(launchBrowserFixture, { spec });
    const failure = await page.evaluate(async () => {
        const api = globalThis.browserFixture;
        try {
            await api.awaitVisibleLazyData(
                globalThis.AbortSignal.timeout(5000)
            );
        } catch (error) {
            return error.message;
        } finally {
            api.finalize();
        }
    });
    expect(failure).toContain('Invalid field "missing_field"');
});
