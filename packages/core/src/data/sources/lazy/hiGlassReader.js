import { decodeTile } from "./hiGlassTiles.js";
import { createWindowReader } from "./windowReader.js";

/** @typedef {import("./hiGlassTiles.js").HiGlassMetadata} Metadata */
/** @typedef {{ids:string[],bins:number}} Request */

/**
 * @param {AbortSignal} [lifetime]
 * @returns {import("./windowReader.js").WindowReader<{metadata:Metadata},Request,{tiles:Map<string,Float32Array>}>}
 */
export function createHiGlassReader(lifetime) {
    return createWindowReader("higlass", {
        async open(descriptor) {
            const { url, tileset } =
                /** @type {{url:string,tileset:string}} */ (descriptor);
            const response = await fetchTiles(
                url,
                "tileset_info/",
                [tileset],
                lifetime
            );
            return { file: url, header: { metadata: response[tileset] } };
        },
        async read([url], { ids, bins }, { signal }) {
            const response = await fetchTiles(url, "tiles/", ids, signal);
            signal.throwIfAborted();
            const tiles = new Map();
            for (const id of ids) {
                if (id in response)
                    tiles.set(id, decodeTile(response[id], bins));
            }
            return { tiles };
        },
    });
}

/** @param {string} baseUrl @param {string} path @param {Iterable<string>} ids @param {AbortSignal} signal */
async function fetchTiles(baseUrl, path, ids, signal) {
    const url = new URL(path, baseUrl);
    for (const id of ids) url.searchParams.append("d", id);
    const response = await fetch(url, {
        signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(20000)])
            : AbortSignal.timeout(20000),
    });
    if (!response.ok)
        throw new Error(`HiGlass returned HTTP ${response.status} for ${url}.`);
    return response.json();
}
