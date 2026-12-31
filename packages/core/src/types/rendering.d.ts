import { LocSize } from "../view/layout/flexLayout.js";
import Rectangle from "../view/layout/rectangle.js";
import ViewRenderingContext from "../view/renderingContext/viewRenderingContext.js";
import PlacementSource from "../view/layout/placementSource.js";

/**
 * Describes the location of a sample facet. Left is the primary pos, right is for
 * transitioning between two sets of samples.
 */
export interface SampleFacetRenderingOptions {
    /**
     * Location and height. Use unit scale by default; when `pixelToUnit` is
     * provided, interpret values as pixels and scale them.
     */
    locSize: LocSize;

    /**
     * Multiply pixel-based locSize values to unit scale.
     */
    pixelToUnit: number;
}

export interface PlacementRenderingOptions {
    source: PlacementSource;
    index?: number;
    topologyRevision?: number;
    clipToPlacement?: "x" | "y" | "xy";
}

export interface RenderingOptions {
    /** Available outer edges for a nested grid's decorations only. */
    outerMargin?: import("../view/layout/padding.js").default;

    /** @internal Geometry already accounts for stroke alignment on the pixel grid. */
    skipPixelOffset?: boolean;

    /** Physical placement of a locally horizontal unit/layer subtree. */
    rotationFrame?: Rectangle;

    /**
     * Which facet to render (if faceting is being used)
     */
    facetId?: any;

    /**
     * If rendering facets, this is the first facet. Allows for
     * cleanup, etc.
     */
    firstFacet?: boolean;

    sampleFacetRenderingOptions?: SampleFacetRenderingOptions;

    /** Generic repeated placement information shared by all backends. */
    placement?: PlacementRenderingOptions;

    /**
     * Convenience shorthand for clipping rendering to the given rectangle in
     * both directions. Core rendering internals normalize this to `clip`.
     *
     * Mainly intended for existing callers that need ordinary rectangular
     * clipping.
     */
    clipRect?: Rectangle;

    /**
     * Clip rendering using the given rectangle and direction flags. Prefer this
     * option when clipping should apply only horizontally or vertically.
     */
    clip?: ClipOptions;

    /** @internal Per-draw conditional order pass selected by a renderer. */
    orderPass?: "all" | "matching" | "nonmatching";

    /** @internal Whether this is the second visual order partition. */
    secondOrderPass?: boolean;
}

export interface ClipOptions {
    rect: Rectangle;
    clipX: boolean;
    clipY: boolean;
    /** Original clips, so screen motion can intersect their presented bounds. */
    intersection?: readonly [ClipOptions, ClipOptions];
}

/**
 * Options that affect the whole rendering pass.
 */
export interface GlobalRenderingOptions {
    /**
     * Replace colors with unique ids for picking.
     * Views that haven't enabled picking can be skipped.
     */
    picking?: boolean;

    /** @internal SVG groups apply view opacity after selective rasterization. */
    applyViewOpacity?: boolean;
}

/**
 * Method signature for View.arrange(). Reduces the amount of JSDoc needed.
 */
export type ArrangeMethod = (
    context: ViewRenderingContext,
    coords: Rectangle,
    options?: RenderingOptions
) => void;
