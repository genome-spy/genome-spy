import { getLargestSize } from "../layout/flexLayout.js";
import Padding from "../layout/padding.js";

const LEGEND_ZINDEX = 1;

export const INSIDE_LEGEND_ORIENTS = new Set(
    /** @type {import("../../spec/legend.js").LegendOrient[]} */ ([
        "top-left",
        "top-right",
        "bottom-left",
        "bottom-right",
    ])
);

/**
 * Returns the horizontal or vertical space reserved by an outside axis.
 * Inside axes are drawn over the plot and therefore reserve no external space.
 *
 * @param {import("../axisView.js").default | undefined} axisView
 * @returns {number}
 */
export function getExternalAxisOverhang(axisView) {
    if (!axisView || axisView.axisProps.placement === "inside") {
        return 0;
    }

    return Math.max(
        axisView.getPerpendicularSize() + (axisView.axisProps.offset ?? 0),
        0
    );
}

/**
 * @param {import("./gridChildLegends.js").GridChildLegends} legends
 * @param {import("../../spec/legend.js").LegendOrient} orient
 */
export function getLegendOverhang(legends, orient) {
    const region = legends[orient];
    return region?.isActive()
        ? region.getPerpendicularSize() + region.getOffset()
        : 0;
}

/**
 * @param {import("../layout/flexLayout.js").SizeDef} height
 * @param {import("./gridChildLegends.js").GridChildLegends} legends
 */
export function fitSideLegendHeight(height, legends) {
    const minHeight = Math.max(
        legends.left?.getHeight() ?? 0,
        legends.right?.getHeight() ?? 0
    );
    return minHeight > 0 ? getLargestSize([height, { px: minHeight }]) : height;
}

/**
 * @param {Partial<Record<import("../../spec/axis.js").AxisOrient, import("../axisView.js").default>>} axes
 * @param {import("./gridChildLegends.js").GridChildLegends} legends
 */
export function getGuideOverhang(axes, legends) {
    const getSize = (
        /** @type {import("../../spec/axis.js").AxisOrient} */ orient
    ) =>
        getExternalAxisOverhang(axes[orient]) +
        getLegendOverhang(legends, orient);

    return new Padding(
        getSize("top"),
        getSize("right"),
        getSize("bottom"),
        getSize("left")
    );
}

/**
 * Based on Vega's start/middle/end legend region anchoring:
 * https://github.com/vega/vega/blob/master/packages/vega-view-transforms/src/layout/legend.js
 *
 * @param {import("../../spec/legend.js").LegendRegionAnchor} anchor
 */
export function getLegendAnchorFactor(anchor) {
    if (anchor == "start") {
        return 0;
    } else if (anchor == "middle") {
        return 0.5;
    } else if (anchor == "end") {
        return 1;
    } else {
        throw new Error(`Invalid legend region anchor: ${anchor}`);
    }
}

/**
 * @param {import("../layout/rectangle.js").default} coords
 * @param {import("../../spec/legend.js").LegendOrient} orient
 * @param {{
 *     getPerpendicularSize: () => number,
 *     getOffset: () => number,
 *     getAnchor?: () => import("../../spec/legend.js").LegendRegionAnchor,
 *     getParallelSize?: () => number | undefined,
 *     getWidth?: () => number,
 *     getHeight?: () => number
 * }} legendView
 * @param {number} [axisOffset]
 */
export function translateLegendCoords(
    coords,
    orient,
    legendView,
    axisOffset = 0
) {
    const ps = legendView.getPerpendicularSize();
    const offset = legendView.getOffset();
    const horizontalEdge = orient == "top" || orient == "bottom";
    const availableParallelSize = horizontalEdge ? coords.width : coords.height;
    const preferredParallelSize = legendView.getParallelSize?.();
    const parallelSize = preferredParallelSize ?? availableParallelSize;
    const anchor = legendView.getAnchor?.() ?? "start";
    const parallelOffset =
        getLegendAnchorFactor(anchor) * (availableParallelSize - parallelSize);
    if (horizontalEdge) {
        const y =
            orient == "bottom"
                ? coords.height + axisOffset + offset
                : -ps - axisOffset - offset;
        return coords
            .translate(parallelOffset, y)
            .modify({ width: parallelSize, height: ps });
    } else if (orient === "left" || orient === "right") {
        const x =
            orient == "right"
                ? coords.width + axisOffset + offset
                : -ps - axisOffset - offset;
        return coords
            .translate(x, parallelOffset)
            .modify({ width: ps, height: parallelSize });
    } else if (INSIDE_LEGEND_ORIENTS.has(orient)) {
        const cornerWidth = legendView.getWidth?.() ?? ps;
        const cornerHeight =
            legendView.getHeight?.() ??
            preferredParallelSize ??
            coords.height - 2 * offset;
        const x = orient.endsWith("right")
            ? coords.width - cornerWidth - axisOffset - offset
            : axisOffset + offset;
        const y = orient.startsWith("bottom")
            ? coords.height - cornerHeight - offset
            : offset;
        return coords
            .translate(x, y)
            .modify({ width: cornerWidth, height: cornerHeight });
    } else {
        throw new Error(`Invalid legend orientation: ${orient}`);
    }
}

/**
 * @param {import("./gridChildLegends.js").GridChildLegends} legends
 * @param {Partial<Record<import("../../spec/axis.js").AxisOrient, import("../axisView.js").default>>} axes
 * @param {import("../layout/rectangle.js").default} viewportCoords
 * @param {import("../renderingContext/viewRenderingContext.js").default} context
 * @param {import("../../types/rendering.js").RenderingOptions} options
 * @param {(zindex: number, order: number, callback: () => void) => void} queueDecoration
 * @param {number} order
 * @param {boolean} [fitSideLegends]
 */
export function arrangeLocalLegends(
    legends,
    axes,
    viewportCoords,
    context,
    options,
    queueDecoration,
    order,
    fitSideLegends
) {
    for (const legendView of Object.values(legends)) {
        if (!legendView.isActive()) {
            continue;
        }

        const { orient } = legendView;
        const offset = getExternalAxisOverhang(
            axes[
                /** @type {import("../../spec/axis.js").AxisOrient} */ (orient)
            ]
        );

        let coords = viewportCoords;
        if (fitSideLegends && (orient === "left" || orient === "right")) {
            const height = legendView.getHeight();
            if (height > coords.height) coords = coords.modify({ height });
        }
        const legendCoords = translateLegendCoords(
            coords,
            orient,
            legendView,
            offset
        );
        queueDecoration(LEGEND_ZINDEX, order, () =>
            legendView.arrange(context, legendCoords, options)
        );
    }
}
