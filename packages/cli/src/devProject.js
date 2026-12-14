import { stat } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { readDevFile } from "./devFile.js";
import {
    baseDirectoryUrl,
    encodeRelativePath,
    isWithinRoot,
    resolveLocalFile,
    resolveLocalPath,
} from "./localFiles.js";

/** @typedef {{ location: string, canonical: string }} LocalPath */
/** @typedef {LocalPath & { directory: boolean }} Grant */
/** @typedef {Record<string, unknown>} JsonObject */

const defaultIndexes = new Map([
    ["indexedFasta", ".fai"],
    ["bam", ".bai"],
    ["tabix", ".tbi"],
]);

/** @param {string} root @param {string} filename @param {{allowAbsoluteAlias?: boolean}} [options] */
export async function resolvePreviewFile(root, filename, options) {
    const file = await resolveLocalFile(root, filename, options);
    checkPublicPath(root, file);
    return file;
}

/** @param {string} root @param {string[]} paths @returns {Promise<Grant[]>} */
export async function resolvePreviewGrants(root, paths) {
    return Promise.all(
        paths.map(async (path) => {
            const file = await resolveLocalPath(root, path, {
                allowAbsoluteAlias: true,
            });
            checkPublicPath(root, file);
            const info = await stat(file.canonical);
            if (!info.isFile() && !info.isDirectory()) {
                throw new Error("Expected a file or directory for --allow.");
            }
            return { ...file, directory: info.isDirectory() };
        })
    );
}

/** @param {LocalPath} file @param {Grant[]} grants */
export function hasPreviewGrant(file, grants) {
    return grants.some((grant) =>
        grant.directory
            ? isWithinRoot(grant.location, file.location) &&
              isWithinRoot(grant.canonical, file.canonical)
            : grant.location === file.location &&
              grant.canonical === file.canonical
    );
}

/**
 * Build a fresh implicit grant set from authored references. Project requests
 * can consume these grants, but only spec declarations can add to this set.
 * @param {string} root
 * @param {string} entry
 * @param {URL} projectUrl
 * @param {(path: string) => void} watch
 */
