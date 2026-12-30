/** @satisfies {import("./index.js").HubDescriptor} */
export const vision = {
    name: "VISION footprints",
    url: "https://hgdownload.soe.ucsc.edu/hubs/vision/VISION_stamTracks/hub.txt",
    format(track) {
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
    },
};
