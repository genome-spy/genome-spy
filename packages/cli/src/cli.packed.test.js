import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import {
    copyFile,
    mkdir,
    mkdtemp,
    readFile,
    realpath,
    rename,
    rm,
    symlink,
    writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, expect, test } from "vitest";

const exec = promisify(execFile);
const repo = fileURLToPath(new URL("../../../", import.meta.url));

/** @type {string} */
let temporary;
/** @type {string} */
let project;
/** @type {string} */
let bin;
/** @type {string} */
let coreVersion;
/** @type {{ filename: string, version: string }} */
let appArchive;

beforeAll(async () => {
    temporary = await mkdtemp(join(tmpdir(), "genomespy packed "));
    project = join(temporary, "project");
    await mkdir(project);
    await write("package.json", { name: "cli-consumer", private: true });

    const { stdout } = await exec(
        "npm",
        [
            "pack",
            "-w",
            "@genome-spy/core",
            "-w",
            "@genome-spy/app",
            "-w",
            "@genome-spy/cli",
            "--pack-destination",
            temporary,
            "--json",
        ],
        { cwd: repo, timeout: 60_000 }
    );
    const archives =
        /** @type {{name: string, version: string, filename: string}[]} */ (
            JSON.parse(stdout)
        );
    coreVersion = archives.find(
        (archive) => archive.name === "@genome-spy/core"
    ).version;
    appArchive = archives.find((archive) => archive.name === "@genome-spy/app");
    await exec(
        "npm",
        [
            "install",
            "--ignore-scripts",
            "--no-audit",
            "--no-fund",
            "--prefer-offline",
            ...archives
                .filter((archive) => archive !== appArchive)
                .map(({ filename }) => join(temporary, filename)),
        ],
        { cwd: project, timeout: 60_000 }
    );
    bin = join(project, "node_modules", ".bin", "genomespy");
});

test("packed Core supports strict TypeScript consumers", async () => {
    await write(
        "index.mts",
        'import { embed } from "@genome-spy/core"; void embed'
    );
    await exec(
        "tsc",
        [
            "--strict",
            "--noEmit",
            "--module",
            "nodenext",
            "--target",
            "esnext",
            "--skipLibCheck",
            "false",
            "index.mts",
        ],
        { cwd: project }
    );
});

afterAll(async () => {
    if (temporary) await rm(temporary, { recursive: true, force: true });
});

/** @param {string} path @param {unknown} content */
async function write(path, content) {
    const destination = join(project, path);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(
        destination,
        typeof content === "string" ? content : JSON.stringify(content)
    );
}

/**
 * @param {string[]} args
 * @returns {Promise<{status: number, report: import("./report.js").Report, stdout: string, stderr: string}>}
 */
async function check(...args) {
    try {
        const { stdout, stderr } = await exec(
            bin,
            ["check", ...args, "--json"],
            { cwd: project, timeout: 15_000 }
        );
        return { status: 0, report: JSON.parse(stdout), stdout, stderr };
    } catch (error) {
        if (typeof error.code !== "number") throw error;
        return {
            status: error.code,
            report: JSON.parse(error.stdout),
            stdout: error.stdout,
            stderr: error.stderr,
        };
    }
}

test("runs a composed spec with a relative base and an imported view's sibling data", async () => {
    await write("specs/panel.json", {
        baseUrl: "../assets",
        vconcat: [{ import: { url: "tracks/hits.json" } }],
    });
    await write("assets/tracks/hits.json", {
        name: "hits",
        mark: "point",
        data: { url: "../local data/hits.tsv" },
        encoding: { x: { field: "pos", type: "quantitative" } },
    });
    await write("assets/local data/hits.tsv", "pos\n12\n");
    const result = await check("specs/panel.json", "--view", "hits");
    expect(result.status).toBe(0);
    expect(result.report).toMatchObject({
        target: "core",
        schemaScope: "entry-document",
        package: { name: "@genome-spy/core", version: coreVersion },
        checks: {
            parse: "passed",
            schema: "passed",
            runtime: "passed",
            data: "passed",
            view: "passed",
        },
        diagnostics: [],
        sample: { view: "hits", rows: [{ pos: 12 }], truncated: false },
    });
});

