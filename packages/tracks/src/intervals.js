/** @import { ColorDef, TooltipDef } from "@genome-spy/core/spec/channel.js" */
/** @import { MultiscaleSpec, UnitSpec } from "@genome-spy/core/spec/view.js" */

import { packedBigBed } from "./packedBigBed.js";

/**
 * @typedef {object} IntervalsOptions
 * @property {string} url BigBed file with at least the three BED coordinate columns.
 * @property {string} [title] Track label styled by `config.style["track-title"]`.
 * @property {"pack" | "squish"} [layout="pack"] Pack intervals (default) or use shorter lanes without labels.
 * @property {string} [label] Field to show beside each interval in pack mode. Omit for unlabeled intervals.
 * @property {boolean} [strand=false] Draw arrows using the BED strand column.
 * @property {string | ColorDef} [color] CSS color or GenomeSpy color encoding for the intervals. Defaults to the theme.
 * @property {TooltipDef} [tooltip] Fields to show on hover. Omit to use the default tooltip.
 * @property {number} [windowSize=1000000] Largest visible span to load, in bases (default 1 Mb).
 */

/**
 * Draw one feature per BigBed record. BED3 supplies positions only, so
 * reading additional columns always requires an explicit option.
 * @param {IntervalsOptions} options
 * @returns {MultiscaleSpec}
 */
export function intervals({ strand = false, color, tooltip, ...options }) {
    return packedBigBed(options, {
        name: "intervals",
        description: "Overlapping BigBed intervals occupy separate lanes.",
        coordinates: {
            type: "linearizeGenomicCoordinate",
            chrom: "chrom",
            pos: ["chromStart", "chromEnd"],
            as: ["_start", "_end"],
        },
        tieBreaker: options.label,
        tooltip,
        layer: [features(strand, color)],
    });
}

/**
 * Keep feature colors local so labels retain the theme's text color.
 * @param {boolean} strand
 * @param {string | ColorDef | undefined} color
 * @returns {UnitSpec}
 */
function features(strand, color) {
    /** @type {UnitSpec} */
    const view = {
        name: "features",
        mark: strand
            ? { type: "arrow", style: "arrow-block", clip: true }
            : { type: "rect", clip: true, minOpacity: 0.5 },
        encoding: {
            // BED intervals are half-open. Put arrows at the same base
            // boundaries as rectangles, even at single-base resolution.
            x: {
                field: "_start",
                type: "locus",
                band: 0,
                axis: { title: null },
            },
            x2: { field: "_end", band: 0 },
        },
    };
    if (color !== undefined) {
        view.encoding.color =
            typeof color === "string" ? { value: color } : color;
    }
    if (strand) {
        // BigBed's fast reader returns symbols and the BED parser returns
        // numeric strands. Unknown strands get a flat-ended stem.
        view.transform = [
            {
                type: "formula",
                expr: "datum.strand == '+' || datum.strand == 1 ? 1 : datum.strand == '-' || datum.strand == -1 ? -1 : 0",
                as: "_strand",
            },
        ];
        view.encoding.direction = {
            field: "_strand",
            type: "nominal",
            scale: {
                domain: [-1, 0, 1],
                range: ["reverse", "none", "forward"],
            },
        };
    }
    return view;
}
