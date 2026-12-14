import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL, URL } from "node:url";
import { saveRender, withPreview } from "../browser.mjs";

const resources = [
    "panels/manhattan.json",
    "panels/gwas/associations.json",
    "panels/reference.json",
    "data/associations.tsv",
    "data/reference-loci.tsv",
];
const chr1Size = 248_956_422;
const variants = [
    { id: "rsEval01", start: 32_000_000, score: 2 },
    { id: "rsEval02", start: 96_000_000, score: 8, label: "Peak A" },
    { id: "rsEval03", start: 156_000_000, score: 5 },
    { id: "rsEval04", start: chr1Size + 49_000_000, score: 3 },
    {
        id: "rsEval05",
        start: chr1Size + 146_000_000,
        score: 9,
        label: "Peak B",
    },
    { id: "rsEval06", start: chr1Size + 186_000_000, score: 6 },
];
const hits = variants.filter(({ label }) => label);

/** @param {string} project */
async function checkAlignment(project) {
    const require = createRequire(join(project, "package.json"));
    const { createHeadless } = await import(
        pathToFileURL(require.resolve("@genome-spy/core/headless")).href
    );
    const { createDatumSearch } = await import(
        pathToFileURL(require.resolve("@genome-spy/core/search")).href
    );

    const spec = JSON.parse(await readFile(join(project, "spec.json"), "utf8"));
    const baseUrl = "https://authoring-eval.invalid/";
    const files = new Map(
        await Promise.all(
            resources.map(async (path) => [
                new URL(path, baseUrl).href,
                await readFile(join(project, path), "utf8"),
            ])
        )
    );

    for (const path of ["data/associations.tsv", "data/reference-loci.tsv"]) {
        const supplied = await readFile(
            new URL("input/" + path, import.meta.url),
            "utf8"
        );
        assert.equal(
            files.get(new URL(path, baseUrl).href),
            supplied,
            "Keep the supplied data file " + path + "."
        );
    }

    // Resolve imports and data against the submitted project, as the preview does.
    const fetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
        const url = input instanceof globalThis.Request ? input.url : input;
        const resource = new URL(url, baseUrl).href;
        assert.ok(
            files.has(resource),
            "Unexpected project resource: " + resource
        );
        return new globalThis.Response(files.get(resource));
    };

    try {
        const plot = await createHeadless(spec, { baseUrl });
        try {
            await plot.whenPropagated();
            const search = createDatumSearch(plot.views);
            /** @type {import("@genome-spy/core/types/search.js").DatumSearchTarget["scale"] | undefined} */
            let sharedScale;
            for (const { id, start, score, label } of variants) {
                const { matches, truncated } = search.findDatums(id, {
                    limit: 5,
                });
                const views = label
                    ? [
                          "associations",
                          "hit-labels",
                          "hit-rings",
                          "locus-intervals",
                      ]
                    : ["associations"];
                assert.ok(!truncated, "Too many matches for " + id);
                assert.deepEqual(
                    matches.map(({ view }) => view.name).sort(),
                    views,
                    "Incorrect layers for " + id
                );
                for (const { view, datum, targets } of matches) {
                    const x = targets.find(
                        (target) =>
                            target.channel === "x" && target.kind === "locus"
                    );
                    const location = id + " in " + view.name;
                    assert.ok(x, "Missing genomic x target for " + location);
                    const end =
                        start +
                        (view.name === "locus-intervals" ? 3_500_000 : 1);
                    assert.deepEqual(
                        x.interval,
                        [start, end],
                        "Incorrect locus for " + location
                    );
                    sharedScale ??= x.scale;
                    assert.equal(
                        x.scale,
                        sharedScale,
                        "Expected a shared genomic x scale for " + location
                    );
                    if (view.name === "associations") {
                        assert.ok(
                            Math.abs(datum.score - score) < 1e-8,
                            "Incorrect -log10(p) for " + id
                        );
                    }
                }
            }
        } finally {
            plot.finalize();
        }
    } finally {
        globalThis.fetch = fetch;
    }
}

/** @param {string} project */
async function grade(project) {
    execFileSync(
        join(project, "node_modules", ".bin", "genomespy"),
        ["check", "spec.json"],
        {
            cwd: project,
            stdio: "inherit",
            timeout: 65_000,
        }
    );
    await checkAlignment(project);

    await withPreview(project, async (page, api, loaded) => {
        for (const path of ["spec.json", ...resources]) {
            assert.ok(loaded.has("/" + path), "Preview did not load " + path);
        }
        const { layers, hitLabels, locusLabels } = await api.evaluate(
            async (plot) => {
                const { layers } = await plot.imageExport.analyzeSvg();
                const { blob } = await plot.imageExport.svg();
                const svg = new globalThis.DOMParser().parseFromString(
                    await blob.text(),
                    "image/svg+xml"
                );
                /** @param {string} name */
                const labels = (name) =>
                    Array.from(
                        svg.querySelectorAll(
                            `[data-name="${name}"] [data-mark-type="text"] text`
                        ),
                        (mark) => mark.textContent
                    ).sort();

                return {
                    layers,
                    hitLabels: labels("hit-labels"),
                    locusLabels: labels("locus-labels"),
                };
            }
        );
        await saveRender(page, project);
        for (const [view, mark, count] of [
            ["threshold", "rule", 1],
            ["associations", "point", variants.length],
            ["hit-rings", "point", hits.length],
            ["hit-labels", "text", hits.length],
            ["locus-intervals", "rect", hits.length],
            ["locus-labels", "text", hits.length],
        ]) {
            const layer = layers.find(
                ({ viewName, markType }) =>
                    viewName === view && markType === mark
            );
            assert.equal(
                layer?.instanceCount,
                count,
                "Incorrect visible mark count for " + view
            );
        }
        assert.deepEqual(
            hitLabels,
            hits.map(({ id }) => id),
            "Incorrect significant-hit labels."
        );
        assert.deepEqual(
            locusLabels,
            hits.map(({ label }) => label),
            "Incorrect reference labels."
        );
    });
}

const [directory] = process.argv.slice(2);
if (!directory) {
    throw new Error("Usage: node grade.mjs <project-directory>");
}

try {
    await grade(resolve(directory));
    globalThis.console.log(
        "PASS: GWAS repair preserved the shared coordinates and rendered annotations. Review render.png."
    );
} catch (error) {
    globalThis.console.error("FAIL: " + error.message);
    process.exitCode = 1;
}
