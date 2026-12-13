import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL, URL } from "node:url";
import { saveRender, visiblePointCounts, withPreview } from "../browser.mjs";

const chr1Size = 248_956_422;
const variants = [
    { id: "rsEval1", start: 32_000_000, score: 2 },
    { id: "rsEval2", start: 156_000_000, score: 6 },
    { id: "rsEval3", start: chr1Size + 49_000_000, score: 4 },
    { id: "rsEval4", start: chr1Size + 186_000_000, score: 9 },
];

/** @param {string} project */
async function grade(project) {
    const spec = JSON.parse(await readFile(join(project, "spec.json"), "utf8"));
    execFileSync(
        join(project, "node_modules", ".bin", "genomespy"),
        ["check", "spec.json"],
        {
            cwd: project,
            stdio: "inherit",
            timeout: 65_000,
        }
    );

    assert.equal(
        typeof spec.mark === "string" ? spec.mark : spec.mark?.type,
        "point",
        "Use a point mark."
    );
    const y = spec.encoding?.y;
    assert.ok(
        y?.type === "quantitative" && typeof y.field === "string",
        "Encode a quantitative score on y."
    );

    const require = createRequire(join(project, "package.json"));
    const { createHeadless } = await import(
        pathToFileURL(require.resolve("@genome-spy/core/headless")).href
    );
    const { createDatumSearch } = await import(
        pathToFileURL(require.resolve("@genome-spy/core/search")).href
    );

    // The CLI has already loaded the submitted project. Replay with a fixed
    // data response so the score always uses the original fixture.
    const baseUrl = "https://authoring-eval.invalid/";
    const dataUrl = new URL("gwas.tsv", baseUrl).href;
    const fixture = await readFile(
        new URL("input/gwas.tsv", import.meta.url),
        "utf8"
    );
    const fetch = globalThis.fetch;
    let loadedFixture = false;
    globalThis.fetch = async (input) => {
        assert.equal(String(input), dataUrl, "Read the supplied gwas.tsv.");
        loadedFixture = true;
        return new globalThis.Response(fixture);
    };

    try {
        const plot = await createHeadless(spec, { baseUrl });
        try {
            await plot.whenPropagated();
            assert.ok(loadedFixture, "Read the supplied gwas.tsv.");
            const search = createDatumSearch(plot.views);
            for (const { id, start, score } of variants) {
                const { matches } = search.findDatums(id, { limit: 2 });
                assert.equal(
                    matches.length,
                    1,
                    "Expected one searchable point for " + id
                );
                const [match] = matches;
                const target = match.targets.find(
                    (target) =>
                        target.channel === "x" && target.kind === "locus"
                );
                assert.deepEqual(
                    target?.interval,
                    [start, start + 1],
                    "Incorrect locus for " + id
                );
                assert.ok(
                    Math.abs(match.datum[y.field] - score) < 1e-8,
                    "Incorrect -log10(p) for " + id
                );
            }
            const [{ view }] = search.findDatums(variants[0].id, {
                limit: 1,
            }).matches;
            const { rows, truncated } = view.data.read({
                scope: "all",
                limit: variants.length,
            });
            assert.ok(
                !truncated && rows.length === variants.length,
                "Expected one point per input row."
            );
        } finally {
            plot.finalize();
        }
    } finally {
        globalThis.fetch = fetch;
    }
}

const [directory] = process.argv.slice(2);
if (!directory) {
    throw new Error("Usage: node grade.mjs <project-directory>");
}

try {
    const project = resolve(directory);
    await grade(project);
    await withPreview(project, async (page, api, loaded) => {
        assert.ok(
            loaded.has("/spec.json") && loaded.has("/gwas.tsv"),
            "The browser must load spec.json and gwas.tsv."
        );
        await saveRender(page, project);
        assert.deepEqual(
            await visiblePointCounts(api),
            [variants.length],
            "Expected one visible point layer with all variants in the browser."
        );
    });
    globalThis.console.log(
        "PASS: GWAS spec and browser render passed. Review render.png."
    );
} catch (error) {
    globalThis.console.error("FAIL: " + error.message);
    process.exitCode = 1;
}
