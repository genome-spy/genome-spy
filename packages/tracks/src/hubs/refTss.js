/** @satisfies {import("./index.js").HubDescriptor} */
export const refTss = {
    name: "refTSS",
    url: "https://hgdownload.soe.ucsc.edu/hubs/reftss/hub.txt",
    format(track, defaults) {
        // The short label sometimes truncates or even misidentifies the accession.
        const source = /^Source of (refTSS\S+): (reprocessed )?(.+)$/.exec(
            track.description
        );
        if (source) {
            const [, version, processed, name] = source;
            const project = /^(PRJ\w+|DRA\d+) (.+)$/.exec(name);
            const assay = (project?.[2] ?? name).replaceAll("_", " ");
            const title = project ? version + " " + assay : assay;
            return {
                title,
                fullTitle: `${title} (${project?.[1] ?? version})`,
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
                fullTitle:
                    track.title + ", reference transcription start sites",
                subtitle: "Reference transcription start sites",
            };
        }
        return { ...defaults, title: defaults.title.replaceAll("_", " ") };
    },
};