test("accepts absolute project aliases and rejects spec paths outside the project", async () => {
    const alias = join(temporary, "project alias");
    await symlink(project, alias, "dir");
    const spec = {
        name: "hits",
        mark: "point",
        data: { url: "hits.tsv" },
        encoding: { x: { field: "pos", type: "quantitative" } },
    };
    await write("aliased/hits.tsv", "pos\n12\n");
    await write("aliased/spec.json", spec);

    const result = await check(
        join(alias, "aliased", "spec.json"),
        "--view",
        "hits"
    );
    expect(result.status).toBe(0);
    expect(result.report.sample).toMatchObject({ rows: [{ pos: 12 }] });

    const outside = join(temporary, "outside-spec.json");
    await writeFile(outside, JSON.stringify(spec));
    const rejected = await check(outside);
    expect(rejected.status).toBe(1);
    expect(rejected.report.diagnostics).toEqual([
        expect.objectContaining({
            stage: "parse",
            message: expect.stringContaining("outside the working directory"),
        }),
    ]);
});

test("identifies a parse failure and a separate schema pointer before attempting runtime", async () => {
    await write("syntax.json", "{");
    const syntax = await check("syntax.json");
    expect(syntax.status).toBe(1);
    expect(syntax.report.diagnostics[0]).toMatchObject({
        stage: "parse",
        file: "syntax.json",
    });

    await write("shape.json", {
        mark: "point",
        encoding: { x: { field: "value", type: "quantitive" } },
    });
    const shape = await check("shape.json");
    expect(shape.status).toBe(1);
    expect(shape.report.checks).toMatchObject({
        schema: "failed",
        runtime: "skipped",
    });
    expect(shape.report.diagnostics).toContainEqual(
        expect.objectContaining({
            stage: "schema",
            file: "shape.json",
            pointer: "/encoding/x/type",
        })
    );
});

test("reports the declared transform's schema errors before unrelated variants", async () => {
    await write("formula.json", {
        mark: "point",
        transform: [{ type: "formula", expre: "datum.value", as: "score" }],
    });
    const result = await check("formula.json");
    expect(result.status).toBe(1);
    expect(result.report.diagnostics.map(({ pointer }) => pointer)).toEqual([
        "/transform/0/expr",
        "/transform/0/expre",
    ]);
});

test("reports the declared lazy source's schema errors", async () => {
    await write("lazy.json", {
        mark: "rect",
        data: { lazy: { type: "bam", urll: "reads.bam" } },
    });
    const result = await check("lazy.json");
    expect(result.status).toBe(1);
    expect(result.report.diagnostics.map(({ pointer }) => pointer)).toEqual([
        "/data/lazy/url",
        "/data/lazy/urll",
    ]);
});

test("reports an unknown tag and an independent error inside a nested mark union", async () => {
    await write("tags.json", {
        mark: { type: "rect", cornerRadiuss: 2 },
        data: { lazy: { type: "bamm", url: "reads.bam" } },
    });
    const result = await check("tags.json");
    expect(result.status).toBe(1);
    expect(result.report.diagnostics.map(({ pointer }) => pointer)).toEqual([
        "/data/lazy/type",
        "/mark/cornerRadiuss",
    ]);
    expect(result.report.diagnostics[0].message).toContain('"bam"');
});

test("selects the authored filter shape when transform variants share a type", async () => {
    await write("filter.json", {
        mark: "point",
        transform: [{ type: "filter", param: 17 }],
    });
    const result = await check("filter.json");
    expect(result.status).toBe(1);
    expect(result.report.diagnostics).toEqual([
        expect.objectContaining({
            pointer: "/transform/0/param",
            message: "must be string",
        }),
    ]);
});

