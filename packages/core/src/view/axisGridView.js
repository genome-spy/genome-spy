import {
    resolveMinorTicks,
    tickEncoder,
    tickFilter,
} from "./axisTickEncoding.js";
import LayerView from "./layerView.js";
import { orient2channel } from "./axisView.js";
import { markViewAsChrome, markViewAsNonAddressable } from "./viewSelectors.js";

/**
 * @typedef {import("../spec/channel.js").PrimaryPositionalChannel} PositionalChannel
 * @typedef {import("../spec/view.js").GeometricDimension} GeometricDimension
 */

/**
 * An internal view that renders an axis grid.
 *
 * @typedef {import("./view.js").default} View
 * @typedef {import("../spec/axis.js").Axis} Axis
 * @typedef {import("../spec/axis.js").GenomeAxis} GenomeAxis
 */
export default class AxisGridView extends LayerView {
    /**
     * @param {Axis} axisProps
     * @param {import("../scales/axisResolution.js").default} resolution
     * @param {import("./containerView.js").default} layoutParent
     * @param {import("./view.js").default} [dataParent]
     */
    constructor(
        axisProps,
        resolution,
        layoutParent,
        dataParent = layoutParent
    ) {
        super(
            createAxisGrid(
                resolveMinorTicks(axisProps, resolution.scaleResolution),
                resolution.scaleResolution.type
            ),
            layoutParent.context,
            layoutParent,
            dataParent,
            `axisGrid_${axisProps.orient}`
        );

        this.axisProps = axisProps;

        markViewAsNonAddressable(this, { skipSubtree: true });
        markViewAsChrome(this, { skipSubtree: true });
    }

    getOrient() {
        return this.axisProps.orient;
    }

    isPickingSupported() {
        return false;
    }
}

/**
 * @param {Axis} axisProps
 * @param {string} type
 * @returns {import("../spec/view.js").UnitSpec}
 */
function createRegularAxisGrid(axisProps, type) {
    const ap = axisProps;
    const channel = orient2channel(ap.orient);

    const encode = tickEncoder(ap.minorGrid);

    return {
        name: "grid_lines",
        transform:
            ap.minorGrid || ap.minorTicks
                ? tickFilter(ap.grid, ap.minorGrid)
                : undefined,
        data: {
            lazy: {
                type: "axisTicks",
                channel,
                axis: axisProps,
            },
        },
        mark: {
            type: "rule",
            strokeDash: ap.gridDash,
            strokeCap: ap.gridCap,
        },
        encoding: {
            [channel]: { field: "value", type },
            color: encode(ap.gridColor, ap.minorGridColor),
            size: encode(ap.gridWidth, ap.minorGridWidth),
            opacity: encode(
                ap.gridOpacity,
                ap.minorGridOpacity ?? ap.gridOpacity / 2
            ),
        },
    };
}

/**
 * @param {import("../spec/axis.js").GenomeAxis} axisProps
 * @param {string} type
 * @returns {import("../spec/view.js").UnitSpec}
 */
function createChromAxisGrid(axisProps, type) {
    const ap = axisProps;
    const channel = orient2channel(ap.orient);

    return {
        name: "chromosome_lines",
        data: {
            lazy: {
                type: "axisGenome",
                channel,
            },
        },
        mark: {
            type: "rule",
            strokeDash: ap.chromGridDash,
            strokeCap: ap.chromGridCap,
            color: ap.chromGridColor,
            size: ap.chromGridWidth,
            opacity: ap.chromGridOpacity,
        },
        encoding: {
            // TODO: { chrom: "name", type: "locus" } // without pos = pos is 0
            [channel]: {
                field: "continuousStart",
                type,
                band: 0,
            },
        },
    };
}

/**
 * @param {import("../spec/axis.js").GenomeAxis} axisProps
 * @param {string} type
 * @returns {import("../spec/view.js").UnitSpec}
 */
function createChromAxisFill(axisProps, type) {
    const ap = axisProps;
    const channel = orient2channel(ap.orient);

    return {
        name: "chromosome_fill",
        data: {
            lazy: {
                type: "axisGenome",
                channel,
            },
        },
        mark: {
            type: "rect",
        },
        encoding: {
            // TODO: { chrom: "name", type: "locus" } // without pos = pos is 0
            [channel]: {
                field: "continuousStart",
                type,
                band: 0,
            },
            [channel + "2"]: {
                field: "continuousEnd",
                band: 0,
            },
            fill: {
                field: "odd",
                type: "nominal",
                scale: {
                    domain: [false, true],
                    range: [
                        ap.chromGridFillEven ?? "white",
                        ap.chromGridFillOdd ?? "white",
                    ],
                },
            },
            // Could be replaced with filter transform...
            opacity: {
                field: "odd",
                type: "nominal",
                scale: {
                    type: "ordinal",
                    domain: [false, true],
                    range: [
                        ap.chromGridFillEven ? 1 : 0,
                        ap.chromGridFillOdd ? 1 : 0,
                    ],
                },
            },
        },
    };
}

/**
 * @param {GenomeAxis} ap
 * @param {string} type
 * @returns {import("../spec/view.js").LayerSpec}
 */
function createAxisGrid(ap, type) {
    /**
     * @type {(import("../spec/view.js").UnitSpec | import("../spec/view.js").LayerSpec)[]}
     */
    const layers = [];

    if (ap.chromGrid && (ap.chromGridFillOdd || ap.chromGridFillEven)) {
        layers.push(createChromAxisFill(ap, type));
    }

    if (ap.chromGrid && ap.chromGridOpacity > 0) {
        layers.push(createChromAxisGrid(ap, type));
    }

    if ((ap.grid && ap.gridOpacity > 0) || ap.minorGrid) {
        layers.push(createRegularAxisGrid(ap, type));
    }

    return {
        name: "grid_layers",
        resolve: {
            scale: {
                [orient2channel(ap.orient)]: "forced",
                fill: "independent",
                opacity: "independent",
            },
        },
        domainInert: true,
        layer: layers,
    };
}
