/** @import { ColorDef, TooltipDef } from "@genome-spy/core/spec/channel.js" */
/** @import { ExprRef } from "@genome-spy/core/spec/parameter.js" */
/** @import { LayerSpec, UnitSpec } from "@genome-spy/core/spec/view.js" */

import {
    bedCoordinates,
    bedDirection,
    bedStrand,
    bigBedTrack,
    datumField,
    expandBlocks,
    packedBigBed,
    splitAtThickRange,
} from "./bigBed.js";
import { formula } from "./shared.js";

/**
 * @typedef {object} BedIntervalsOptions
 * @property {string} url BigBed file with at least the three BED coordinate columns.
 * @property {string} [title] Override the heading chosen by the theme. An empty string clears just the heading.
 * @property {import("./shared.js").TrackInfo} [trackInfo] Supply a local `trackInfo` parameter and select the `hub-track-title` style.
 * @property {string} [subtitle] Additional title text, such as a unit or sample name. Figure places it on a second line.
 * @property {"pack" | "squish" | "dense"} [layout="pack"] Pack overlapping intervals into lanes, squish into shorter unlabeled lanes, or draw one dense row.
 * @property {string | ExprRef | null} [label] Field name or expression returning text for each packed interval. Omit or set to null to hide labels.
 * @property {string} [summitOffset] Field containing a zero-based summit offset from chromStart, e.g. `peak` in bigNarrowPeak. Missing or out-of-range summits are skipped.
 * @property {boolean | "blockStarts" | "chromStarts"} [blocks=false] Draw disjoint BED12 blocks. Use true for blockStarts or specify the relative starts field.
 * @property {false | "line" | "arrow"} [connector=false] Join BED12 blocks with a line or repeated strand arrows.
 * @property {boolean} [thick=false] Emphasize the range from thickStart to thickEnd. An empty range leaves the entire feature at full height.
 * @property {boolean} [strand=false] Draw each block as an arrow using the BED strand column.
 * @property {string | ExprRef | ColorDef} [color] CSS color, reactive color value or GenomeSpy color encoding for the intervals. Defaults to the theme.
 * @property {TooltipDef} [tooltip] Fields to show on hover. Omit to use the default tooltip.
 * @property {number} [laneHeight] Pixels per lane in pack (18) or squish (10) layout.
 * @property {number} [maxHeight=180] Maximum viewport height in pixels for packed or squished lanes.
 * @property {number} [windowSize=1000000] Largest visible span to load, in bases (default 1 Mb).
 */

/**
 * Draw one feature per BigBed record. BED3 supplies positions only, so
 * reading additional columns always requires an explicit option.
 * @param {BedIntervalsOptions} options
 * @returns {LayerSpec}
 */
export function bedIntervals(options) {
    return buildBedIntervals(options, {
        name: "intervals",
        description: "Overlapping BigBed intervals occupy separate lanes.",
        // Changing a label expression must not change the order of tied records.
        tieBreaker:
            typeof options.label === "string" ? options.label : undefined,
        connectorName: "connector",
        featureName: "features",
        segments: ["thinLeft", "thick", "thinRight"],
        empty: "thick",
        connectorStyle: "track-interval",
        thickStyle: "track-interval",
        thinStyle: "track-interval",
    });
}

/**
 * The preset supplies the vocabulary of the generated spec. The renderer
 * only needs the genomic span, optional blocks and an emphasis range.
 * @typedef {object} BedPresentation
 * @property {"intervals" | "transcripts"} name
 * @property {string} description
 * @property {string} [tieBreaker]
 * @property {string} connectorName
 * @property {string} featureName
 * @property {[string, string, string]} segments
 * @property {"thin" | "thick"} empty
 * @property {string} connectorStyle
 * @property {string} thickStyle
 * @property {string} thinStyle
 */

/**
 * @param {BedIntervalsOptions} options
 * @param {BedPresentation} preset
 * @returns {LayerSpec}
 */
export function buildBedIntervals(options, preset) {
    const { layout = "pack", tooltip, summitOffset, connector } = options;
    const body = features(options, preset);
    /** @type {LayerSpec["layer"]} */
    const layer = [];

    // Paint the whole span first. Blocks cover the connector, leaving
    // only the gaps visible. Labels and summits still belong to the parent.
    if (connector) {
        if (!options.blocks)
            throw new Error("A connector requires BED12 blocks.");
        layer.push(backbone(options, preset));
    }
    layer.push({ name: preset.featureName, ...body });
    if (summitOffset !== undefined) layer.push(summits(summitOffset));

    if (layout !== "dense") return packedBigBed(options, preset, layer);

    // Dense features need no lane assignment or sort.
    /** @type {LayerSpec | UnitSpec} */
    const detail = layer.length === 1 ? body : { layer };
    if (tooltip !== undefined)
        detail.encoding = { ...detail.encoding, tooltip };
    return bigBedTrack(options, {
        name: preset.name,
        description: "BigBed intervals in a single row.",
        detail,
        size: { view: { style: "dense-track" } },
    });
}

