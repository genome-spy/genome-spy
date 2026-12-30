/** @typedef {Awaited<ReturnType<typeof import("@genome-spy/tracks/ucsc").loadHub>>} Catalogue */
/** @typedef {Catalogue["tracks"][number]} HubTrack */
/** @typedef {{title:string, qualifier?:string, subtitle?:string}} Label */

export const examples = {
    refTSS: "https://hgdownload.soe.ucsc.edu/hubs/reftss/hub.txt",
    "VISION footprints":
        "https://hgdownload.soe.ucsc.edu/hubs/vision/VISION_stamTracks/hub.txt",
    MethBase: "https://hgdownload.soe.ucsc.edu/hubs/methbase/v1/hub.txt",
};

/** @param {HubTrack} track @returns {Label} */
function generic(track) {
    const title = track.title || track.description || track.id;
    const parent = track.groups.findLast((g) => g.title && g.title !== title);
    const view = track.subgroups.view?.label;
    return {
        title,
        qualifier: parent?.title,
        subtitle:
            view && view !== title && view !== parent?.title ? view : undefined,
    };
}

/** @param {HubTrack} track @returns {Label} */
function refTSS(track) {
    // The short label sometimes truncates or even misidentifies the accession.
    const source = /^Source of (refTSS\S+): (reprocessed )?(.+)$/.exec(
        track.description
    );
    if (source) {
        const [, version, processed, name] = source;
        return {
            title: name.replaceAll("_", " "),
            subtitle: processed ? version + ", reprocessed" : version,
        };
    }
    if (track.title?.startsWith("refTSS")) {
        return {
            title: track.title,
            subtitle: "Reference transcription start sites",
        };
    }
    return generic(track);
}

/** @param {HubTrack} track @returns {Label} */
function vision(track) {
    const match =
        /^(.+)-(DS\d+) (?:DNaseI per nt \((.+)\)|footprints \(fdr([\d.]+)\))$/.exec(
            track.description
        );
    if (!match) return generic(track);
    const [, sample, accession, signal, fdr] = match;
    const assay = signal ? `DNase I (${signal})` : "footprints, FDR " + fdr;
    const cell = sample
        .replaceAll("_", " ")
        .replace(/\bh\./, "")
        .replace(/^([BT])cells (.+)$/, "$2 $1 cells");
    return {
        title: cell + " " + assay,
        qualifier: accession,
        subtitle: "StamLab",
    };
}

/** @param {HubTrack} track @returns {Label} */
function methBase(track) {
    const view = track.subgroups.view;
    const study = track.groups.at(-2)?.title;
    const kind = track.groups.at(-1)?.title;
    if (!view || !study || !kind || !track.title) return generic(track);
    // The view abbreviation keeps dense interval rows readable without a subtitle.
    const metric =
        track.type === "bigWig"
            ? view.label.replace("methylation level", "methylation")
            : kind;
    const sample = track.title.replaceAll("_", " ");
    const source = study.replace(
        / \(converted from (.+)\)$/,
        (text, species) => (sample.startsWith(species + " ") ? "" : text)
    );
    return {
        title: sample + " " + metric,
        qualifier: source.replaceAll("_", " ").replace(/-Human-/, " "),
        subtitle: metric === kind ? view.label : undefined,
    };
}

/** @type {Map<string, (track: HubTrack) => Label>} */
const formatters = new Map([
    [examples.refTSS, refTSS],
    [examples["VISION footprints"], vision],
    [examples.MethBase, methBase],
]);

/**
 * Promote study or accession to the heading only where it distinguishes tracks.
 * Use the entire catalogue so filtering never changes the labels.
 * @param {Catalogue} hub
 */
export function labelTracks(hub) {
    const format = formatters.get(hub.url) ?? generic;
    const rows = hub.tracks.map((track) => ({
        track,
        url: "url" in track ? track.url : undefined,
        ...format(track),
    }));
    for (const peers of Map.groupBy(rows, (row) => row.title).values()) {
        // Other hubs often list one file under several browsing paths.
        const first = peers[0];
        const distinct =
            format !== generic || peers.some((row) => row.url !== first.url);
        const promote =
            distinct && peers.some((row) => row.qualifier !== first.qualifier);
        if (promote) {
            for (const row of peers) {
                if (row.qualifier) row.title += ` (${row.qualifier})`;
                row.qualifier = undefined;
            }
        } else if (
            distinct &&
            peers.some(
                (row) => row.track.description !== first.track.description
            )
        ) {
            for (const row of peers)
                row.title = row.track.description || row.title;
        }
    }

    const shared = new Set();
    for (const [url, aliases] of Map.groupBy(rows, (row) => row.url)) {
        if (url && aliases.some((row) => row.title !== aliases[0].title))
            shared.add(url);
    }
    return rows.map(({ track, title, subtitle, qualifier, url }) => {
        const detail = [subtitle, qualifier].filter(Boolean).join(", ");
        const label = { title, ...(detail && { subtitle: detail }) };
        return { track, label, shared: shared.has(url) };
    });
}