test("reports an invalid imported file as a runtime failure", async () => {
    await write("with-import.json", {
        vconcat: [{ import: { url: "broken-view.json" } }],
    });
    await write("broken-view.json", "{");
    const result = await check("with-import.json");
    expect(result.status).toBe(1);
    expect(result.report).toMatchObject({
        schemaScope: "entry-document",
        checks: { schema: "passed", runtime: "failed" },
    });
    expect(result.report.diagnostics[0]).toMatchObject({
        stage: "runtime",
        message: expect.stringContaining("broken-view.json"),
    });
});

test("locates a field typo in valid JSON, then returns transformed rows after repair", async () => {
    const spec = {
        name: "observations",
        data: { url: "measures.tsv" },
        transform: [{ type: "formula", expr: "datum.value * 2", as: "scaled" }],
        mark: "point",
        encoding: { x: { field: "scaldd", type: "quantitative" } },
    };
    await write("measures.tsv", "value\n21\n");
    await write("observations.json", spec);
    const schemaOnly = await check("observations.json", "--schema-only");
    expect(schemaOnly.status).toBe(0);
    expect(schemaOnly.report.checks.runtime).toBe("skipped");

    const broken = await check("observations.json");
    expect(broken.status).toBe(1);
    expect(broken.report.checks.schema).toBe("passed");
    expect(broken.report.diagnostics).toContainEqual(
        expect.objectContaining({
            file: "observations.json",
            pointer: "/encoding/x/field",
            message: expect.stringMatching(/scaldd.*scaled/),
        })
    );

    spec.encoding.x.field = "scaled";
    await write("observations.json", spec);
    const corrected = await check(
        "observations.json",
        "--view",
        "observations"
    );
    expect(corrected.status).toBe(0);
    expect(corrected.report.sample).toMatchObject({
        rows: [{ value: 21, scaled: 42 }],
    });
});

test("reports missing data and contains file requests within the working directory", async () => {
    const outside = join(temporary, "outside.tsv");
    await writeFile(outside, "value\n3\n");
    await symlink(outside, join(project, "disallowed.tsv"));
    for (const url of ["missing.tsv", "../outside.tsv", "disallowed.tsv"]) {
        await write("loading.json", { mark: "point", data: { url } });
        const result = await check("loading.json");
        expect(result.status).toBe(1);
        expect(result.report.checks).toMatchObject({
            runtime: "passed",
            data: "failed",
        });
        expect(result.report.diagnostics[0]).toMatchObject({
            stage: "data",
            file: "loading.json",
            pointer: "/data",
            message: expect.stringContaining(url.split("/").at(-1)),
        });
    }
});

