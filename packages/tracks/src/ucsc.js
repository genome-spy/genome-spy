import {
    GenomesFile,
    HubFile,
    SingleFileHub,
    TrackDbFile,
} from "@gmod/ucsc-hub";
import { bedSettings, trackPreset } from "./ucscTrack.js";

export { labelTracks } from "./hubLabels.js";
/** @typedef {import("./hubLabels.js").HubTrackFormatter} HubTrackFormatter */
/** @typedef {import("./hubLabels.js").HubTrackLabel} HubTrackLabel */
export { resolveBigBed } from "./ucscTrack.js";

/** @typedef {import("./ucscTrack.js").HubPreset} HubPreset */
/** @typedef {Record<string, string>} Fields */
/** @typedef {{ fields: Fields, source: string }} Declaration */

/**
 * Discover tracks for one assembly without opening any data files. A track
 * has a generator preset or an explanation of why it cannot be added.
 * @param {string} url Absolute HTTP(S) hub URL.
 * @param {string} assembly UCSC assembly identifier, e.g. hg38.
 * @param {AbortSignal} [signal]
 */
export async function loadHub(url, assembly, signal) {
    /** @param {string} href */
    async function read(href) {
        const response = await fetch(href, { signal, credentials: "omit" });
        if (!response.ok)
            throw new Error(`HTTP ${response.status} loading ${href}`);
        return {
            source: response.url || href,
            text: (await response.text()).trim(),
        };
    }

    const hub = await read(httpUrl(url));
    /** @type {Map<string, Declaration>} */
    const declarations = new Map();
    /** @type {Set<string>} */
    const files = new Set();

    // GMOD parses the stanzas but discards include directives. Parse contiguous
    // sections separately to preserve order and each file's base URL.
    /** @param {string} text @param {string} source */
    async function collect(text, source) {
        if (files.has(source))
            throw new Error("Repeated trackDb include: " + source);
        if (files.size >= 100) throw new Error("Exceeded 100 trackDb files.");
        files.add(source);
        // Some trackDb files start with a bare assembly identifier.
        text = text.replace(/^\S+\s*\n(?=\s*track[ \t])/, "");
        const parts = text.split(/^[ \t]*include[ \t]+(\S+)[^\r\n]*$/gm);
        for (const [i, part] of parts.entries()) {
            if (i % 2) {
                const href = httpUrl(part, source);
                if (files.has(href))
                    throw new Error("Repeated trackDb include: " + href);
                const child = await read(href);
                await collect(child.text, child.source);
                continue;
            }
            if (!part.trim()) continue;
            // A parent may live in a different file. Validate after collection.
            const db = new TrackDbFile(part, { skipValidation: true });
            if (db.nameKey && db.nameKey !== "track")
                throw new Error("Expected track declarations in " + source);
            for (const [id, stanza] of Object.entries(db.data)) {
                if (declarations.has(id))
                    throw new Error("Duplicate track: " + id);
                declarations.set(id, { fields: stanza.data, source });
            }
        }
    }

    let title;
    if (/^\s*useOneFile\s+on\s*$/im.test(hub.text)) {
        // Let GMOD validate the two header stanzas. Handle track includes
        // and unsupported leaves through the same path as multi-file hubs.
        const tracksStart = hub.text.search(/^[ \t]*(?:track|include)[ \t]+/m);
        if (tracksStart < 0) throw new Error("Missing tracks in " + hub.source);
        const { hubData, genome } = new SingleFileHub(
            hub.text.slice(0, tracksStart)
        );
        if (genome.data.genome !== assembly)
            throw new Error("Hub has no tracks for " + assembly);
        title = hubData.data.shortLabel;
        await collect(hub.text.slice(tracksStart), hub.source);
    } else {
        const header = new HubFile(hub.text, { checkIndent: false }).data;
        title = header.shortLabel;
        const genomes = await read(httpUrl(header.genomesFile, hub.source));
        const entries = new GenomesFile(genomes.text, { checkIndent: false })
            .data;
        const genome = entries[assembly];
        if (!genome) throw new Error("Hub has no tracks for " + assembly);
        const db = await read(httpUrl(genome.data.trackDb, genomes.source));
        await collect(db.text, db.source);
    }

    return {
        title,
        url: hub.source,
        assembly,
        tracks: catalogue(declarations),
    };
}

