import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { unwatchFile, watchFile } from "node:fs";
import { realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { basename, dirname } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { serveDevFile } from "./devFile.js";
import {
    hasPreviewGrant,
    loadPreviewProject,
    resolvePreviewFile,
    resolvePreviewGrants,
} from "./devProject.js";
import { resolveLocalFile } from "./localFiles.js";
import { CORE_PACKAGE, errorMessage } from "./report.js";

const usage = "Usage: genomespy dev <spec.json> [--port N] [--allow PATH]...";

/** @param {string[]} args */
export async function runDev(args) {
    try {
        const { positionals, values } = parseArgs({
            args,
            allowPositionals: true,
            options: {
                port: { type: "string" },
                allow: { type: "string", multiple: true },
                help: { type: "boolean", short: "h" },
            },
        });
        if (values.help) {
            process.stdout.write(usage + "\n");
            return 0;
        }
        if (positionals.length !== 1) {
            throw new Error(
                "Provide one path to a GenomeSpy Core JSON specification."
            );
        }
        const port = Number(values.port ?? "0");
        if (
            values.port !== undefined &&
            (!/^\d+$/.test(values.port) || port > 65535)
        ) {
            throw new Error("--port must be an integer from 0 to 65535.");
        }
        const root = await realpath(process.cwd());
        const entry = await resolvePreviewFile(root, positionals[0], {
            allowAbsoluteAlias: true,
        });
        const grants = await resolvePreviewGrants(root, values.allow ?? []);
        const bundle = await resolveBrowserBundle();
        const url = await startPreview(root, entry, bundle, port, grants);
        process.stdout.write("GenomeSpy preview: " + url + "\n");
        return 0;
    } catch (error) {
        process.stderr.write("dev: " + errorMessage(error) + "\n");
        return 2;
    }
}

async function resolveBrowserBundle() {
    try {
        const file = fileURLToPath(
            import.meta.resolve(CORE_PACKAGE + "/browser")
        );
        const root = await realpath(dirname(file));
        await resolveLocalFile(root, basename(file));
        return { root, name: basename(file) };
    } catch (error) {
        throw new Error(
            "Install a compatible @genome-spy/core with its browser bundle.",
            {
                cause: error,
            }
        );
    }
}

/**
 * @param {string} root
 * @param {Awaited<ReturnType<typeof resolvePreviewFile>>} entry
 * @param {{ root: string, name: string }} bundle
 * @param {number} port
 * @param {Awaited<ReturnType<typeof resolvePreviewGrants>>} grants
 */
async function startPreview(root, entry, bundle, port, grants) {
    const prefix = "/" + randomUUID() + "/";
    const projectPrefix = prefix + "project/";
    const runtimePrefix = prefix + "runtime/";
    /** @type {Set<string>} */
    const watched = new Set();
    /** @type {ReturnType<typeof loadPreviewProject> | undefined} */
    let project;
    /** @type {Set<import("node:http").ServerResponse>} */
    const clients = new Set();
    let revision = 0;

    const server = createServer((request, response) => {
        void serve(request, response).catch(() => {
            if (response.headersSent) response.destroy();
            else response.writeHead(404).end("Not found");
        });
    });
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    const address = /** @type {import("node:net").AddressInfo} */ (
        server.address()
    );
    const host = "127.0.0.1:" + address.port;
    const origin = "http://" + host;
    const projectUrl = new URL(projectPrefix, origin);

    watch(entry.canonical);
    server.once("close", () => {
        for (const file of watched) unwatchFile(file, reload);
    });
    return origin + prefix;

    /** @param {string} path */
    function watch(path) {
        if (watched.has(path)) return;
        watchFile(path, { interval: 250, persistent: false }, reload);
        watched.add(path);
    }

    async function currentProject() {
        while (true) {
            const pending = (project ??= loadPreviewProject(
                root,
                entry.location,
                projectUrl,
                watch
            ));
            const snapshot = await pending;
            if (project === pending) return snapshot;
        }
    }

    /** @param {import("node:fs").Stats} current @param {import("node:fs").Stats} previous */
    function reload(current, previous) {
        if (
            current.mtimeMs === previous.mtimeMs &&
            current.ctimeMs === previous.ctimeMs
        )
            return;
        project = undefined;
        revision++;
        for (const response of clients) response.write(`data: ${revision}\n\n`);
    }

    /**
     * @param {import("node:http").IncomingMessage} request
     * @param {import("node:http").ServerResponse} response
     */
    async function serve(request, response) {
        if (request.headers.host !== host) {
            response.writeHead(403).end("Use the printed loopback address");
            return;
        }
        if (request.method !== "GET" && request.method !== "HEAD") {
            response.writeHead(405, { Allow: "GET, HEAD" }).end();
            return;
        }

        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        response.setHeader("Referrer-Policy", "no-referrer");
        const path = request.url?.split("?")[0];
        if (path === prefix) {
            response
                .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
                .end(previewPage(bundle.name, revision));
        } else if (path === prefix + "changes" && request.method === "GET") {
            response.writeHead(200, { "Content-Type": "text/event-stream" });
            clients.add(response);
            response.once("close", () => clients.delete(response));
            response.write(`data: ${revision}\n\n`);
        } else if (path === prefix + "spec") {
            try {
                // A manual refresh can pick up a declared file created since
                // the last scan, including files that had no watcher yet.
                project = undefined;
                const { spec } = await currentProject();
                response
                    .writeHead(200, { "Content-Type": "application/json" })
                    .end(JSON.stringify(spec));
            } catch (error) {
                if (error instanceof Error && error.cause) {
                    process.stderr.write(errorMessage(error.cause) + "\n");
                }
                response
                    .writeHead(422, {
                        "Content-Type": "text/plain; charset=utf-8",
                    })
                    .end(
                        "Could not load preview specification: " +
                            errorMessage(error)
                    );
            }
        } else if (path?.startsWith(projectPrefix)) {
            const file = await resolvePreviewFile(
                root,
                decodeURIComponent(path.slice(projectPrefix.length))
            );
            if (
                !hasPreviewGrant(file, grants) &&
                (await currentProject()).files.get(file.location) !==
                    file.canonical
            ) {
                response.writeHead(404).end("Not found");
                return;
            }
            watch(file.canonical);
            await serveDevFile(request, response, file);
        } else if (path?.startsWith(runtimePrefix)) {
            const file = await resolveLocalFile(
                bundle.root,
                decodeURIComponent(path.slice(runtimePrefix.length))
            );
            await serveDevFile(request, response, file);
        } else {
            response.writeHead(404).end("Not found");
        }
    }
}

/** @param {string} bundle @param {number} revision */
function previewPage(bundle, revision) {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GenomeSpy Preview</title>
<style>
    body { margin: 0; font-family: system-ui, sans-serif; }
    #plot { min-height: 100vh; }
    #error { margin: 1rem; white-space: pre-wrap; }
    #error:empty { display: none; }
</style>
</head>
<body>
<p id="error" role="alert"></p>
<main id="plot"></main>
<script type="module">
    const changes = new EventSource("./changes");
    changes.onmessage = ({ data }) => {
        if (data !== "${revision}") location.reload();
    };

    try {
        const { embed } = await import("./runtime/${encodeURIComponent(bundle)}");
        const response = await fetch("./spec");
        if (!response.ok) throw new Error(await response.text());
        const spec = await response.json();
        // Core displays its own diagnostic before rejecting the embed.
        await embed("#plot", spec).catch(() => undefined);
    } catch (error) {
        document.querySelector("#error").textContent = error.message;
    }
</script>
</body>
</html>`;
}
