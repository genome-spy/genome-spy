import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { URL } from "node:url";
import { chromium } from "playwright";
import { resolveLocalFile } from "../../packages/cli/src/localFiles.js";

/** @typedef {import("@genome-spy/core/types/embedApi.js").EmbedResult} EmbedResult */
/** @typedef {import("playwright").Page} Page */
/** @typedef {import("playwright").JSHandle<EmbedResult>} EmbedHandle */

/**
 * Open a static submission in a fresh browser with local resources.
 * @param {string} root
 * @param {(page: Page, api: EmbedHandle, loaded: Set<string>) => Promise<void>} check
 */
export async function withPreview(root, check) {
    const projectRoot = await realpath(root);
    await resolveLocalFile(projectRoot, "index.html");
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
            if (url.origin !== origin) {
                errors.push("Browser resource must be local: " + url.href);
                await route.abort();
                return;
            }

            try {
                const { canonical } = await resolveLocalFile(
                    projectRoot,
                    "." + decodeURIComponent(url.pathname)
                );
                await route.fulfill({ path: canonical });
                loaded.add(url.pathname);
            } catch {
                if (url.pathname !== "/favicon.ico") {
                    errors.push(
                        "Unavailable browser resource: " + url.pathname
                    );
                }
                await route.fulfill({ status: 404 });
            }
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
