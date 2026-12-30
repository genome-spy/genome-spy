/** @import { ExprRef } from "@genome-spy/core/spec/parameter.js" */
/** @import { UnitSpec, LayerSpec } from "@genome-spy/core/spec/view.js" */

import { checkUrl, trackTitle } from "./shared.js";

/**
 * @typedef {object} SignalOptions
 * @property {string} url BigWig file for the host assembly.
 * @property {string} [title] Override the heading chosen by the theme. An empty string clears just the heading.
 * @property {import("./shared.js").TrackInfo} [trackInfo] Supply a local `trackInfo` parameter and select the `hub-track-title` style.
 * @property {string} [subtitle] Additional title text, such as a unit or sample name. Figure places it on a second line.
 * @property {number | ExprRef} [height] Override the `signal-track` plot height in pixels.
 * @property {string | ExprRef} [color] Bar color. Defaults to the theme unless `negativeColor` is set, in which case the positive color defaults to `#287da1`.
 * @property {string | ExprRef} [negativeColor] Color for scores below zero. Defaults to the bar color.
 * @property {[number, number]} [domain] Fixed score limits including zero.
 * Omit to fit the visible intervals as the user navigates.
 * @property {boolean} [overflow] Mark scores outside the displayed range. Defaults to true for fixed domains and false for autoscaling.
 */

/**
 * Create a BigWig signal view. The containing specification supplies the
 * assembly and can share a locus scale and axis across several signals.
 *
 * @param {SignalOptions} options
 * @returns {UnitSpec | LayerSpec}
 */
export function signal({
    url,
    title,
    trackInfo,
    subtitle,
    height,
    color,
    negativeColor,
    domain,
    overflow = domain !== undefined,
}) {
    checkUrl(url, "BigWig");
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

    /** @type {Omit<UnitSpec, "mark">} */
    const view = {
        description:
            "Bars extend from zero to the BigWig score. At broad zoom levels the score can be a mean over bases with data.",
        ...trackTitle({ title, subtitle, trackInfo }),
        view: { style: "signal-track" },
        ...(height !== undefined && { height }),
        data: { lazy: { type: "bigwig", url } },
        encoding: {
            // Align bars and caps with interval edges, not base centers.
            x: {
                chrom: "chrom",
                pos: "start",
                type: "locus",
                band: 0,
                axis: { title: null },
            },
            x2: { chrom: "chrom", pos: "end", band: 0 },

            // Anchor both signs at the same baseline. Fixed limits are exact
            // so that equal heights remain comparable across tracks.
            y: {
                field: "score",
                type: "quantitative",
                scale: {
                    ...(domain
                        ? { domain, nice: false }
                        : { domain: { source: "viewport" }, zero: true }),
                    // Project outlying scores to the plot edges for the caps.
                    ...(overflow && { clamp: true }),
                },
                axis: { title: null, style: "signal-axis" },
            },
        },
    };

    /** @type {UnitSpec} */
    const bars = {
        mark: { type: "rect", style: "signal-bar", clip: true },
        encoding: {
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
        bars.encoding.color = {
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
        bars.encoding.color = { value: color };
    }

    if (!overflow) {
        return {
            ...view,
            mark: bars.mark,
            encoding: { ...view.encoding, ...bars.encoding },
        };
    }

    // Share positions and the score scale. Only the bars span to zero.
    return {
        ...view,
        layer: [
            bars,
            {
                mark: {
                    type: "rule",
                    style: "signal-overflow",
                    clip: true,
                    tooltip: null,
                },
                encoding: {
                    // Keep both limits transparent. Fade to full opacity
                    // over 1% of the current score span beyond each edge.
                    opacity: {
                        field: "score",
                        type: "quantitative",
                        scale: {
                            type: "linear",
                            domain: [
                                { expr: "lerp(domain('y'), -0.01)" },
                                { expr: "domain('y')[0]" },
                                { expr: "domain('y')[1]" },
                                { expr: "lerp(domain('y'), 1.01)" },
                            ],
                            range: [1, 0, 0, 1],
                            clamp: true,
                            zero: false,
                            nice: false,
                        },
                        legend: null,
                    },
                },
            },
        ],
    };
}
