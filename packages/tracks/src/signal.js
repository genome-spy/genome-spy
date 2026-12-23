/** @import { ExprRef } from "@genome-spy/core/spec/parameter.js" */

/**
 * @typedef {object} SignalOptions
 * @property {string} url BigWig file for the host assembly.
 * @property {string} [title] Track label styled by `config.style["track-title"]`.
 * @property {number | ExprRef} [height=76] Plot height in pixels (default 76).
 * @property {string | ExprRef} [color] Bar color. Defaults to the theme unless `negativeColor` is set, in which case the positive color defaults to `#287da1`.
 * @property {string | ExprRef} [negativeColor] Color for scores below zero. Defaults to the bar color.
 * @property {[number, number]} [domain] Fixed score limits including zero.
 * Omit to fit the visible intervals as the user navigates.
 */

/**
 * Create a BigWig signal view. The containing specification supplies the
 * assembly and can share a locus scale and axis across several signals.
 *
 * @param {SignalOptions} options
 * @returns {import("@genome-spy/core/spec/view.js").UnitSpec}
 */
export function signal({
    url,
    title,
    height = 76,
    color,
    negativeColor,
    domain,
}) {
    if (typeof url !== "string" || !url.trim()) {
        throw new Error("A BigWig URL is required.");
    }
    if (
        domain &&
        (domain.length !== 2 ||
            !domain.every(Number.isFinite) ||
            domain[0] >= domain[1] ||
            domain[0] > 0 ||
            domain[1] < 0)
    ) {
        throw new Error(
            "Signal limits must be two increasing finite numbers that include zero."
        );
    }

    /** @type {import("@genome-spy/core/spec/view.js").UnitSpec} */
    const view = {
        description:
            "Bars extend from zero to the BigWig score. At broad zoom levels the score can be a mean over bases with data.",
        ...(title && { title: { text: title, style: "track-title" } }),
        height,
        data: { lazy: { type: "bigwig", url } },
        mark: { type: "rect", style: "track-signal", clip: true },
        encoding: {
            // Use both ends of each interval. Adjacent records need not touch.
            x: {
                chrom: "chrom",
                pos: "start",
                type: "locus",
                axis: { title: null },
            },
            x2: { chrom: "chrom", pos: "end" },

            // Anchor both signs at the same baseline. Fixed limits are exact
            // so that equal heights remain comparable across tracks.
            y: {
                field: "score",
                type: "quantitative",
                scale: domain
                    ? { domain, nice: false }
                    : { domain: { source: "viewport" }, zero: true },
                axis: { title: null, grid: true, tickCount: 3 },
            },
            y2: { datum: 0 },

            // Core supplies the genomic interval from x and x2.
            tooltip: {
                field: "score",
                type: "quantitative",
                title: "Score",
                format: ".4~g",
            },
        },
    };

    // Leave the color channel free for the theme unless the caller sets it.
    if (negativeColor !== undefined) {
        view.encoding.color = {
            field: "score",
            type: "quantitative",
            scale: {
                type: "threshold",
                domain: [0],
                range: [negativeColor, color ?? "#287da1"],
            },
            legend: null,
        };
    } else if (color !== undefined) {
        view.encoding.color = { value: color };
    }
    return view;
}
