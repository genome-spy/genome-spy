/** @typedef {Awaited<ReturnType<typeof import("./ucsc.js").loadHub>>} Catalogue */
/** @typedef {Catalogue["tracks"][number]} HubTrack */

/**
 * @typedef {object} HubTrackLabel
 * @property {string} title Standalone heading for the picker and track.
 * @property {string} [fullTitle] Expanded heading for layouts with more room.
 * @property {string} [subtitle]
 * @property {string} [sample]
 * @property {string} [assay]
 * @property {string} [measurement]
 * @property {string} [accession]
 * @property {string} [source]
 */

/**
 * @callback HubTrackFormatter
 * @param {HubTrack} track Original catalogue entry.
 * @param {HubTrackLabel} defaults Generic label for this entry.
 * @returns {HubTrackLabel | undefined} Return undefined to keep the generic label.
 */

/** @param {HubTrack} track @returns {HubTrackLabel} */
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

/**
 * Label the catalogue before filtering so warnings cover all aliases of a file.
 * Spread each row's label over the final preset after any BigBed inspection.
 * @param {Catalogue} hub
 * @param {HubTrackFormatter} [format]
 */
export function labelTracks(hub, format) {
    const rows = hub.tracks.map((track) => {
        const defaults = generic(track);
        const {
            title,
            fullTitle = title,
            subtitle = "",
            sample = "",
            assay = "",
            measurement = "",
            accession = "",
            source = hub.title,
        } = format?.(track, defaults) ?? defaults;
        // Keep catalogue labels intact even when the displayed heading is abbreviated.
        const {
            id,
            title: shortLabel,
            description: longLabel,
            groups,
            subgroups,
        } = track;
        const trackInfo = {
            compactTitle: title,
            fullTitle,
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
