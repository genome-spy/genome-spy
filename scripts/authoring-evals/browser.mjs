import assert from "node:assert/strict";
import { access, stat } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { URL } from "node:url";
import { chromium } from "playwright";

/** @typedef {import("@genome-spy/core/types/embedApi.js").EmbedResult} EmbedResult */
/** @typedef {import("playwright").Page} Page */
/** @typedef {import("playwright").JSHandle<EmbedResult>} EmbedHandle */

/**
 * Open a static submission in a fresh browser with local resources.
 * @param {string} root
 * @param {(page: Page, api: EmbedHandle, loaded: Set<string>) => Promise<void>} check
 */
export async function withPreview(root, check) {
    await access(join(root, "index.html"));
    const browser = await chromium.launch({
        args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });

    try {
        const page = await browser.newPage({
            viewport: { width: 1000, height: 650 },
            reducedMotion: "reduce",
        });
        page.setDefaultTimeout(10_000);
        /** @type {string[]} */
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        const origin = "http://genomespy-eval.test";
        const loaded = new Set();
        await page.route("**/*", async (route) => {
            const url = new URL(route.request().url());
            const file = resolve(root, "." + decodeURIComponent(url.pathname));
            if (url.origin !== origin || !file.startsWith(root + sep)) {
                errors.push("Browser resource must be local: " + url.href);
                await route.abort();
                return;
            }

            const info = await stat(file).catch(() => undefined);
            if (!info?.isFile()) {
                if (url.pathname !== "/favicon.ico") {
                    errors.push("Missing browser resource: " + url.pathname);
                }
                await route.fulfill({ status: 404 });
                return;
            }

            await route.fulfill({ path: file });
            loaded.add(url.pathname);
        });

        try {
            await page.goto(origin + "/index.html");
            await page.waitForFunction(() => "genomeSpy" in globalThis.window);
            await page.locator("canvas").first().waitFor({ state: "visible" });
            const api = await page.evaluateHandle(
                () =>
                    /** @type {Window & {genomeSpy: EmbedResult}} */ (
                        globalThis.window
                    ).genomeSpy
            );
            await check(page, api, loaded);
        } catch (error) {
            assert.deepEqual(errors, [], "Browser page errors.");
            throw error;
        }
        assert.deepEqual(errors, [], "Browser page errors.");
    } finally {
        await browser.close();
    }
}

/** @param {EmbedHandle} api */
export async function visiblePointCounts(api) {
    const { layers } = await api.evaluate((instance) =>
        instance.imageExport.analyzeSvg()
    );
    return layers
        .filter((layer) => layer.markType === "point")
        .map((layer) => layer.instanceCount);
}

/**
 * @param {Page} page
 * @param {string} project
 */
export async function saveRender(page, project) {
    await page.screenshot({
        path: join(project, "render.png"),
        animations: "disabled",
    });
}
