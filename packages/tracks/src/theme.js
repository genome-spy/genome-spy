/**
 * Apply once at the root so tracks added later inherit the same dimensions
 * and typography. Leave general foreground colors to the visual theme.
 * @satisfies {import("@genome-spy/core/spec/config.js").GenomeSpyConfig}
 */
export const tracksTheme = {
    style: {
        // Keep tracks responsive even when a chart theme sets a fixed width.
        track: { width: "container" },
        "signal-track": { height: 76 },
        // Half of the centered rule is clipped at the plot edge.
        "signal-overflow": { color: "#ff00ff", size: 6, minLength: 1 },
        "signal-axis": { grid: true, tickCount: 3 },
        "dense-track": { height: 16 },
        "sequence-track": { height: 20 },
        // Six 17 px lanes collapse to a single hint when zoomed out.
        "translation-track": {
            height: { expr: "unitsPerPixel('x') < 1 ? 102 : 20" },
        },
        // The base and codon fills stay light even on a dark canvas.
        "sequence-label": { color: "#151515" },
        "translation-label": { color: "#151515" },
        "translation-codon": { stroke: "#C0C0C0" },
        // Keep strand chevrons stationary as transcript endpoints move.
        "gene-transcript": { headAnchor: "viewport" },
        "track-label": { size: 12 },
        "zoom-hint": { opacity: 0.7 },
    },
};

const stroke = { expr: "defaultThemeColors.stroke || 'gray'" };

/**
 * Stack after tracksTheme for adjoining plots with matching borders and dividers.
 * @type {import("@genome-spy/core/spec/config.js").GenomeSpyConfig}
 */
export const gridTracksTheme = {
    view: { stroke, strokeWidth: 1 },
    concat: { spacing: 0, separator: { zindex: 1 } },
    // Score axes are quantitative. The locus and reading frames are not.
    axisQuantitative: { style: "igv-axis" },
    style: {
        separator: { color: stroke, strokeDash: null },
        // The explicit signal style takes precedence over axis defaults.
        "signal-axis": { grid: false },
    },
};
