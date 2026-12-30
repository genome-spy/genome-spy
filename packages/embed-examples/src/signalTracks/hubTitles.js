/** @typedef {Awaited<ReturnType<typeof import("@genome-spy/tracks/ucsc").loadHub>>} Catalogue */
/** @typedef {Catalogue["tracks"][number]} HubTrack */
/** @typedef {{title:string, subtitle?:string, sample?:string, assay?:string, measurement?:string, accession?:string, source?:string}} Label */

export const examples = {
    refTSS: "https://hgdownload.soe.ucsc.edu/hubs/reftss/hub.txt",
    "VISION footprints":
        "https://hgdownload.soe.ucsc.edu/hubs/vision/VISION_stamTracks/hub.txt",
    MethBase: "https://hgdownload.soe.ucsc.edu/hubs/methbase/v1/hub.txt",
};

/** @param {HubTrack} track @returns {Label} */
function generic(track) {
    const { assay, biosample, sample, view } = track.subgroups;
    const specimen = (biosample ?? sample)?.label;
    const title =
        assay && specimen
            ? assay.label + ", " + specimen
            : track.title || track.description || track.id;
    const parent = track.groups.findLast((g) => g.title && g.title !== title);
    return {
        title,
        sample: specimen,
        assay: assay?.label,
        measurement: view?.label,
        subtitle: view && view.label !== title ? view.label : parent?.title,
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
        const project = /^(PRJ\w+|DRA\d+) (.+)$/.exec(name);
        const assay = (project?.[2] ?? name).replaceAll("_", " ");
        return {
            title: project ? version + " " + assay : assay,
            subtitle: project?.[1] ?? version,
            accession: project?.[1],
            assay,
            source: version,
            measurement: processed ? "Reprocessed" : "",
        };
    }
    if (track.title?.startsWith("refTSS")) {
        return {
            title: track.title,
            subtitle: "Reference transcription start sites",
        };
    }
    const label = generic(track);
    return { ...label, title: label.title.replaceAll("_", " ") };
}

/** @param {HubTrack} track @returns {Label} */
function vision(track) {
    const match =
        /^(.+)-(DS\d+) (?:DNaseI per nt \((.+)\)|footprints \(fdr([\d.]+)\))$/.exec(
            track.description
        );
    if (!match) return generic(track);
    const [, name, accession, signal, fdr] = match;
    // The final token identifies the cell marker or line. Keep the full
    // biosample and experimental conditions available to other themes.
    const sample = name.replaceAll("_", " ").replace(/\bh\./, "");
    const marker = name.split(" ").at(-1).replace(/^h\./, "").split("_")[0];
    const assay = signal ? "DNase I" : "footprints";
    const measurement = signal ?? "FDR " + fdr;
    const metric = signal
        ? "DNase I " + signal.replace("windowed -ln p", "-ln p")
        : assay;
    return {
        title: marker + " " + metric,
        subtitle: signal
            ? "StamLab, " + accession
            : measurement + ", " + accession,
        sample,
        assay,
        measurement,
        accession,
        source: "StamLab",
    };
}

/** @param {HubTrack} track @returns {Label} */
function methBase(track) {
    const view = track.subgroups.view;
    const study = track.groups.at(-2)?.title;
    const kind = track.groups.at(-1)?.title;
    if (!view || !study || !kind || !track.title) return generic(track);
    const metric =
        track.type === "bigWig"
            ? view.label.replace("methylation level", "methylation")
            : kind;
    const sample = track.title
        .replaceAll("_", " ")
        .replace(/([a-z])([A-Z][a-z])/g, "$1 $2");
    const source = study
        .replace(/ \(converted from (.+)\)$/, (text, species) =>
            sample.startsWith(species + " ") ? "" : text
        )
        .replaceAll("_", " ")
        .replace("-Human-", " ");
    return {
        // Long sample names may be ellipsized. Keep the measurement visible.
        title: metric[0].toUpperCase() + metric.slice(1) + ", " + sample,
        subtitle: source,
        sample,
        source,
        assay: "DNA methylation",
        measurement: view.label,
    };
}

/** @type {Map<string, (track: HubTrack) => Label>} */
const formatters = new Map([
    [examples.refTSS, refTSS],
    [examples["VISION footprints"], vision],
    [examples.MethBase, methBase],
]);

/** @param {Catalogue} hub */
export function labelTracks(hub) {
    const format = formatters.get(hub.url) ?? generic;
    const rows = hub.tracks.map((track) => {
        const {
            title,
            subtitle = "",
            sample = "",
            assay = "",
            measurement = "",
            accession = "",
            source = hub.title,
        } = format(track);
        // Keep catalogue labels intact even when the displayed heading is abbreviated.
        const {
            id,
            title: shortLabel,
            description: longLabel,
            groups,
            subgroups,
        } = track;
        const trackInfo = {
            subtitle,
            sample,
            assay,
            measurement,
            accession,
            source,
            hub: hub.title,
            assembly: hub.assembly,
            id,
            shortLabel,
            longLabel,
            groups,
            subgroups,
        };
        return { track, label: { title, trackInfo }, shared: false };
    });
    // The same file can appear under multiple browsing paths. Warn when
    // distinct sample or study labels actually point to the same data.
    for (const [url, aliases] of Map.groupBy(
        rows,
        ({ track }) => "url" in track && track.url
    )) {
        const first = aliases[0];
        if (
            url &&
            aliases.some(
                ({ track, label }) =>
                    track.description !== first.track.description ||
                    label.title !== first.label.title ||
                    label.trackInfo.source !== first.label.trackInfo.source
            )
        ) {
            for (const row of aliases) row.shared = true;
        }
    }
    return rows;
}
