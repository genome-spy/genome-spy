/** @satisfies {import("./index.js").HubDescriptor} */
export const encodeIntegrative = {
    name: "ENCODE Integrative",
    url: "https://storage.googleapis.com/gcp.wenglab.org/hubs/integrative52/hub.txt",
    format(track, defaults) {
        const { assay, sample, title } = defaults;
        if (!assay || !sample || !("url" in track) || !track.url) return;

        // A signal's short label can repeat accessions from other files.
        // A cCRE file can instead combine several inputs in its basename.
        const file = new URL(track.url).pathname.split("/").at(-1);
        const match =
            /^(ENCFF[A-Z0-9]{6}(?:_ENCFF[A-Z0-9]{6})*)\.(bigWig|7group\.bigBed)$/.exec(
                file
            );
        if (!match) return;
        const accession = match[1].replaceAll("_", ", ");
        const tissue =
            track.groups[0]?.title === "cCREs grouped by tissue"
                ? track.groups[1]?.title
                : undefined;
        const signal = match[2] === "bigWig";

        return {
            title,
            fullTitle: signal
                ? assay + " signal, " + sample
                : "cCREs active in " + sample,
            subtitle:
                tissue && tissue !== "other / unknown"
                    ? tissue + ", " + accession
                    : accession,
            sample,
            assay,
            measurement: signal ? "signal" : "active cCREs",
            accession,
        };
    },
};
