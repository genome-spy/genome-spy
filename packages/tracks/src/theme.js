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
        "track-label": { size: 12 },
        "zoom-hint": { opacity: 0.7 },
    },
};
