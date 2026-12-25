/** @import { ColorDef, TooltipDef } from "@genome-spy/core/spec/channel.js" */
/** @import { ExprRef } from "@genome-spy/core/spec/parameter.js" */
/** @import { LayerSpec, UnitSpec } from "@genome-spy/core/spec/view.js" */

import {
    bedCoordinates,
    bedDirection,
    bedStrand,
    bigBedTrack,
    expandBlocks,
    packedBigBed,
    splitAtThickRange,
} from "./bigBed.js";
import { formula } from "./shared.js";

/**
 * @typedef {object} BedIntervalsOptions
 * @property {string} url BigBed file with at least the three BED coordinate columns.
 * @property {string} [title] Track label styled by `config.style["track-title"]`.
 * @property {"pack" | "squish" | "dense"} [layout="pack"] Pack overlapping intervals into lanes, squish into shorter unlabeled lanes, or draw one dense row.
 * @property {string} [label] Field to show beside each interval in pack mode. Omit for unlabeled intervals.
 * @property {string} [summitOffset] Field containing a zero-based summit offset from chromStart, e.g. `peak` in bigNarrowPeak. Missing or out-of-range summits are skipped.
 * @property {boolean | "blockStarts" | "chromStarts"} [blocks=false] Draw disjoint BED12 blocks. Use true for blockStarts or specify the relative starts field.
 * @property {boolean} [thick=false] Emphasize the range from thickStart to thickEnd. An empty range leaves the entire feature at full height.
 * @property {boolean} [strand=false] Draw arrows using the BED strand column.
 * @property {string | ExprRef | ColorDef} [color] CSS color, reactive color value or GenomeSpy color encoding for the intervals. Defaults to the theme.
 * @property {TooltipDef} [tooltip] Fields to show on hover. Omit to use the default tooltip.
 * @property {number} [windowSize=1000000] Largest visible span to load, in bases (default 1 Mb).
 */

/**
 * Draw one feature per BigBed record. BED3 supplies positions only, so
 * reading additional columns always requires an explicit option.
 * @param {BedIntervalsOptions} options
 * @returns {LayerSpec}
 */
export function bedIntervals(options) {
    const { layout = "pack", tooltip, summitOffset } = options;
    const body = features(options);
    /** @type {LayerSpec["layer"]} */
    const layer = [{ name: "features", ...body }];
    if (summitOffset !== undefined) {
        layer.push(summits(summitOffset));
    }

    if (layout === "dense") {
        // Dense features need no lane assignment or sort.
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
            coordinates: bedCoordinates(!!options.thick),
            // Keep tied intervals in the same order when switching to squish.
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
 * @returns {UnitSpec}
 */
function summits(field) {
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
            formula("_summit", `datum.chromStart + ${offset}`),
        ],
        // Inherit the packed lane, or span the row in dense mode.
        mark: {
            type: "tick",
            orient: "vertical",
            style: "track-summit",
            clip: true,
        },
        encoding: { x: { chrom: "chrom", pos: "_summit", type: "locus" } },
    };
}

/**
 * Keep feature colors local so labels retain the theme's text color.
 * @param {BedIntervalsOptions} options
 * @returns {LayerSpec | UnitSpec}
 */
function features({ layout, strand, color, blocks, thick }) {
    const dense = layout === "dense";
    /** @type {import("@genome-spy/core/spec/transform.js").TransformParams[]} */
    const transform = [];
    if (strand) transform.push(formula("_strand", bedStrand));

    // Simple dense tracks use chromosome-local coordinates directly.
    // Other layouts already linearize the parent span for packing.
    if (dense && (blocks || thick)) transform.push(bedCoordinates(!!thick));
    if (blocks)
        transform.push(
            ...expandBlocks(blocks === true ? "blockStarts" : blocks)
        );
    const start = blocks ? "_blockStart" : "_start";
    const end = blocks ? "_blockEnd" : "_end";

    /** @type {NonNullable<UnitSpec["encoding"]>} */
    const encoding = {};
    if (color !== undefined) {
        encoding.color =
            typeof color === "string" ||
            ("expr" in color && !("scale" in color) && !("type" in color))
                ? { value: color }
                : color;
    }
    if (strand) encoding.direction = bedDirection(thick ? "_head" : "_strand");

    /** @satisfies {UnitSpec["mark"]} */
    const mark = strand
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
          };

    if (!thick) {
        const local = dense && !blocks;
        return {
            ...(transform.length && { transform }),
            mark,
            encoding: {
                ...encoding,
                x: {
                    ...(local
                        ? { chrom: "chrom", pos: "chromStart" }
                        : { field: start }),
                    type: "locus",
                    band: 0,
                    axis: null,
                },
                x2: local
                    ? { chrom: "chrom", pos: "chromEnd", band: 0 }
                    : { field: end, band: 0 },
            },
        };
    }

    // Share color and tooltip across the disjoint pieces. Only the thin
    // flanks override the inherited lane height.
    transform.push(...splitAtThickRange(start, end, "thick"));
    return {
        transform,
        ...(Object.keys(encoding).length && { encoding }),
        layer: [
            piece("thinLeft", start, "_middleStart"),
            piece("thick", "_middleStart", "_middleEnd"),
            piece("thinRight", "_middleEnd", end),
        ],
    };

    /** @param {string} name @param {string} left @param {string} right @returns {UnitSpec} */
    function piece(name, left, right) {
        /** @type {UnitSpec} */
        const view = {
            name,
            transform: [
                { type: "filter", expr: `datum.${left} < datum.${right}` },
            ],
            mark,
            encoding: {
                x: { field: left, type: "locus", band: 0, axis: null },
                x2: { field: right, band: 0 },
            },
        };
        // A split must not introduce new arrowheads inside a block.
        if (strand) {
            view.transform.push(
                formula(
                    "_head",
                    `datum._strand < 0 && datum.${left} == datum.${start} ? -1 : datum._strand > 0 && datum.${right} == datum.${end} ? 1 : 0`
                )
            );
        }
        if (name !== "thick") {
            if (mark.type === "arrow") {
                view.mark = { ...mark, size: { band: 0.55 } };
            } else if (dense) {
                view.encoding.y = { value: 0.225 };
                view.encoding.y2 = { value: 0.775 };
            } else {
                view.encoding.y = {
                    field: "_lane",
                    type: "index",
                    band: 0.55,
                    axis: null,
                };
            }
        }
        return view;
    }
}