/**
 * Look up the exact trackDb identifier in one assembly's catalogue.
 * Unsupported tracks are still discoverable and explain why in `reason`.
 * @param {Awaited<ReturnType<typeof loadHub>>} hub
 * @param {string} id
 */
export function getTrack(hub, id) {
    const track = hub.tracks.find((entry) => entry.id === id);
    if (!track)
        throw new Error(
            `Unknown track "${id}" in ${hub.title} (${hub.assembly})`
        );
    return track;
}

/** @param {string} text */
function label(text) {
    return text.replaceAll("_", " ").trim();
}

/**
 * A composite can share a long list of members across thousands of tracks.
 * Cache by declaration, since different composites can reuse a tag.
 * @param {string} declaration
 */
function subgroupDefinition(declaration) {
    const [key, title, ...members] = declaration.split(/\s+/);
    const labels = new Map(
        members.map((member) => {
            const [id, name] = member.split("=");
            return [id, label(name || id)];
        })
    );
    return { key, title: label(title || key), labels };
}

/** @param {Map<string, Declaration>} declarations */
function catalogue(declarations) {
    /** @type {Map<string, ReturnType<typeof subgroupDefinition>>} */
    const definitions = new Map();

    /** @param {Fields} settings */
    function subgroups(settings) {
        /** @type {Record<string, {title:string, value:string, label:string}>} */
        const result = Object.create(null);
        if (!settings.subGroups) return result;
        for (const pair of settings.subGroups.split(/\s+/)) {
            const [key, value] = pair.split("=");
            if (value)
                result[key] = { title: label(key), value, label: label(value) };
        }
        for (let i = 1; i <= 9; i++) {
            const text = settings["subGroup" + i];
            if (!text) continue;
            if (!definitions.has(text))
                definitions.set(text, subgroupDefinition(text));
            const { key, title, labels } = definitions.get(text);
            const group = result[key];
            if (group) {
                group.title = title;
                group.label = labels.get(group.value) ?? group.label;
            }
        }
        return result;
    }

    const tracks = [];
    for (const { fields, source } of declarations.values()) {
        const lineage = ancestors(fields, declarations);
        // Container flags are local. A legacy "superTrack name dense" is a child.
        if (
            !fields.bigDataUrl &&
            (fields.compositeTrack ||
                fields.container ||
                fields.view ||
                /^on\b/.test(fields.superTrack))
        )
            continue;

        /** @type {Fields} */
        const settings = Object.assign(Object.create(null), ...lineage, fields);
        const groups = lineage.map(({ track, shortLabel }) => ({
            id: track,
            title: shortLabel,
        }));
        const type = settings.type || "unknown";
        const visibility =
            settings.visibility || fields.superTrack?.split(/\s+/)[1] || "hide";
        const metadata = {
            id: fields.track,
            title: fields.shortLabel,
            description: fields.longLabel,
            source,
            type,
            visibility,
            groups,
            subgroups: subgroups(settings),
        };
        // URLs belong to the leaf and must never leak in from a parent.
        let url, indexUrl;
        try {
            url = fields.bigDataUrl && httpUrl(fields.bigDataUrl, source);
            indexUrl =
                fields.bigDataIndex && httpUrl(fields.bigDataIndex, source);
        } catch (error) {
            if (!(error instanceof TypeError)) throw error;
            tracks.push({ ...metadata, reason: error.message });
            continue;
        }
        const result = trackPreset(settings, url, visibility);
        const entry = { ...metadata, url, indexUrl };
        if ("preset" in result && result.preset.kind !== "signal") {
            tracks.push({ ...entry, ...result, bed: bedSettings(settings) });
        } else {
            tracks.push({ ...entry, ...result });
        }
    }
    return tracks;
}

/** @param {string} path @param {string} [base] */
function httpUrl(path, base) {
    const url = new URL(path, base);
    if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password
    )
        throw new TypeError("Expected an HTTP(S) URL without credentials.");
    return url.href;
}

/** @param {Fields} fields @param {Map<string, Declaration>} declarations */
function ancestors(fields, declarations) {
    const seen = new Set([fields.track]);
    const parents = [];
    for (;;) {
        const id = (fields.parent || fields.superTrack)?.split(/\s+/)[0];
        if (!id || (!fields.parent && id === "on")) return parents.reverse();
        if (seen.has(id)) throw new Error("Cyclic track parent: " + id);
        seen.add(id);
        const parent = declarations.get(id);
        if (!parent) throw new Error("Missing track parent: " + id);
        fields = parent.fields;
        parents.push(fields);
    }
}