export async function loadPreviewProject(root, entry, projectUrl, watch) {
    /** @type {Map<string, string>} */
    const files = new Map();
    const imports = new Set([entry]);
    /** @type {LocalPath} */
    let entryFile;
    /** @type {string} */
    let source;
    try {
        entryFile = await resolvePreviewFile(root, entry);
        watch(entryFile.canonical);
        source = await readDevFile(entryFile.canonical);
    } catch (error) {
        throw new Error("Could not read " + relative(root, entry), {
            cause: error,
        });
    }

    const spec = parseSpec(source);
    const entryUrl = new URL(encodeRelativePath(root, entry), projectUrl);
    const entryBase = viewBase(spec, entryUrl);
    files.set(entryFile.location, entryFile.canonical);

    // Assemblies can read a chromosome sizes file independently of view data.
    for (const genome of [
        spec.genome,
        ...Object.values(record(spec.genomes)),
    ]) {
        await grant(entryBase, record(genome).url);
    }
    await visitView(spec, entryBase);
    spec.baseUrl = entryBase.href;
    return { spec, files };

    /** @param {URL} base @param {unknown} value */
    function projectPath(base, value) {
        if (typeof value !== "string" || !value) return undefined;
        try {
            const url = new URL(value, base);
            if (
                url.origin !== projectUrl.origin ||
                !url.pathname.startsWith(projectUrl.pathname)
            ) {
                return undefined;
            }
            const location = resolve(
                root,
                decodeURIComponent(
                    url.pathname.slice(projectUrl.pathname.length)
                )
            );
            if (
                !isWithinRoot(root, location) ||
                isPrivatePath(root, location)
            ) {
                return undefined;
            }
            return { location, url };
        } catch {
            return undefined;
        }
    }

    /** @param {URL} base @param {unknown} url */
    async function grant(base, url) {
        const requested = projectPath(base, url);
        if (!requested) return;
        try {
            const file = await resolvePreviewFile(root, requested.location);
            files.set(file.location, file.canonical);
        } catch {
            // Core reports missing or denied resources when it requests them.
        }
    }

    /** @param {URL} base @param {unknown} definition */
    async function visitData(base, definition) {
        const data = record(definition);
        const source = record(data.lazy ?? data);
        const urls = Array.isArray(source.url) ? source.url : [source.url];
        const suffix =
            typeof source.type === "string" && defaultIndexes.get(source.type);
        for (const url of urls) {
            await grant(base, url);
            await grant(base, record(url).urlsFromFile);
            if (
                suffix &&
                source.indexUrl === undefined &&
                typeof url === "string" &&
                url
            ) {
                await grant(base, url + suffix);
            }
        }
        await grant(base, source.indexUrl);
    }

    /** @param {URL} base @param {unknown} transforms */
    async function visitTransforms(base, transforms) {
        for (const value of array(transforms)) {
            const transform = record(value);
            if (transform.type === "lookup") {
                await visitData(base, transform.from);
            } else if (
                transform.type === "cross" ||
                transform.type === "coordinateLookup"
            ) {
                const from = record(transform.from);
                await visitData(base, from.data);
                await visitTransforms(base, from.transform);
            }
        }
    }

    /** @param {URL} base @param {unknown} url */
    async function visitImport(base, url) {
        const requested = projectPath(base, url);
        if (!requested || imports.has(requested.location)) return;
        imports.add(requested.location);
        /** @type {JsonObject} */
        let imported;
        try {
            const file = await resolvePreviewFile(root, requested.location);
            files.set(file.location, file.canonical);
            watch(file.canonical);
            imported = parseSpec(await readDevFile(file.canonical));
        } catch {
            // Serve reachable invalid JSON so Core can display its import error.
            return;
        }
        await visitView(imported, viewBase(imported, requested.url));
    }

    /** @param {JsonObject} view @param {URL} base */
    async function visitView(view, base) {
        await visitImport(base, record(view.import).url);
        await visitData(base, view.data);
        await visitTransforms(base, view.transform);

        // Core's genome store resolves inline assemblies at the root base.
        for (const scale of Object.values(record(view.scales))) {
            await grant(entryBase, record(record(scale).assembly).url);
        }
        for (const channel of Object.values(record(view.encoding))) {
            await grant(
                entryBase,
                record(record(record(channel).scale).assembly).url
            );
        }

        // Traverse instantiated view declarations. Keep inline data, parameter
        // values, and named templates opaque to automatic file grants.
        const sides = record(view.surround);
        const children = [
            view.spec,
            ...array(view.layer),
            ...array(view.multiscale),
            ...array(view.vconcat),
            ...array(view.hconcat),
            ...array(view.concat),
            ...array(view.annotate),
            ...array(view.views),
            ...[sides.top, sides.right, sides.bottom, sides.left].flatMap(
                (side) => (Array.isArray(side) ? side : [side])
            ),
        ];
        for (const child of children) {
            if (child && typeof child === "object" && !Array.isArray(child)) {
                const definition = record(child);
                await visitView(definition, viewBase(definition, base));
            }
        }
    }
}

/** @param {string} root @param {LocalPath} file */
function checkPublicPath(root, file) {
    if (
        isPrivatePath(root, file.location) ||
        isPrivatePath(root, file.canonical)
    ) {
        throw new Error("Protected files cannot be served by the preview.");
    }
}

/** @param {string} root @param {string} path */
function isPrivatePath(root, path) {
    const parts = relative(root, path).toLowerCase().split(sep);
    return (
        parts.some((part) => part.startsWith(".") || part === "node_modules") ||
        /\.(?:key|pem|p12|pfx)$/.test(parts.at(-1))
    );
}

/** @param {string} source @returns {JsonObject} */
function parseSpec(source) {
    const value = JSON.parse(source.replace(/^\uFEFF/, ""));
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("Expected a JSON object.");
    }
    return value;
}

/** @param {JsonObject} view @param {URL} parent */
function viewBase(view, parent) {
    return new URL(
        baseDirectoryUrl(
            parent,
            typeof view.baseUrl === "string" ? view.baseUrl : undefined
        )
    );
}

/** @param {unknown} value @returns {JsonObject} */
function record(value) {
    return value && typeof value === "object" && !Array.isArray(value)
        ? /** @type {JsonObject} */ (value)
        : {};
}

/** @param {unknown} value @returns {unknown[]} */
function array(value) {
    return Array.isArray(value) ? value : [];
}
