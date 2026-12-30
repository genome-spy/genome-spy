/** @satisfies {import("./index.js").HubDescriptor} */
export const methBase = {
    name: "MethBase",
    url: "https://hgdownload.soe.ucsc.edu/hubs/methbase/v1/hub.txt",
    format(track) {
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
        /** @param {string} name */
        const heading = (name) =>
            name[0].toUpperCase() + name.slice(1) + ", " + sample;
        return {
            // Long sample names may be ellipsized. Keep the measurement visible.
            title: heading(metric),
            fullTitle: heading(view.label),
            subtitle: source,
            sample,
            source,
            assay: "DNA methylation",
            measurement: view.label,
        };
    },
};