test("ends a stalled HTTP load within the requested check deadline", async () => {
    let requests = 0;
    const server = createServer(() => {
        requests++;
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = /** @type {import("node:net").AddressInfo} */ (
        server.address()
    );
    try {
        await write("stalled.json", {
            mark: "point",
            data: { url: "http://127.0.0.1:" + port + "/hang.tsv" },
        });
        const result = await check("stalled.json", "--timeout-ms", "3000");
        expect(requests).toBe(1);
        expect(result.status).toBe(1);
        expect(result.report.diagnostics[0].message).toContain("timed out");
        expect(result.report.checks.schema).toBe("passed");
    } finally {
        server.close();
        server.closeAllConnections();
    }
});

test("samples a real inline Core example when listening on a socket is disallowed", async () => {
    await copyFile(
        join(
            repo,
            "examples/docs/grammar/transform/dendrogram/clustered-heatmap-band.json"
        ),
        join(project, "heatmap.json")
    );
    // A preload is inherited by the worker, just like a socket restriction.
    const preload = "no-listen.mjs";
    await write(
        preload,
        [
            'import { Server } from "node:net";',
            'Server.prototype.listen = () => { throw new Error("Listening is disabled"); };',
        ].join("\n")
    );
    const { stdout } = await exec(
        process.execPath,
        [
            "--import",
            join(project, preload),
            bin,
            "check",
            "heatmap.json",
            "--view",
            "matrix",
            "--json",
        ],
        { cwd: project, timeout: 15_000 }
    );
    const report = JSON.parse(stdout);
    expect(report.sample.rows).toHaveLength(5);
    expect(report.sample.truncated).toBe(true);
});

test("bounds the output for wide rows", async () => {
    await write("wide.json", {
        name: "wide",
        mark: "point",
        data: {
            values: Array.from({ length: 5 }, (_, i) => ({
                value: i,
                text: "x".repeat(30000),
            })),
        },
    });
    const wide = await check("wide.json", "--view", "wide");
    expect(wide.status).toBe(0);
    expect(wide.stdout.length).toBeLessThanOrEqual(64 * 1024);
    expect(wide.report.sample.rows.map(({ value }) => value)).toEqual([0, 1]);
    expect(wide.report.sample.truncated).toBe(true);
});

test("reports usage and missing or incompatible Core in JSON mode", async () => {
    const usage = await check("--view", "observations");
    expect(usage.status).toBe(2);

    await write("setup.json", { mark: "point" });
    const core = join(project, "node_modules", "@genome-spy", "core");
    const displaced = join(temporary, "core-backup");
    const manifest = join(core, "package.json");
    const original = await readFile(manifest, "utf8");
    await rename(core, displaced);
    try {
        const missing = await check("setup.json");
        expect(missing.status).toBe(2);
        expect(missing.report.diagnostics[0]).toMatchObject({
            stage: "setup",
            message: expect.stringContaining(
                "Install a compatible @genome-spy/core"
            ),
        });
    } finally {
        await rename(displaced, core);
    }

    const incompatible = JSON.parse(original);
    delete incompatible.exports["./headless"];
    await writeFile(manifest, JSON.stringify(incompatible));
    try {
        const older = await check("setup.json");
        expect(older.status).toBe(2);
        expect(older.report.diagnostics[0]).toMatchObject({
            stage: "setup",
            message: expect.stringContaining(
                "Install a compatible @genome-spy/core"
            ),
        });
    } finally {
        await writeFile(manifest, original);
    }
});

/** @param {string[]} args @param {(url: URL) => Promise<void>} verify */
async function withDev(args, verify) {
    const child = spawn(bin, ["dev", ...args], { cwd: project });
    const closed = once(child, "close");
    const lines = createInterface({ input: child.stdout });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
        stderr += chunk;
    });
    try {
        const [line] = await Promise.race([
            once(lines, "line", { signal: AbortSignal.timeout(10_000) }),
            closed.then(([code]) => {
                throw new Error(`Preview exited ${code}: ${stderr}`);
            }),
        ]);
        const url = new URL(line.replace(/^GenomeSpy preview: /, ""));
        await verify(url);
    } finally {
        lines.close();
        child.kill();
        await closed;
    }
}

