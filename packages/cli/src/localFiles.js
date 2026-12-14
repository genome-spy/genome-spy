import { randomUUID } from "node:crypto";
import { open, realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { once } from "node:events";

/**
 * @param {string} root
 * @param {string} filename
 * @param {{ allowAbsoluteAlias?: boolean }} [options]
 */
export async function resolveLocalFile(root, filename, options) {
    const file = await resolveLocalPath(root, filename, options);
    if (!(await stat(file.canonical)).isFile()) {
        throw new Error("Expected a regular file: " + filename);
    }
    return file;
}

/**
 * @param {string} root
 * @param {string} filename
 * @param {{ allowAbsoluteAlias?: boolean }} [options]
 */
export async function resolveLocalPath(
    root,
    filename,
    { allowAbsoluteAlias = false } = {}
) {
    const absolute = resolve(root, filename);
    const aliased =
        allowAbsoluteAlias &&
        isAbsolute(filename) &&
        !isWithinRoot(root, absolute);
    if (!aliased) checkWithinRoot(root, absolute);
    const canonical = await realpath(absolute);
    checkWithinRoot(root, canonical);
    // Keep an in-project spec's authored location for relative URLs. An
    // absolute path via a directory alias needs an in-project spelling.
    return { canonical, location: aliased ? canonical : absolute };
}

/** @param {string} root @param {string} file */
export function isWithinRoot(root, file) {
    const fromRoot = relative(root, file);
    return (
        fromRoot !== ".." &&
        !fromRoot.startsWith(".." + sep) &&
        !isAbsolute(fromRoot)
    );
}

/** @param {string} root @param {string} file */
function checkWithinRoot(root, file) {
    if (!isWithinRoot(root, file)) {
        throw new Error("Path is outside the working directory: " + file);
    }
}

const localOrigin = "http://genomespy-local.invalid";

/**
 * Install routing in the dedicated checker worker before loading Core. A
 * virtual origin retains Core's URL resolution and starts loopback HTTP
 * only when a request for a project file actually reaches fetch.
 * @param {string} root
 * @param {string} entry
 * @param {string | undefined} authoredBaseUrl
 */
export function prepareLocalFiles(root, entry, authoredBaseUrl) {
    const prefix = "/" + randomUUID() + "/";
    const rootUrl = localOrigin + prefix;
    const entryUrl = new URL(
        encodeRelativePath(root, resolve(root, entry)),
        rootUrl
    );
    const baseUrl = baseDirectoryUrl(entryUrl, authoredBaseUrl);
    const originalFetch = globalThis.fetch;
    /** @type {ReturnType<typeof serveLocalFiles> | undefined} */
    let listening;
    if (new URL(baseUrl).origin === localOrigin) {
        globalThis.fetch = async (input, init) => {
            const url = new URL(input instanceof Request ? input.url : input);
            if (url.origin !== localOrigin) return originalFetch(input, init);

            // A relative URL that goes above the project loses the prefix
            // during URL normalization. Skip the listener for that request.
            if (!url.pathname.startsWith(prefix)) {
                return new Response(null, {
                    status: 404,
                    statusText: "Not Found",
                });
            }
            const { origin } = await (listening ??= serveLocalFiles(
                root,
                prefix
            ));
            const target = new URL(origin + url.pathname + url.search);
            const request =
                input instanceof Request ? new Request(target, input) : target;
            return originalFetch(request, init);
        };
    }

    return {
        baseUrl,
        rootUrl,
        async close() {
            globalThis.fetch = originalFetch;
            // A bind refusal is already surfaced by the failed fetch.
            const server = await listening?.catch(
                /** @returns {undefined} */ () => undefined
            );
            server?.close();
        },
    };
}

/** @param {string} root @param {string} prefix */
async function serveLocalFiles(root, prefix) {
    const server = createServer((request, response) => {
        void serve(request, response).catch(() => {
            if (response.headersSent) response.destroy();
            else response.writeHead(404).end("Local file not found");
        });
    });

    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = /** @type {import("node:net").AddressInfo} */ (
        server.address()
    );
    return {
        origin: "http://127.0.0.1:" + address.port,
        close() {
            server.close();
            server.closeAllConnections();
        },
    };

    /**
     * @param {import("node:http").IncomingMessage} request
     * @param {import("node:http").ServerResponse} response
     */
    async function serve(request, response) {
        const path = request.url?.split("?")[0];
        if (request.method !== "GET" || !path?.startsWith(prefix)) {
            response.writeHead(404).end("Local file not found");
            return;
        }

        const { canonical } = await resolveLocalFile(
            root,
            decodeURIComponent(path.slice(prefix.length))
        );
        const handle = await open(canonical, "r");
        try {
            response.setHeader("Content-Length", (await handle.stat()).size);
            await pipeline(handle.createReadStream(), response);
        } finally {
            await handle.close();
        }
    }
}

/** @param {string} root @param {string} file */
export function encodeRelativePath(root, file) {
    return relative(root, file).split(sep).map(encodeURIComponent).join("/");
}

/** @param {URL} entry @param {string | undefined} authored */
export function baseDirectoryUrl(entry, authored) {
    const base = new URL(authored || ".", entry);
    if (
        !["http:", "https:"].includes(base.protocol) ||
        base.search ||
        base.hash
    ) {
        throw new Error(
            "baseUrl must be an HTTP(S) directory or a relative directory."
        );
    }
    if (!base.pathname.endsWith("/")) base.pathname += "/";
    return base.href;
}