/**
 * @param {BedIntervalsOptions} options
 * @param {BedPresentation} preset
 * @returns {UnitSpec}
 */
function backbone({ layout, connector, color }, preset) {
    const style = preset.connectorStyle;
    const arrow = connector === "arrow";
    if (!arrow && connector !== "line")
        throw new Error("Expected a line or arrow connector.");
    return {
        name: preset.connectorName,
        mark: arrow
            ? {
                  type: "arrow",
                  style: ["arrow-transcript", style],
                  headWidth: layout === "squish" ? 4 : 6,
                  clip: true,
              }
            : { type: "rule", style, clip: true },
        encoding: {
            ...span("_start", "_end", layout === "dense"),
            ...featureColor(color),
            ...(arrow && {
                direction: {
                    ...bedDirection("strand"),
                    description: bedStrand.description,
                },
            }),
        },
    };
}

/**
 * @param {string} start
 * @param {string} end
 * @param {boolean} [local] Use chromosome-local positions in dense mode.
 * @returns {NonNullable<UnitSpec["encoding"]>}
 */
function span(start, end, local = false) {
    return {
        x: {
            ...(local
                ? { chrom: "chrom", pos: "chromStart" }
                : { field: start }),
            type: "locus",
            band: 0,
            // Hide the field name while keeping the stack's shared locus axis.
            axis: { title: null },
        },
        x2: local
            ? { chrom: "chrom", pos: "chromEnd", band: 0 }
            : { field: end, band: 0 },
    };
}

/** @param {BedIntervalsOptions["color"]} color
 * @returns {NonNullable<UnitSpec["encoding"]>} */
function featureColor(color) {
    if (color === undefined) return {};
    return {
        color:
            typeof color === "string" ||
            ("expr" in color && !("scale" in color) && !("type" in color))
                ? { value: color }
                : color,
    };
}

/**
 * Filter only the marker layer. A peak without a valid summit still takes
 * part in packing and has its usual tooltip.
 * @param {string} field
 * @returns {UnitSpec}
 */
function summits(field) {
    const offset = datumField(field);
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
 * @param {BedPresentation} preset
 * @returns {LayerSpec | UnitSpec}
 */
function features({ layout, strand, color, blocks, thick }, preset) {
    const dense = layout === "dense";
    /** @type {import("@genome-spy/core/spec/transform.js").TransformParams[]} */
    const transform = [];
    if (strand)
        transform.push({ type: "formula", ...bedStrand, as: "_strand" });

    // Simple dense tracks use chromosome-local coordinates directly.
    // Other layouts already linearize the parent span for packing.
    if (dense && (blocks || thick)) transform.push(bedCoordinates(!!thick));
    if (blocks)
        transform.push(
            ...expandBlocks(blocks === true ? "blockStarts" : blocks)
        );
    const start = blocks ? "_blockStart" : "_start";
    const end = blocks ? "_blockEnd" : "_end";

    const encoding = featureColor(color);
    if (strand) encoding.direction = bedDirection(thick ? "_head" : "_strand");

    /** @param {boolean} thin @returns {UnitSpec["mark"]} */
    function blockMark(thin) {
        if (strand) {
            return {
                type: "arrow",
                style: ["arrow-block", "track-interval"],
                clip: true,
                ...(thin && { size: { band: 0.55 } }),
            };
        }
        return {
            type: "rect",
            style: thin ? preset.thinStyle : preset.thickStyle,
            clip: true,
            minOpacity: 0.5,
        };
    }

    if (!thick) {
        const local = dense && !blocks;
        return {
            ...(transform.length && { transform }),
            mark: blockMark(false),
            encoding: {
                ...encoding,
                ...span(start, end, local),
            },
        };
    }

    // Share color and tooltip across the disjoint pieces. Only the thin
    // flanks override the inherited lane height.
    transform.push(...splitAtThickRange(start, end, preset.empty));
    const [left, middle, right] = preset.segments;
    return {
        transform,
        ...(Object.keys(encoding).length && { encoding }),
        layer: [
            piece(left, start, "_middleStart"),
            piece(middle, "_middleStart", "_middleEnd"),
            piece(right, "_middleEnd", end),
        ],
    };

    /** @param {string} name @param {string} left @param {string} right @returns {UnitSpec} */
    function piece(name, left, right) {
        const thin = name !== middle;
        /** @type {UnitSpec} */
        const view = {
            name,
            transform: [
                { type: "filter", expr: `datum.${left} < datum.${right}` },
            ],
            mark: blockMark(thin),
            encoding: span(left, right),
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
        if (thin && !strand) {
            if (dense) {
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
