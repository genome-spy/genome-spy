/**
 * Set `config: tracksTheme` on a track stack. Tracks added later inherit
 * the same dimensions and typography. The chart theme provides foreground colors.
 * @satisfies {import("@genome-spy/core/spec/config.js").GenomeSpyConfig}
 */
export const tracksTheme = {
    style: {
        // Keep tracks responsive even when a chart theme sets a fixed width.
        track: { width: "container" },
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

/**
 * Use `config: [tracksTheme, gridTracksTheme]` for adjoining plots with dividers.
 * @type {import("@genome-spy/core/spec/config.js").GenomeSpyConfig}
 */
export const gridTracksTheme = {
    view: { stroke, strokeWidth: 1 },
    concat: { spacing: 0, separator: { zindex: 1 } },
    style: {
        separator: { color: stroke, strokeDash: null },
        "signal-axis": { style: "igv-axis" },
    },
};
