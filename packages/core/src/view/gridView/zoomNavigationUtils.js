import RotatedView from "../rotatedView.js";
import { VISIT_SKIP } from "../view.js";
import LayerView from "../layerView.js";
import UnitView from "../unitView.js";
import { isFacetSpec } from "../viewSpecGuards.js";

/**
 * @typedef {import("../view.js").default} View
 */

/**
 * @param {View} view
 * @param {import("../layout/point.js").default} point
 * @param {import("../layout/rectangle.js").default} [coords]
 */
export function getZoomInteractionTarget(view, point, coords) {
    if (isFacetSpec(view.spec)) {
        const facet = /** @type {import("../facetView.js").default} */ (view);
        const facetCoords = facet.getZoomCoords(point);
        return facetCoords
            ? { view: facet.child, coords: facetCoords }
            : undefined;
    } else if (
        view instanceof UnitView ||
        view instanceof LayerView ||
        view instanceof RotatedView
    ) {
        return { view, coords };
    }
}

/**
 * Finds all zoomable positional resolutions in a subtree.
 *
 * @param {View} view
 * @param {import("../layout/point.js").default} [point]
 * @returns {Record<import("../../spec/channel.js").PrimaryPositionalChannel, Set<import("../../scales/scaleResolution.js").default>>}
 */
export function getZoomableResolutions(view, point) {
    /** @type {Record<import("../../spec/channel.js").PrimaryPositionalChannel, Set<import("../../scales/scaleResolution.js").default>>} */
    const resolutions = {
        x: new Set(),
        y: new Set(),
    };

    if (point && view instanceof UnitView && view.navigationEdge) {
        // Nodes are in physical order, even when the channels are reversed.
        const axis = view.neighborScales.has("x") ? "x" : "y";
        const p = view.layoutCoords.normalizePoint(point.x, point.y);
        const side = axis === "x" ? p.y : p.x;
        const node = view.navigationEdge.nodes[side < 0.5 ? 0 : 1];
        resolutions[axis].add(node.resolution);
        return resolutions;
    }

    // Find all resolutions (scales) that are candidates for zooming
    view.visit((v) => {
        // Local x is the same resolution as the wrapper's physical y.
        if (v instanceof RotatedView) {
            const aligned = v.getScaleResolution("y");
            if (aligned?.isZoomable()) resolutions.y.add(aligned);
            return VISIT_SKIP;
        }
        for (const [channel, resolutionSet] of Object.entries(resolutions)) {
            const resolution = v.getScaleResolution(channel);
            if (resolution && resolution.isZoomable()) {
                resolutionSet.add(resolution);
            }
        }
    });

    return resolutions;
}

/**
 * Returns the keyboard zoom target when exactly one zoomable x-resolution is
 * present in the hierarchy and it is resolved to the root view.
 *
 * @param {View} viewRoot
 */
export function getKeyboardZoomTarget(viewRoot) {
    const xResolutions = getZoomableResolutions(viewRoot).x;
    if (xResolutions.size !== 1) {
        return;
    } else {
        const target = xResolutions.values().next().value;
        const rootXResolution = viewRoot.getScaleResolution("x");

        if (!rootXResolution || rootXResolution !== target) {
            return;
        } else {
            return target;
        }
    }
}
