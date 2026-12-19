import { test, expect } from "@playwright/test";

/** @param {import("@playwright/test").Page} page */
function colorDomain(page) {
    return page.evaluate(async () => {
        const { getCurrentEmbedResult } = await import("/index.js");
        return getCurrentEmbedResult()
            ?.getScaleResolutionByName("point-color")
            ?.getDomain();
    });
}

test("reports invalid spec edits and renders the corrected spec", async ({
    page,
}) => {
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.route("**/missing-sincos.csv", (route) =>
        route.fulfill({ status: 404 })
    );
    await page.goto("/?spec=/examples/core/first.json");

    const editor = page.locator("code-editor .cm-content");
    const diagnostic = editor.locator(".cm-lintRange-error");
    const preview = page.locator("#genome-spy-container");
    const canvas = preview.locator("canvas");
    const loading = preview.locator(".loading-indicators");
    const loadError = loading.locator(".error");

    await expect(editor).toContainText("Basic point plot of sine values");
    await expect(canvas).toBeVisible();
    await expect(loading).toBeHidden();
    const spec = JSON.parse(await editor.innerText());

    // A JSON typo is flagged in the editor while the last valid preview stays visible.
    await editor.press("ControlOrMeta+End");
    await page.keyboard.insertText("]");
    await expect(diagnostic).toHaveText("]");
    await expect(canvas).toBeVisible();
    await expect(loadError).toBeHidden();

    spec.encoding.color = {
        field: "no_such_field",
        type: "quantitative",
        scale: { name: "point-color" },
    };
    const edit = () => editor.fill(JSON.stringify(spec, null, 2));
    await edit();
    await expect(loadError).toContainText('Invalid field "no_such_field"');
    await expect(diagnostic).toHaveText('"no_such_field"');

    spec.encoding.color.field = "x";
    await edit();
    // The resolved domain distinguishes a new preview from a stale canvas.
    await expect.poll(() => colorDomain(page)).toEqual([0, 2 * Math.PI]);
    await expect(diagnostic).toHaveCount(0);
    await expect(loading).toBeHidden();

    spec.data.url = "data/missing-sincos.csv";
    await edit();
    await expect(loadError).toHaveText(/missing-sincos\.csv.*404/);
    await expect(diagnostic).toHaveText('"data/missing-sincos.csv"');

    spec.data.url = "data/sincos.csv";
    spec.encoding.color.field = "cos";
    await edit();
    await expect.poll(() => colorDomain(page)).toEqual([-1, 1]);
    await expect(diagnostic).toHaveCount(0);
    await expect(loading).toBeHidden();
    await expect(canvas).toBeVisible();
    await expect(preview.getByRole("alert")).toBeHidden();
    expect(pageErrors).toEqual([]);
});

test("runs a worker transform and releases it when the preview changes", async ({
    page,
}) => {
    await page.goto("/?spec=/examples/core/first.json");
    await expect(page.locator("#genome-spy-container canvas")).toBeVisible();

    const editor = page.locator("code-editor .cm-content");
    const original = await editor.innerText();
    const spec = JSON.parse(original);
    spec.execution = "worker";
    spec.transform = [{ type: "formula", expr: "datum.cos * 2", as: "double" }];
    spec.encoding.color = {
        field: "double",
        type: "quantitative",
        scale: { name: "point-color" },
    };

    // The editor already has its own language service worker.
    const started = page.waitForEvent("worker");
    await editor.fill(JSON.stringify(spec, null, 2));
    const worker = await started;
    await expect.poll(() => colorDomain(page)).toEqual([-2, 2]);

    const closed = worker.waitForEvent("close");
    await editor.fill(original);
    await closed;
});
