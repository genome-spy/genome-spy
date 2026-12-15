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
const processing = [{ painted: true, label: "Processing..." }];
const exposeEncoding = {
    "access-control-allow-origin": "*",
    "access-control-expose-headers":
        "Access-Control-Expose-Headers, Content-Encoding",
};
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
            case "/paced":
            case "/cors-paced": {
                response.writeHead(200, {
                    ...(request.url === "/cors-paced" ? exposeEncoding : {}),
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
            case "/cors-gzip":
            case "/cors-gzip-exposed": {
                // Leave enough decoded data pending that an incorrect meter could show a percentage.
                const encoded = gzipSync(json + " ".repeat(100_000), {
                    level: 0,
                });
                response.writeHead(200, {
                    "access-control-allow-origin": "*",
                    ...(request.url === "/cors-gzip-exposed"
                        ? exposeEncoding
                        : {}),
                    "content-type": "application/json",
                    "content-encoding": "gzip",
                    "content-length": encoded.length,
                });
                response.write(encoded.subarray(0, 32_000));
                const timer = setTimeout(
                    () => response.end(encoded.subarray(32_000)),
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
            const parses = [];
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
                    parses.push({
                        painted: frames.has("Processing..."),
                        label: readLabel(),
                    });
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
                    hconcat: [
                        track,
                        { ...track, width: 24, height: 180 },
                        { ...track, width: 24 },
                    ],
                },
                { renderer: "canvas" }
            );
            globalThis.loadingTest = {
                parses,
                engine,
                launched: engine.launch(),
                take() {
                    const labels = [...frames];
                    frames.clear();
                    return { labels, parses: parses.splice(0) };
                },
            };
        },
        { coreOrigin, url }
    );
}

test("moves progress from the canvas fallback to tracks and paints before parsing", async ({
    page,
    baseURL,
}) => {
    const origin = await serve();
    await page.goto(origin);
    await launch(page, baseURL, origin + "/paced");
    const overlay = page.locator(".loading-indicators .loading");
    await expect(overlay).toHaveCount(1);
    await expect(overlay).toHaveText("Loading...");
    await page.evaluate(() => globalThis.loadingTest.engine.computeLayout());
    await expect(overlay).toHaveCount(3);
    await expect(overlay.first()).toHaveText(/^\s*Loading \(\d+%\)\s*$/);
    expect((await overlay.first().boundingBox()).height).toBeLessThan(30);

    // The full progress label should run along the narrow track in one line.
    const narrow = await overlay.nth(1).boundingBox();
    expect(narrow.width).toBeLessThanOrEqual(24);
    expect(narrow.height).toBeGreaterThan(60);
    expect(narrow.height).toBeLessThanOrEqual(180);
    await expect(overlay.last().locator("img")).toBeVisible();
    await expect(overlay.last().locator("span").first()).toBeHidden();

    expect(await page.evaluate(() => globalThis.loadingTest.launched)).toBe(
        true
    );

    const initial = await page.evaluate(() => globalThis.loadingTest.take());
    expect(
        initial.labels.filter((label) => label.startsWith("Loading (")).length
    ).toBeGreaterThan(1);
    expect(initial.parses).toEqual(processing);

    await page.evaluate(
        (url) => globalThis.loadingTest.engine.getParam("url").setValue(url),
        origin + "/fast"
    );
    await expect
        .poll(() => page.evaluate(() => globalThis.loadingTest.parses.length))
        .toBe(1);
    await expect(overlay).toHaveCount(0);
    const reload = await page.evaluate(() => globalThis.loadingTest.take());
    expect(reload.parses).toEqual(processing);
    expect(reload.labels.some((label) => label.startsWith("Loading ("))).toBe(
        false
    );
    await page.evaluate(() => globalThis.loadingTest.engine.destroy());
});

test("shows cross-origin progress when the response exposes its encoding headers", async ({
    page,
    baseURL,
}) => {
    const origin = await serve();
    const dataOrigin = await serve();
    await page.goto(origin);
    await launch(page, baseURL, dataOrigin + "/cors-paced");
    await expect(
        page.locator(".loading-indicators .loading span").first()
    ).toHaveText(/^Loading \(\d+%\)$/);
    expect(await page.evaluate(() => globalThis.loadingTest.launched)).toBe(
        true
    );
    expect(
        (await page.evaluate(() => globalThis.loadingTest.take())).parses
    ).toEqual(processing);
});

for (const exposed of [false, true]) {
    test(`keeps an HTTP gzip response indeterminate with ${exposed ? "visible" : "hidden"} encoding`, async ({
        page,
        baseURL,
    }) => {
        const origin = await serve();
        const dataOrigin = await serve();
        await page.goto(origin);
        await launch(
            page,
            baseURL,
            dataOrigin + (exposed ? "/cors-gzip-exposed" : "/cors-gzip")
        );
        await expect(page.locator(".loading-indicators .loading")).toHaveText(
            "Loading..."
        );
        expect(await page.evaluate(() => globalThis.loadingTest.launched)).toBe(
            true
        );

        expect(
            await page.evaluate(() => globalThis.loadingTest.take())
        ).toEqual({
            labels: ["Loading...", "Processing..."],
            parses: processing,
        });
    });
}