test("scopes a packed preview to its sibling imports, data, and explicit grants", async () => {
    const entry = "foo/spec.json";
    const importPath = "includes/points.json";
    const view = {
        mark: "point",
        baseUrl: "../preview data",
        data: { url: "values.tsv" },
        transform: [
            { type: "lookup", from: { url: "lookup.tsv" }, key: "value" },
            { type: "lookup", from: { url: "pending.tsv" }, key: "value" },
        ],
        encoding: { x: { field: "value", type: "quantitative" } },
    };
    await write(entry, {
        data: { values: [{ url: "../unrelated.txt" }] },
        layer: [
            { import: { url: "../" + importPath } },
            {
                mark: "point",
                data: { lazy: { type: "bam", url: "../reads/sample.bam" } },
            },
        ],
    });
    await write(importPath, view);
    await write("preview data/values.tsv", "value\n21\n");
    await write("preview data/lookup.tsv", "value\n21\n");
    await write("reads/sample.bam.bai", "test index bytes");
    await write("unrelated.txt", "unreferenced data");
    await write("explicit.tsv", "value\n31\n");
    await write("tracks/dynamic.tsv", "value\n41\n");
    await write("tracks/.env", "harmless test marker");
    await symlink(
        join(project, "unrelated.txt"),
        join(project, "tracks", "unrelated.txt")
    );
    await symlink(
        join(project, "tracks", ".env"),
        join(project, "tracks", "alias.tsv")
    );
    const outside = join(temporary, "private-preview.tsv");
    await writeFile(outside, "value\n90\n");
    await symlink(outside, join(project, "tracks", "outside.tsv"));

    const args = [entry, "--allow", "tracks", "--allow", "explicit.tsv"];
    await withDev(args, async (url) => {
        expect(url.hostname).toBe("127.0.0.1");
        const page = await fetch(url);
        expect(await page.text()).toContain("./runtime/index.es.js");
        expect(page.headers.get("cross-origin-resource-policy")).toBe(
            "same-origin"
        );
        expect(page.headers.get("referrer-policy")).toBe("no-referrer");
        const module = await fetch(new URL("runtime/index.es.js", url));
        expect(module.status).toBe(200);
        expect(module.headers.get("content-type")).toContain("text/javascript");
        await module.body.cancel();

        const payload = await fetch(new URL("spec", url));
        expect(payload.status).toBe(200);
        const spec = await payload.json();
        expect(spec.baseUrl).toBe(new URL("project/foo/", url).href);
        const imported = await fetch(
            new URL(spec.layer[0].import.url, spec.baseUrl)
        );
        expect(await imported.json()).toEqual(view);

        const importedBase = new URL(view.baseUrl + "/", imported.url);
        const data = new URL(view.data.url, importedBase);
        expect(
            await (await fetch(new URL("lookup.tsv", importedBase))).text()
        ).toBe("value\n21\n");
        for (const [range, contentRange, expected] of [
            ["bytes=6-7", "bytes 6-7/9", "21"],
            ["bytes=6-", "bytes 6-8/9", "21\n"],
            ["bytes=-2", "bytes 7-8/9", "1\n"],
        ]) {
            const response = await fetch(data, {
                headers: { Range: range },
            });
            expect(response.status).toBe(206);
            expect(response.headers.get("content-range")).toBe(contentRange);
            expect(await response.text()).toBe(expected);
        }
        const pending = new URL("pending.tsv", importedBase);
        expect((await fetch(pending)).status).toBe(404);
        await write("preview data/pending.tsv", "value\n25\n");
        expect((await fetch(new URL("spec", url))).status).toBe(200);
        expect(await (await fetch(pending)).text()).toBe("value\n25\n");

        const index = await fetch(
            new URL("project/reads/sample.bam.bai", url),
            {
                headers: { Range: "bytes=0-3" },
            }
        );
        expect(index.status).toBe(206);
        expect(await index.text()).toBe("test");

        const unsatisfiable = await fetch(data, {
            headers: { Range: "bytes=9-" },
        });
        expect(unsatisfiable.status).toBe(416);
        expect(unsatisfiable.headers.get("content-range")).toBe("bytes */9");
        for (const path of [
            "unrelated.txt",
            "tracks/unrelated.txt",
            "tracks/outside.tsv",
            "tracks/.env",
            "tracks/alias.tsv",
        ]) {
            expect((await fetch(new URL("project/" + path, url))).status).toBe(
                404
            );
        }
        expect(
            await (
                await fetch(new URL("project/tracks/dynamic.tsv", url))
            ).text()
        ).toBe("value\n41\n");
        expect(
            await (await fetch(new URL("project/explicit.tsv", url))).text()
        ).toBe("value\n31\n");

        const events = await fetch(new URL("changes", url), {
            signal: AbortSignal.timeout(8_000),
        });
        const reader = events.body
            .pipeThrough(new TextDecoderStream())
            .getReader();
        let unread = "";
        async function nextEvent() {
            let delimiter = unread.indexOf("\n\n");
            while (delimiter === -1) {
                const { done, value } = await reader.read();
                if (done) throw new Error("Preview closed the change stream.");
                unread += value;
                delimiter = unread.indexOf("\n\n");
            }
            const event = unread.slice(0, delimiter);
            unread = unread.slice(delimiter + 2);
            return event;
        }
        try {
            expect(await nextEvent()).toBe("data: 0");
            await write("preview data/values.tsv", "value\n22\n");
            expect(await nextEvent()).toBe("data: 1");
            expect(await (await fetch(data)).text()).toBe("value\n22\n");

            await write(importPath, { mark: "point" });
            expect(await nextEvent()).toBe("data: 2");
            expect((await fetch(data)).status).toBe(404);

            const saved = join(project, "foo", "saved.json");
            await rename(join(project, entry), saved);
            expect(await nextEvent()).toBe("data: 3");
            const missing = await fetch(new URL("spec", url));
            expect(missing.status).toBe(422);
            const diagnostic = await missing.text();
            expect(diagnostic).toContain(
                "Could not read " + join("foo", "spec.json")
            );
            expect(diagnostic).not.toContain(await realpath(project));

            await rename(saved, join(project, entry));
            expect(await nextEvent()).toBe("data: 4");
            expect((await fetch(new URL("spec", url))).status).toBe(200);
        } finally {
            await reader.cancel();
        }
    });
});

