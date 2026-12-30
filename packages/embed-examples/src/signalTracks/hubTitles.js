/** @typedef {import("@genome-spy/tracks/ucsc").HubTrackFormatter} HubTrackFormatter */
/** @typedef {{url: string, format?: HubTrackFormatter}} HubExample */

export const examples = {
    refTSS: {
        url: "https://hgdownload.soe.ucsc.edu/hubs/reftss/hub.txt",
        format: refTSS,
    },
    "VISION footprints": {
        url: "https://hgdownload.soe.ucsc.edu/hubs/vision/VISION_stamTracks/hub.txt",
        format: vision,
    },
    MethBase: {
        url: "https://hgdownload.soe.ucsc.edu/hubs/methbase/v1/hub.txt",
        format: methBase,
    },
};

/** @type {HubTrackFormatter} */
function refTSS(track, defaults) {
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
    return { ...defaults, title: defaults.title.replaceAll("_", " ") };
}

/** @type {HubTrackFormatter} */
function vision(track) {
    const match =
        /^(.+)-(DS\d+) (?:DNaseI per nt \((.+)\)|footprints \(fdr([\d.]+)\))$/.exec(
            track.description
        );
    if (!match) return;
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

/** @type {HubTrackFormatter} */
function methBase(track) {
    const view = track.subgroups.view;
    const study = track.groups.at(-2)?.title;
    const kind = track.groups.at(-1)?.title;
    if (!view || !study || !kind || !track.title) return;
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
