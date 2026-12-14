import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { access } from "node:fs/promises";
import { join, resolve } from "node:path";
import process from "node:process";
import { expect } from "playwright/test";
import { saveRender, visiblePointCounts, withPreview } from "../browser.mjs";

/** @param {string} project */
async function grade(project) {
    await access(join(project, "src", "spec.ts"));
    await access(join(project, "src", "main.ts"));

    const binaries = join(project, "node_modules", ".bin");
    const options = /** @type {const} */ ({
        cwd: project,
        stdio: "inherit",
        timeout: 60_000,
    });
    // Check both submitted entry points even when the project config only
    // references other tsconfigs and has no inputs of its own.
    execFileSync(
        join(binaries, "tsc"),
        [
            "--ignoreConfig",
            "--strict",
            "--noEmit",
            "--skipLibCheck",
            "--target",
            "ES2023",
            "--module",
            "ESNext",
            "--moduleResolution",
            "Bundler",
            "--types",
            "vite/client",
            "src/spec.ts",
            "src/main.ts",
        ],
        options
    );
    globalThis.console.log("PASS: TypeScript spec and app compile.");
    execFileSync(
        join(binaries, "vite"),
        ["build", "--logLevel", "warn"],
        options
    );

    await withPreview(join(project, "dist"), async (page, api) => {
        const variantIds = () =>
            api.evaluate((instance) => {
                const { rows } = instance.views
                    .get({ scope: [], view: "variants" })
                    .data.read({ scope: "all", limit: 4 });
                return rows.map((row) => row.id).sort();
            });

        await expect.poll(() => visiblePointCounts(api)).toEqual([2]);
        assert.deepEqual(
            await variantIds(),
            ["A-101", "A-205"],
            "Start with Cohort A."
        );
        await page.locator("#cohort").selectOption("b");
        await expect.poll(() => visiblePointCounts(api)).toEqual([3]);
        assert.deepEqual(
            await variantIds(),
            ["B-120", "B-207", "B-318"],
            "Cohort B should replace the plotted variants."
        );
        assert.ok(
            await api.evaluate(
                (instance) =>
                    instance === Reflect.get(globalThis.window, "genomeSpy")
            ),
            "Cohort switching must update the existing embed."
        );

        const canvas = page.locator("canvas").first();
        await expect(canvas).not.toHaveCSS("opacity", "0");
        const point = await api.evaluate(async (instance) => {
            // Use the export to locate the leftmost circle in the live canvas.
            // This keeps the browser click independent of axis and page layout.
            const { blob } = await instance.imageExport.svg();
            const svg = new globalThis.DOMParser().parseFromString(
                await blob.text(),
                "image/svg+xml"
            ).documentElement;
            svg.setAttribute("style", "position:fixed;left:-10000px;top:0");
            globalThis.document.body.append(svg);
            try {
                const viewport = svg.getBoundingClientRect();
                const circles = Array.from(
                    svg.querySelectorAll('[data-mark-type="point"] circle')
                );
                const bounds = circles.map((circle) =>
                    circle.getBoundingClientRect()
                );
                bounds.sort((a, b) => a.x - b.x);
                const [leftmost] = bounds;
                if (!leftmost)
                    throw new Error("No circle mark available to click.");
                return {
                    x:
                        (leftmost.x + leftmost.width / 2 - viewport.x) /
                        viewport.width,
                    y:
                        (leftmost.y + leftmost.height / 2 - viewport.y) /
                        viewport.height,
                };
            } finally {
                svg.remove();
            }
        });
        const bounds = await canvas.boundingBox();
        assert.ok(bounds, "Expected a visible plot canvas.");
        await canvas.click({
            position: { x: point.x * bounds.width, y: point.y * bounds.height },
        });
        await expect(page.locator("#selected-variant")).toHaveText("B-120");
        await saveRender(page, project);
    });
}

const [directory] = process.argv.slice(2);
if (!directory) {
    throw new Error("Usage: node grade.mjs <project-directory>");
}

try {
    await grade(resolve(directory));
    globalThis.console.log(
        "PASS: Browser rendered both cohorts and picked variant B-120. Review render.png."
    );
} catch (error) {
    globalThis.console.error("FAIL: " + error.message);
    process.exitCode = 1;
}
