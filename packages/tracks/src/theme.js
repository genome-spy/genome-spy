/**
 * Set `config: tracksTheme` on a track stack. Tracks added later inherit
 * the same dimensions and typography. The chart theme provides foreground colors.
 * @satisfies {import("@genome-spy/core/spec/config.js").GenomeSpyConfig}
 */
export const tracksTheme = {
    style: {
        // Keep tracks responsive even when a chart theme sets a fixed width.
        track: { width: "container" },
        "hub-track-title": {
            style: "hub-side-title",
            text: { expr: "trackInfo.compactTitle" },
        },
        "hub-side-title": {
            style: "track-title",
            frame: "margin",
            limit: 200,
        },
        "signal-track": { style: "track", height: 76 },
        // Half of the centered rule is clipped at the plot edge.
        "signal-overflow": { color: "#ff00ff", size: 6, minLength: 1 },
        "standard-signal-axis": { grid: true, tickCount: 3 },
        "signal-axis": { style: "standard-signal-axis" },
        "dense-track": { style: "track", height: 16 },
        "sequence-track": { style: "track", height: 20 },
        // Six 17 px lanes collapse to a single hint when zoomed out.
        "translation-track": {
            style: "track",
            height: { expr: "unitsPerPixel('x') < 1 ? 102 : 20" },
        },
        // The base and codon fills stay light even on a dark canvas.
        "sequence-label": { color: "#151515" },
        "translation-label": { color: "#151515" },
        "translation-codon": { stroke: "#C0C0C0" },
        // Keep strand chevrons stationary as transcript endpoints move.
        "gene-transcript": { style: "gene-feature", headAnchor: "viewport" },
        "gene-exon": { style: "gene-feature" },
        "gene-cds": { style: "gene-exon" },
        "gene-utr": { style: "gene-exon" },
        "track-label": { size: 12 },
        "zoom-hint": { opacity: 0.7 },
    },
};

const stroke = { expr: "defaultThemeColors.stroke || 'gray'" };

/** @type {import("@genome-spy/core/spec/config.js").GenomeSpyConfig} */
export const gridTrackLayout = {
    view: { stroke, strokeWidth: 1 },
    concat: { spacing: 0, separator: { zindex: 1 } },
    style: { separator: { color: stroke, strokeDash: null } },
};

/** @satisfies {import("@genome-spy/core/spec/config.js").GenomeSpyConfig} */
export const compactSignalAxes = {
    style: { "signal-axis": { style: "igv-axis" } },
};

/** Use after tracksTheme for adjoining plots with endpoint labels. */
export const gridTracksTheme = {
    ...gridTrackLayout,
    style: { ...gridTrackLayout.style, ...compactSignalAxes.style },
};

/**
 * Use the plot width for left-aligned headings above each track.
 * @satisfies {import("@genome-spy/core/spec/config.js").GenomeSpyConfig}
 */
export const topTitleTracksTheme = {
    concat: { spacing: 12, separator: false },
    axisX: { grid: false },
    style: {
        "signal-axis": { grid: false, tickCount: 3 },
        // Skip the side title's 200 px limit. The top margin fits the plot.
        "hub-track-title": {
            style: "track-title",
            text: { expr: "trackInfo.fullTitle || trackInfo.compactTitle" },
        },
        "track-title": {
            style: "group-title",
            frame: "margin",
            orient: "top",
            anchor: "start",
            align: "left",
            baseline: "alphabetic",
            fontSize: 12,
            fontWeight: "normal",
            fontStyle: "normal",
            offset: 6,
        },
    },
};

/**
 * Aligned margin titles and open axes for figures on a light background.
 * Apply after tracksTheme on the stack, keeping per-track overrides last.
 * @satisfies {import("@genome-spy/core/spec/config.js").GenomeSpyConfig}
 */
export const figureTracksTheme = {
    concat: { spacing: 24, separator: { includePlotMargin: "aligned" } },
    axisX: { offset: 6, grid: false },
    style: {
        separator: { color: "#bdccda", strokeDash: [4, 4] },
        "track-title": { style: "figure-title" },
        "hub-track-title": { subtitle: { expr: "trackInfo.subtitle" } },
        "figure-title": {
            frame: "margin",
            orient: "left",
            limit: 200,
            baseline: "alphabetic",
            fontSize: 15,
            fontWeight: "bold",
            color: "#24364b",
            subtitleFontSize: 12,
            subtitleColor: "#586c82",
            subtitlePadding: 5,
        },
        "signal-track": { height: 86 },
        "signal-axis": { style: "figure-signal-axis" },
        "figure-signal-axis": { grid: false, tickCount: 3 },
        "signal-bar": { color: "#09877f" },
        "dense-track": { height: 18 },
        "track-interval": { color: "#8a60b4", cornerRadius: 3 },
    },
};
