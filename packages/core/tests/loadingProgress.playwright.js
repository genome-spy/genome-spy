import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:http";
import {
    clearInterval,
    clearTimeout,
    setInterval,
    setTimeout,
} from "node:timers";
import { gzipSync } from "node:zlib";
import process from "node:process";
import { expect, test } from "playwright/test";

const json = '{"measuredRows":[{"x":3}]}';
/** @type {import("node:http").Server[]} */
const servers = [];
test.afterEach(() => {
    for (const server of servers.splice(0)) {
        server.close();
        server.closeAllConnections();
    }
});

/**
 * Use real responses so Fetch supplies the response type, body chunks, and CORS filtering.
 */
async function serve() {
    const size = process.env.GENOMESPY_LARGE_DOWNLOAD_TEST
        ? 100_000_000
        : 100_000;
    const chunk = Buffer.alloc(
        process.env.GENOMESPY_LARGE_DOWNLOAD_TEST ? 1_250_000 : 10_000,
        " "
    );
    const server = createServer((request, response) => {
        switch (request.url) {
            case "/paced": {
                response.writeHead(200, {
                    "content-type": "application/json",
                    "content-length": size,
                });
                response.write(json);
                let remaining = size - json.length;
                const timer = setInterval(() => {
                    const count = Math.min(remaining, chunk.length);
                    response.write(chunk.subarray(0, count));
                    remaining -= count;
                    if (!remaining) response.end();
                }, 100);
                response.on("close", () => clearInterval(timer));
                break;
            }
            case "/fast":
                response.end(json);
                break;
            case "/cors-gzip": {
                const encoded = gzipSync(json + " ".repeat(100_000));
                response.writeHead(200, {
                    "access-control-allow-origin": "*",
                    "content-type": "application/json",
                    "content-encoding": "gzip",
                    "content-length": encoded.length,
                });
                response.write(encoded.subarray(0, encoded.length - 8));
                const timer = setTimeout(
                    () => response.end(encoded.subarray(-8)),
                    700
                );
                response.on("close", () => clearTimeout(timer));
                break;
            }
            default:
                response.setHeader("content-type", "text/html");
                response.end("<!doctype html><div id='host'></div>");
        }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    servers.push(server);
    const address = /** @type {import("node:net").AddressInfo} */ (
        server.address()
    );
    return "http://127.0.0.1:" + address.port;
}

/**
 * @param {import("playwright/test").Page} page
 * @param {string} coreOrigin
 * @param {string} url
 */
async function launch(page, coreOrigin, url) {
    await page.evaluate(
        async ({ coreOrigin, url }) => {
            const { GenomeSpy } = await import(coreOrigin + "/index.js");
            const readLabel = () =>
                globalThis.document
                    .querySelector(".loading-indicators .loading span")
                    ?.textContent.trim();
            const frames = new Set();
            const processingBeforeParse = [];
            const labelsAtParse = [];
            const sample = () => {
                const label = readLabel();
                if (label) frames.add(label);
                globalThis.requestAnimationFrame(sample);
            };
            globalThis.requestAnimationFrame(sample);

            const parse = JSON.parse;
            JSON.parse = (source, reviver) => {
                if (
                    typeof source === "string" &&
                    source.startsWith('{"measuredRows"')
                ) {
                    processingBeforeParse.push(frames.has("Processing..."));
                    labelsAtParse.push(readLabel());
                    const until = globalThis.performance.now() + 60;
                    while (globalThis.performance.now() < until) {
                        // Simulate a synchronous format reader that occupies a frame.
                    }
                }
                return parse(source, reviver);
            };

            const track = {
                width: 160,
                height: 50,
                mark: "point",
                transform: [
                    { type: "formula", expr: "datum.x * 2", as: "twice" },
                ],
                encoding: {
                    x: { field: "twice", type: "quantitative", axis: null },
                },
            };
            const engine = new GenomeSpy(
                globalThis.document.querySelector("#host"),
                {
                    params: [{ name: "url", value: url }],
                    data: {
                        url: { expr: "url" },
                        format: { type: "json", property: "measuredRows" },
                    },
                    vconcat: [track, track],
                },
                { renderer: "canvas" }
            );
            globalThis.loadingTest = {
                frames,
                processingBeforeParse,
                labelsAtParse,
                engine,
                launched: engine.launch(),
            };
        },
        { coreOrigin, url }
    );
}

test("shows one startup percentage and paints processing before parsing a fast reload", async ({
    page,
    baseURL,
}) => {
    const origin = await serve();
    await page.goto(origin);
    await launch(page, baseURL, origin + "/paced");
    const overlay = page.locator(".loading-indicators .loading");
    await expect(overlay).toHaveText("Loading...");
    await page.evaluate(() => globalThis.loadingTest.engine.computeLayout());
    await expect(overlay).toHaveCount(1);
    await expect(overlay).toHaveText(/^\s*Loading \(\d+%\)\s*$/);
    expect(await page.evaluate(() => globalThis.loadingTest.launched)).toBe(
        true
    );

    const initial = await page.evaluate(() => {
        const { frames, processingBeforeParse, labelsAtParse } =
            globalThis.loadingTest;
        const result = {
            percentages: [...frames].filter((label) =>
                label.startsWith("Loading (")
            ).length,
            processingBeforeParse: processingBeforeParse[0],
            labelAtParse: labelsAtParse[0],
        };
        frames.clear();
        return result;
    });
    expect(initial.percentages).toBeGreaterThan(1);
    expect(initial.processingBeforeParse).toBe(true);
    expect(initial.labelAtParse).toBe("Processing...");

    await page.evaluate(
        (url) => globalThis.loadingTest.engine.getParam("url").setValue(url),
        origin + "/fast"
    );
    await expect
        .poll(() =>
            page.evaluate(() => globalThis.loadingTest.labelsAtParse.length)
        )
        .toBe(2);
    await expect(overlay).toHaveCount(0);
    expect(
        await page.evaluate(() => ({
            labels: [...globalThis.loadingTest.frames],
            processingBeforeParse:
                globalThis.loadingTest.processingBeforeParse[1],
            labelAtParse: globalThis.loadingTest.labelsAtParse[1],
        }))
    ).toEqual({
        labels: expect.arrayContaining(["Processing..."]),
        processingBeforeParse: true,
        labelAtParse: "Processing...",
    });
    expect(
        await page.evaluate(() =>
            [...globalThis.loadingTest.frames].some((label) =>
                label.startsWith("Loading (")
            )
        )
    ).toBe(false);
    await page.evaluate(() => globalThis.loadingTest.engine.destroy());
});

test("keeps a CORS-decoded download indeterminate when its encoding is hidden", async ({
    page,
    baseURL,
}) => {
    const origin = await serve();
    const dataOrigin = await serve();
    await page.goto(origin);
    await launch(page, baseURL, dataOrigin + "/cors-gzip");
    await expect(page.locator(".loading-indicators .loading")).toHaveText(
        "Loading..."
    );
    expect(await page.evaluate(() => globalThis.loadingTest.launched)).toBe(
        true
    );

    const result = await page.evaluate(() => {
        const { frames, processingBeforeParse, labelsAtParse, engine } =
            globalThis.loadingTest;
        engine.destroy();
        return { frames: [...frames], processingBeforeParse, labelsAtParse };
    });
    expect(result.frames).toEqual(["Loading...", "Processing..."]);
    expect(result.processingBeforeParse).toEqual([true]);
    expect(result.labelsAtParse).toEqual(["Processing..."]);
});
