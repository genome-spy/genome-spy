/** @import { LayerSpec, MultiscaleSpec, UnitSpec } from "@genome-spy/core/spec/view.js" */
/** @import { LinearizeGenomicCoordinateParams, TransformParams } from "@genome-spy/core/spec/transform.js" */
/** @import { TooltipDef } from "@genome-spy/core/spec/channel.js" */

const labelSize = 11;
const gap = 5;

/**
 * Pack BigBed records before any per-layer expansion. Both generators
 * provide linearized _start and _end fields and draw on the resulting _lane.
 *
 * @param {object} options
 * @param {string} options.url
 * @param {string} [options.title]
 * @param {"pack" | "squish"} [options.layout]
 * @param {string} [options.label]
 * @param {number} [options.windowSize]
 * @param {object} content
 * @param {"transcripts" | "intervals"} content.name
 * @param {string} content.description
 * @param {LinearizeGenomicCoordinateParams} content.coordinates
 * @param {string} [content.tieBreaker]
 * @param {TooltipDef} [content.tooltip]
 * @param {LayerSpec["layer"]} content.layer
 * @returns {MultiscaleSpec}
 */
export function packedBigBed(options, content) {
    const { url, title, layout = "pack", windowSize = 1000000 } = options;
    const { name, description, coordinates, tieBreaker, tooltip, layer } =
        content;

    if (typeof url !== "string" || !url.trim()) {
        throw new Error("A BigBed URL is required.");
    }
    if (!Number.isSafeInteger(windowSize) || windowSize < 1) {
        throw new Error("windowSize must be a positive number of whole bases.");
    }
    if (layout !== "pack" && layout !== "squish") {
        throw new Error("Expected pack or squish layout.");
    }

    const packed = layout === "pack";
    const label = packed ? options.label : undefined;
    const step = packed ? 18 : 10;

    /** @type {LayerSpec} */
    const detail = {
        name,
        ...(label && {
            params: [
                {
                    name: "bpPerPixel",
                    expr: "min(spanBp, windowSize) / max(width, 1)",
                },
            ],
        }),
        data: {
            lazy: {
                type: "bigbed",
                url,
                windowSize: { expr: "windowSize" },
            },
        },
        transform: pileup(coordinates, label, tieBreaker),
        encoding: {
            y: {
                field: "_lane",
                type: "index",
                // Only visible features should contribute to the scroll range.
                scale: {
                    domain: { source: "viewport" },
                    zoom: false,
                    paddingInner: 0.3,
                    paddingOuter: 0.15,
                    reverse: true,
                },
                axis: null,
            },
            ...(tooltip !== undefined && { tooltip }),
        },
        layer: label ? [...layer, labels(label)] : layer,
    };

    return {
        description,
        ...(title && { title: { text: title, style: "track-title" } }),
        params: [
            { name: "windowSize", value: windowSize },
            { name: "spanBp", expr: "abs(span(domain('x')))" },
            { name: "showDetail", expr: "spanBp <= windowSize" },
            // Collapse the scroll range when the hint replaces the features.
            // Otherwise the hint can be centered far outside the viewport.
            {
                name: "contentHeight",
                expr: `showDetail ? max(1, span(domain('y'))) * ${step} : 32`,
            },
        ],
        height: { expr: "contentHeight" },
        viewportHeight: { expr: "min(contentHeight, 180)" },
        stops: {
            channel: "x",
            // Transitioned stops use a strict comparison. Include the last
            // base without admitting fractional spans beyond the source limit.
            values: [
                {
                    expr: "(showDetail ? windowSize + 1 : windowSize) / max(width, 1)",
                },
            ],
            transition: { type: "lerp", halfLife: 50 },
        },
        multiscale: [
            {
                name: "zoomHint",
                data: { values: [{}] },
                mark: {
                    type: "text",
                    style: "zoom-hint",
                    opacity: 0.7,
                    text: {
                        expr: `'Zoom in to ' + formatUnit(windowSize, 'bp') + (width < 240 ? ' or closer.' : ' or closer to see ${name}.')`,
                    },
                },
            },
            detail,
        ],
    };
}

/**
 * Project only the trailing label into bases. The sort order is independent
 * of zoom and pan, so collect can cache both ordering and text measurements.
 * @param {LinearizeGenomicCoordinateParams} coordinates
 * @param {string | undefined} label
 * @param {string | undefined} tieBreaker
 * @returns {TransformParams[]}
 */
function pileup(coordinates, label, tieBreaker) {
    /** @type {TransformParams[]} */
    const transforms = [coordinates];
    if (label) {
        transforms.push({
            type: "measureText",
            field: label,
            fontSize: labelSize,
            as: "_labelWidth",
        });
    }
    transforms.push({
        type: "collect",
        sort: {
            field: tieBreaker
                ? ["_start", "_end", tieBreaker]
                : ["_start", "_end"],
        },
    });
    if (label) {
        // Keep the previous lanes during zoom. A pan at constant scale
        // changes neither the projected width nor the label anchor.
        transforms.push({
            type: "formula",
            expr: `datum._end + (datum._labelWidth + ${2 * gap}) * bpPerPixel`,
            as: "_occupiedEnd",
            debounce: 120,
        });
    }
    transforms.push({
        type: "pileup",
        start: "_start",
        end: label ? "_occupiedEnd" : "_end",
        spacing: 0,
        as: "_lane",
    });
    return transforms;
}

/** @param {string} label @returns {UnitSpec} */
function labels(label) {
    return {
        name: "labels",
        mark: {
            type: "text",
            size: labelSize,
            align: "left",
            baseline: "middle",
            dx: gap,
            clip: true,
        },
        encoding: {
            x: { field: "_end", type: "locus", band: 0 },
            text: { field: label },
        },
    };
}
