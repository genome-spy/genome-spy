import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { extname } from "node:path";
import { pipeline } from "node:stream/promises";

const contentTypes = new Map([
    [".js", "text/javascript"],
    [".mjs", "text/javascript"],
    [".css", "text/css"],
    [".json", "application/json"],
    [".svg", "image/svg+xml"],
    [".wasm", "application/wasm"],
]);

/** @param {string} canonical */
async function openDevFile(canonical) {
    // Refuse a final-component symlink or a special file if the pathname
    // changed after the caller performed its scope and canonical checks.
    const flags =
        constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0);
    const handle = await open(canonical, flags);
    try {
        const info = await handle.stat();
        if (!info.isFile()) throw new Error("Expected a regular file.");
        return { handle, size: info.size };
    } catch (error) {
        await handle.close();
        throw error;
    }
}

/** @param {string} canonical */
export async function readDevFile(canonical) {
    const { handle } = await openDevFile(canonical);
    try {
        return await handle.readFile("utf8");
    } finally {
        await handle.close();
    }
}

/**
 * @param {import("node:http").IncomingMessage} request
 * @param {import("node:http").ServerResponse} response
 * @param {{ canonical: string, location: string }} file
 */
export async function serveDevFile(request, response, file) {
    const { handle, size } = await openDevFile(file.canonical);
    try {
        const range =
            request.method === "GET"
                ? byteRange(request.headers.range, size)
                : undefined;
        response.setHeader("Accept-Ranges", "bytes");
        if (range === null) {
            response
                .writeHead(416, { "Content-Range": "bytes */" + size })
                .end();
            return;
        }

        response.setHeader(
            "Content-Type",
            contentTypes.get(extname(file.location).toLowerCase()) ??
                "application/octet-stream"
        );
        if (range) {
            response.writeHead(206, {
                "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
                "Content-Length": range.end - range.start + 1,
            });
        } else {
            response.writeHead(200, { "Content-Length": size });
        }
        if (request.method === "HEAD" || !size) response.end();
        else await pipeline(handle.createReadStream(range), response);
    } finally {
        await handle.close();
    }
}

/**
 * Indexed readers request one contiguous byte range. Ignore other range
 * formats and return null for an unsatisfiable single range.
 * @param {string | undefined} value
 * @param {number} size
 * @returns {{ start: number, end: number } | null | undefined}
 */
function byteRange(value, size) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(value ?? "");
    if (!match || (!match[1] && !match[2])) return undefined;

    const start = match[1]
        ? Number(match[1])
        : Math.max(0, size - Number(match[2]));
    const end =
        match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    return start <= end ? { start, end } : null;
}