test("uses the optional App package for its schema and browser preview", async () => {
    const fixture = join(repo, "scripts", "authoring-evals", "app");
    const spec = JSON.parse(
        await readFile(join(fixture, "reference.json"), "utf8")
    );
    spec.samples = { identity: { data: { url: "identity.tsv" } } };
    spec.bookmarks = { remote: { url: "bookmarks.json" } };
    await write("app.json", spec);
    const missing = await check("app.json", "--target", "app");
    expect(missing.status).toBe(2);
    expect(missing.report).toMatchObject({
        target: "app",
        package: { name: "@genome-spy/app" },
        checks: { setup: "failed" },
    });

    await exec(
        "npm",
        [
            "install",
            "--ignore-scripts",
            "--no-audit",
            "--no-fund",
            "--prefer-offline",
            join(temporary, appArchive.filename),
        ],
        { cwd: project, timeout: 60_000 }
    );
    const shape = await check("app.json", "--target", "app");
    expect(shape.status).toBe(0);
    expect(shape.report).toMatchObject({
        target: "app",
        schemaScope: "entry-document",
        package: { name: "@genome-spy/app", version: appArchive.version },
        checks: { schema: "passed", runtime: "skipped", data: "skipped" },
    });
    await write("invalid-app.json", { ...spec, samples: { identity: 42 } });
    const invalid = await check("invalid-app.json", "--target", "app");
    expect(invalid.status).toBe(1);
    expect(invalid.report.diagnostics).toContainEqual(
        expect.objectContaining({
            stage: "schema",
            pointer: "/samples/identity",
        })
    );

    for (const file of ["segments.tsv", "samples.tsv"]) {
        await copyFile(join(fixture, "input", file), join(project, file));
    }
    await write("identity.tsv", "sample\nS1\nS2\nS3\nS4\n");
    await write("bookmarks.json", []);
    await withDev(["app.json", "--target", "app"], async (url) => {
        const page = await fetch(url);
        expect(await page.text()).toContain("./runtime/style.css");
        const stylesheet = await fetch(new URL("runtime/style.css", url));
        expect(stylesheet.status).toBe(200);
        expect(stylesheet.headers.get("content-type")).toContain("text/css");
        await stylesheet.body.cancel();
        for (const file of [
            "segments.tsv",
            "samples.tsv",
            "identity.tsv",
            "bookmarks.json",
        ]) {
            const response = await fetch(new URL("project/" + file, url));
            expect(response.status).toBe(200);
            await response.body.cancel();
        }
    });
});
