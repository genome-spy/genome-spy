/** @import { ColorDef, TooltipDef } from "@genome-spy/core/spec/channel.js" */
/** @import { LayerSpec, MultiscaleSpec, UnitSpec } from "@genome-spy/core/spec/view.js" */

import { bigBedTrack, packedBigBed } from "./bigBed.js";

/**
 * @typedef {object} IntervalsOptions
 * @property {string} url BigBed file with at least the three BED coordinate columns.
 * @property {string} [title] Track label styled by `config.style["track-title"]`.
 * @property {"pack" | "squish" | "dense"} [layout="pack"] Pack overlapping intervals into lanes, squish into shorter unlabeled lanes, or draw one dense row.
 * @property {string} [label] Field to show beside each interval in pack mode. Omit for unlabeled intervals.
 * @property {string} [summitOffset] Field containing a zero-based summit offset from chromStart, e.g. `peak` in bigNarrowPeak. Missing or out-of-range summits are skipped.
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
export function intervals(options) {
    const { layout = "pack", tooltip, summitOffset } = options;
    const body = features(options);
    /** @type {UnitSpec[]} */
    const layer = [{ name: "features", ...body }];
    if (summitOffset !== undefined) {
        layer.push(summits(summitOffset, layout === "dense"));
    }

    if (layout === "dense") {
        // Without a y encoding all intervals fill the same row.
        /** @type {LayerSpec | UnitSpec} */
        const detail = summitOffset === undefined ? body : { layer };
        if (tooltip !== undefined)
            detail.encoding = { ...detail.encoding, tooltip };
        return bigBedTrack(options, {
            name: "intervals",
            description: "BigBed intervals in a single row.",
            detail,
            size: { height: 16 },
        });
    }

    return packedBigBed(
        { ...options, layout },
        {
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
            layer,
        }
    );
}

/**
 * Filter only the marker layer. A peak without a valid summit still takes
 * part in packing and has its usual tooltip.
 * @param {string} field
 * @param {boolean} dense
 * @returns {UnitSpec}
 */
function summits(field, dense) {
    const offset = /^[A-Za-z_]\w*$/.test(field)
        ? "datum." + field
        : `datum[${JSON.stringify(field)}]`;
    return {
        name: "summits",
        transform: [
            {
                type: "filter",
                expr: `isNumber(${offset}) && ${offset} >= 0 && ${offset} < datum.chromEnd - datum.chromStart && ${offset} % 1 == 0`,
            },
            {
                type: "formula",
                expr: `datum.chromStart + ${offset}`,
                as: "_summit",
            },
        ],
        mark: { type: "rule", style: "track-summit", clip: true },
        encoding: {
            x: { chrom: "chrom", pos: "_summit", type: "locus" },
            // A tick would span the whole view on an index scale.
            // Limit the rule to the band already assigned to this peak.
            ...(!dense && {
                y: { field: "_lane", type: "index", band: 0 },
                y2: { field: "_lane", band: 1 },
            }),
        },
    };
}

/**
 * Keep feature colors local so labels retain the theme's text color.
 * @param {IntervalsOptions} options
 * @returns {UnitSpec}
 */
function features({ layout, strand, color }) {
    // Packing needs linearized endpoints for pileup. Dense tracks can use
    // the BED coordinates directly.
    const dense = layout === "dense";
    /** @type {UnitSpec} */
    const view = {
        mark: strand
            ? {
                  type: "arrow",
                  style: ["arrow-block", "track-interval"],
                  clip: true,
              }
            : {
                  type: "rect",
                  style: "track-interval",
                  clip: true,
                  minOpacity: 0.5,
              },
        encoding: {
            // BED intervals are half-open. Put arrows at the same base
            // boundaries as rectangles, even at single-base resolution.
            x: {
                ...(dense
                    ? { chrom: "chrom", pos: "chromStart" }
                    : { field: "_start" }),
                type: "locus",
                band: 0,
                axis: { title: null },
            },
            x2: dense
                ? { chrom: "chrom", pos: "chromEnd", band: 0 }
                : { field: "_end", band: 0 },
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
