import { primaryPositionalChannels } from "../../encoder/channels.js";
import ScaleResolution from "../../scales/scaleResolution.js";
import {
    FlexDimensions,
    addPxToSizeDef,
    getLargestSize,
    getSizeDefMaxPx,
    getSizeDefMinPx,
    placeFlexItems,
    resolveItemSizes,
    parseSizeDef,
    sumSizeDefs,
} from "../layout/flexLayout.js";
import Grid from "../layout/grid.js";
import { measure, refreshMeasurements } from "../layout/measure.js";
import {
    getCachedOrCall,
    invalidatePrefix,
} from "../../utils/propertyCacher.js";
import Padding from "../layout/padding.js";
import Rectangle from "../layout/rectangle.js";
import AxisGridView from "../axisGridView.js";
import AxisView, { axisDefaults, CHANNEL_ORIENTS } from "../axisView.js";
import ContainerView from "../containerView.js";
import ViewError from "../viewError.js";
import { visitNonChromeViews } from "../viewSelectors.js";
import { VISIT_SKIP } from "../visit.js";
import {
    propagateInteraction,
    propagateInteractionSurface,
} from "../interactionRouting.js";
import RotatedView, { localTrackChannel } from "../rotatedView.js";
import UnitView from "../unitView.js";
import { interactionToZoom } from "../zoom.js";
import GridChild from "./gridChild.js";
import {
    createGridArrangement,
    queueGridChild,
    DECORATION_ORDER,
    defaultAxisZindex,
    translateAxisCoords,
    getOuterAxes,
} from "./gridChildArrangement.js";
export { translateAxisCoords } from "./gridChildArrangement.js";
import KeyboardZoomController from "./keyboardZoomController.js";
import {
    arrangeLocalLegends,
    fitSideLegendHeight,
    getGuideOverhang,
} from "./legendLayout.js";
import {
    createLegendViews,
    disposeLegendViews,
    prepareLegendLayoutSize,
} from "./gridChildLegends.js";
import {
    findLegendCollectionDeclaration,
    getLegendResolutionOwners,
} from "./legendCollection.js";
import SeparatorView from "./separatorView.js";
import {
    getZoomableResolutions,
    getZoomInteractionTarget,
} from "./zoomNavigationUtils.js";
import { moveArrayItem, shallowArrayEquals } from "../../utils/arrayUtils.js";
import {
    isAnyConcatSpec,
    isContentViewport,
    isHConcatSpec,
    isVConcatSpec,
} from "../viewSpecGuards.js";
import {
    combineClipOptions,
    createClipOptions,
    normalizeClipOptions,
} from "../renderingContext/clipOptions.js";
import { isRulerParameter } from "../../paramRuntime/paramUtils.js";
import { createConfiguredRulerOverlayView } from "./rulerOverlay.js";
import { createSelectionRectOverlay } from "./selectionRect.js";
import { IntervalSelectionController } from "./intervalSelectionController.js";
import { resolveOverlayExtent } from "./overlayExtent.js";
import { getScaleProjectionCoords } from "../scaleProjection.js";
import { mergeConfigScopes } from "../../config/mergeConfig.js";
import { isInChromeSubtree } from "../viewChrome.js";
import { clearLegendSelectionsOnBackgroundClick } from "../legend/legendBinding.js";
import {
    asSelectionConfig,
    createIntervalSelection,
    isIntervalSelection,
    isIntervalSelectionConfig,
} from "../../selection/selection.js";

const MAX_CONSTRAINT_LAYOUT_PASSES = 10;

/**
 * Nested placements can differ by half a physical pixel after snapping.
 * @param {Rectangle} a
 * @param {Rectangle} b
 * @param {"x" | "y"} channel
 * @param {string} source
 */
function checkAlignment(a, b, channel, source) {
    const size = channel === "x" ? "width" : "height";
    const tolerance = 0.5 / (globalThis.devicePixelRatio ?? 1);
    if (
        Math.abs(a[channel] - b[channel]) > tolerance ||
        Math.abs(a[size] - b[size]) > tolerance
    ) {
        throw new Error(`${source} requires aligned plots along ${channel}.`);
    }
}

/**
 * Returns the part of an allocated flex slot that fits in the layout extent.
 * Flex minimums may otherwise report more room than a constrained canvas has.
 *
 * @param {import("../layout/flexLayout.js").LocSize} locSize
 * @param {number} extent
 * @param {number} [size]
 */
function getVisibleSlotSize(locSize, extent, size = locSize.size) {
    return Math.max(0, Math.min(size, extent - locSize.location));
}

/**
 * Treat an explicit concat/grid size as preferred available space while still
 * letting fixed children and guide chrome establish a larger minimum. This
 * mirrors flexbox behavior more closely than treating the explicit size as a
 * hard clipping bound.
 *
 * @param {import("../layout/flexLayout.js").SizeDef} preferred
 * @param {import("../layout/flexLayout.js").SizeDef} content
 * @returns {import("../layout/flexLayout.js").SizeDef}
 */
function combinePreferredAndContentSize(preferred, content) {
    const preferredGrow = preferred.grow ?? 0;
    const preferredPx = preferred.px ?? 0;
    const minPx = Math.max(
        getSizeDefMinPx(preferred),
        getSizeDefMinPx(content)
    );

    if (!preferredGrow) {
        return { px: Math.max(preferredPx, minPx), grow: 0 };
    }

    /** @type {import("../layout/flexLayout.js").SizeDef} */
    const size = {
        px: Math.max(preferredPx, content.px ?? 0),
        grow: preferredGrow,
    };

    if (minPx > (size.px ?? 0)) {
        size.minPx = minPx;
    }

    const preferredMaxPx = getSizeDefMaxPx(preferred);
    if (preferredMaxPx !== undefined && preferredMaxPx >= minPx) {
        size.maxPx = preferredMaxPx;
    }

    return size;
}

/**
 * Modeled after: https://vega.github.io/vega/docs/layout/
 *
 * This should take care of the following:
 * - Composition: [hv]concat / facet / repeat
 * - Views
 * - Axes
 * - Grid lines
 * - View background
 * - View titles
 * - Facet (column / row) titles
 * - Header / footer
 * - Zoom / pan
 * - Scrollable viewports (with scrollbars)
 * - And later on, brushing, legend(?)
 *
 * @template {import("../../spec/view.js").GridSpec} [TSpec=import("../../spec/view.js").GridSpec]
 * @extends {ContainerView<TSpec>}
 */
export default class GridView extends ContainerView {
    /**
     * Users guide:
     * - GridView owns GridChild instances and manages decorations and shared axes.
     * - Use ConcatView helpers for dynamic insertion/removal so dataflow and axes
     *   lifecycle stays consistent.
     */

    /**
     * @typedef {"row" | "column"} Direction
     * @typedef {"horizontal" | "vertical"} ScrollDirection
     *
     * @typedef {import("../view.js").default} View
     */

    /** */
    #columns = Infinity;

    /** @type {number} */
    #spacing;

    /**
     * @type { GridChild[] }
     */
    #children = [];

    /**
     * Note: shared axes are not included in #children because we have to handle
     * toggleable view visibilities. For example, if the bottom view is suddenly hidden,
     * the axis should be shown in the view that takes its place as the new bottom view.
     *
     * @type { Partial<Record<import("../../spec/channel.js").PrimaryPositionalChannel, AxisView>> } }
     */
    #sharedAxes = {};

    /** @type {AxisGridView | undefined} */
    #containerGrid;

    get containerGridChannel() {
        const channel = this.#getConcatSharedChannel();
        const axis = channel && this.#sharedAxes[channel];
        return axis?.axisProps.gridExtent === "container" ? channel : undefined;
    }

    /** A member can change the extent directly or select another axis style. */
    get gridOwnerChanged() {
        const channel = this.#getConcatSharedChannel();
        if (!channel) return false;
        const axis = this.resolutions.axis[channel];
        const props = axis?.getAxisProps();
        const extent =
            props && (props.gridExtent ?? axisDefaults(axis, props).gridExtent);
        return (extent === "container") !== !!this.containerGridChannel;
    }

    /** @type {import("./gridChildLegends.js").GridChildLegends} */
    #sharedLegends = {};

    /** @type {((legend: import("../legendView.js").default, owner: View) => boolean) | undefined} */
    #legendFilter;

    #childSerial = 0;

    /** @type {Partial<Record<"horizontal" | "vertical", SeparatorView>>} */
    #separatorViews = {};

    /** @type {KeyboardZoomController | null} */
    #keyboardZoomController = null;

    /** @type {() => boolean} */
    #cancelActivePan = () => false;

    /** @type {{ overlay: import("./generatedChromeOverlay.js").GeneratedChromeOverlay, order: number, channel: import("../../spec/channel.js").PrimaryPositionalChannel, controller?: IntervalSelectionController }[]} */
    #containerOverlays = [];

    /**
     *
     * @param {TSpec} spec
     * @param {import("../../types/viewContext.js").default} context
     * @param {ContainerView} layoutParent
     * @param {View} dataParent
     * @param {string} name
     * @param {number} columns
     * @param {import("../view.js").ViewOptions} [options]
     */
    constructor(
        spec,
        context,
        layoutParent,
        dataParent,
        name,
        columns,
        options
    ) {
        super(spec, context, layoutParent, dataParent, name, options);
        this.spec = spec;

        // Generated grids implement other layouts and own their gaps.
        const concat =
            isAnyConcatSpec(spec) &&
            !this.options.surroundSide &&
            !this.options.rotatedRoot &&
            !isInChromeSubtree(this)
                ? spec
                : undefined;
        const defaults = concat
            ? this.getConfigScopes().map((scope) => scope.concat)
            : [];
        /** @type {import("../../spec/view.js").ConcatConfig} */
        const layout = mergeConfigScopes([
            ...defaults,
            { spacing: spec.spacing, separator: concat?.separator },
        ]);
        this.#spacing = layout.spacing ?? 10;
        this.#columns = columns;

        if (concat && layout.separator) {
            for (const direction of getSeparatorDirections(concat)) {
                this.#separatorViews[direction] = new SeparatorView({
                    direction,
                    props: layout.separator === true ? {} : layout.separator,
                    context: this.context,
                    layoutParent: this,
                    dataParent: this,
                    getName: (prefix) => this.getNextAutoName(prefix),
                });
            }
        }

        if (!this.layoutParent) {
            this.#keyboardZoomController = new KeyboardZoomController({
                context: this.context,
                viewRoot: this,
            });
        }
    }

    /**
     * @param {View} view
     */
    appendChild(view) {
        this.appendChildView(view);
    }

    /**
     * Appends a child view without initializing dataflow or axes.
     * Intended for ConcatView when building the initial hierarchy.
     *
     * @param {View} view
     * @returns {GridChild}
     */
    appendChildView(view) {
        return this.insertChildViewAt(view, this.#children.length);
    }

    /**
     * Inserts a child view without initializing dataflow or axes.
     * Callers should create axes, initialize subtree data, and request layout.
     *
     * @param {View} view
     * @param {number} index
     * @returns {GridChild}
     */
    insertChildViewAt(view, index) {
        view.layoutParent ??= this;
        const gridChild = new GridChild(view, this, this.#childSerial);
        this.#childSerial++;
        this.#children.splice(index, 0, gridChild);
        return gridChild;
    }

    /**
     * Removes a child by instance and disposes its subtree.
     * Callers should sync shared axes and request layout.
     *
     * @param {View} view
     */
    removeChildView(view) {
        const index = this.#children.findIndex(
            (gridChild) => gridChild.view === view
        );
        if (index < 0) {
            throw new Error("Not my child view!");
        }
        this.removeChildAt(index);
    }

    /**
     * Removes a child by index and disposes its subtree.
     * Callers should sync shared axes and request layout.
     *
     * @param {number} index
     */
    removeChildAt(index) {
        const gridChild = this.#children[index];
        if (!gridChild) {
            throw new Error("Child index out of range!");
        }
        this.#disposeGridChild(gridChild);
        this.#children.splice(index, 1);
    }

    /**
     * Moves a child within the grid without disposing it.
     *
     * @param {number} fromIndex
     * @param {number} index Destination index after temporarily removing the child.
     */
    moveChildAt(fromIndex, index) {
        moveArrayItem(this.#children, fromIndex, index);
    }

    get visibleChildren() {
        return this.#children.filter((gridChild) =>
            gridChild.view.isConfiguredVisible()
        );
    }

    get layoutGrid() {
        return new Grid(this.visibleChildren.length, this.#columns ?? Infinity);
    }

    /**
     * @param {View[]} views
     */
    setChildren(views) {
        if (this.#children.length) {
            ScaleResolution.batchMemberRemovals(this.context, () => {
                for (const gridChild of this.#children) {
                    this.#disposeGridChild(gridChild);
                }
                this.#children = [];
            });
        }
        for (const view of views) {
            this.appendChild(view);
        }
    }

    /**
     * @param {GridChild} gridChild
     */
    #disposeGridChild(gridChild) {
        gridChild.view.assertCanDisposeSubtree();
        gridChild.dispose();
        for (const view of gridChild.getChildren()) {
            view.disposeSubtree();
        }
    }

    /**
     * Read-only view to children
     */
    get children() {
        return this.#children.map((gridChild) => gridChild.view);
    }

    get childCount() {
        return this.#children.length;
    }

    /**
     * Returns the annotation layer owned by this container, if any.
     *
     * @returns {import("../layerView.js").default | undefined}
     */
    getAnnotationLayer() {
        return undefined;
    }

    get view() {
        return this;
    }

    get captureInteractions() {
        return true;
    }

    /**
     * Preserve nearest parameter ownership when a nested view shadows a
     * container-owned interval selection.
     *
     * @param {string} name
     * @param {import("../layout/point.js").default} point
     */
    ownsInteraction(name, point) {
        const pointedChild = this.findPointedChild(point);
        if (!pointedChild) {
            return true;
        }

        if (
            pointedChild.view instanceof GridView &&
            !pointedChild.view.ownsInteraction(name, point)
        ) {
            return false;
        }

        // The wrapper and its single local plot share a hit surface. A
        // local parameter can shadow a capturing container brush too.
        const plot =
            pointedChild.view instanceof RotatedView
                ? pointedChild.view.grid.children[0]
                : pointedChild.view;
        for (const owner of plot.getDataAncestors()) {
            if (owner === this) {
                return true;
            }
            if (owner.paramRuntime.paramConfigs.has(name)) {
                return false;
            }
        }

        return true;
    }

    getInteractionCoords() {
        const channel = this.#getConcatSharedChannel();
        if (!channel) return;
        if (this.options.alignedChannel === channel) {
            return this.getTrackPlotGeometry(channel, true)?.viewport;
        }
        return getCrossTrackBounds(
            this.visibleChildren,
            this.#sharedAxes,
            channel,
            true
        );
    }

    /** @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel */
    getProjectionCoords(channel) {
        const coords = this.getTrackPlotGeometry(
            channel,
            true
        )?.content.snapshot();
        if (!coords) {
            throw new Error(
                `Cannot project a container interval on an empty ${channel} grid.`
            );
        }
        return coords;
    }

    /** @returns {Generator<GridChild>} */
    *#visiblePlots() {
        for (const child of this.#children) {
            if (!child.view.isConfiguredVisible()) continue;
            if (child.view instanceof GridView)
                yield* child.view.#visiblePlots();
            else yield child;
        }
    }

    /**
     * Returns the plotting placements of visible track children. These
     * placements intentionally exclude this grid's guides and any nested
     * container annotations.
     *
     * @returns {{ content: Rectangle, viewport: Rectangle, views: UnitView[] }[]}
     */
    getTrackPlotPlacements() {
        /** @type {{ content: Rectangle, viewport: Rectangle, views: UnitView[] }[]} */
        const placements = [];

        for (const gridChild of this.#visiblePlots()) {
            /** @type {UnitView[]} */
            const trackViews = [];
            gridChild.view.visit((view) => {
                if (!view.isConfiguredVisible()) {
                    return VISIT_SKIP;
                }
                if (view instanceof UnitView && !isInChromeSubtree(view)) {
                    trackViews.push(view);
                }
            });

            if (trackViews.length === 0) {
                continue;
            }

            placements.push({
                content: gridChild.plotCoords,
                viewport: gridChild.coords,
                views: trackViews,
            });
        }

        return placements;
    }

    /**
     * Returns the shared plotting bounds used by container overlays and
     * interactions.
     *
     * @param {import("../../spec/channel.js").PrimaryPositionalChannel} [channel]
     * @param {boolean} [presented] Use screen coordinates for aligned tracks.
     * @returns {{ content: Rectangle, viewport: Rectangle } | undefined}
     */
    getTrackPlotGeometry(channel, presented = false) {
        if (channel && this.options.alignedChannel === channel) {
            const anchor = this.getAlignmentAnchor(channel);
            if (!anchor) return;
            const bounds = getCrossTrackBounds(
                this.visibleChildren,
                this.#sharedAxes,
                channel,
                presented
            );
            if (!bounds) return;
            const alignment = anchor.getAlignmentCoords(channel);
            const interval = presented ? alignment.presented() : alignment;
            const dimension = channel === "x" ? "width" : "height";
            const coords = bounds.modify({
                [channel]: interval[channel],
                [dimension]: interval[dimension],
            });
            return { content: coords, viewport: coords };
        }
        return getCachedOrCall(this, "trackPlotGeometry/" + channel, () => {
            const placements = this.getTrackPlotPlacements().filter(
                ({ content, viewport }) =>
                    content.width > 0 &&
                    content.height > 0 &&
                    viewport.width > 0 &&
                    viewport.height > 0
            );
            if (placements.length === 0) {
                return undefined;
            }

            if (channel) {
                const resolution = this.getScaleResolution(channel);
                const trackViews = new Set(
                    placements.flatMap(({ views }) => views)
                );
                if (
                    !resolution
                        ?.getOrderedMembers()
                        .some(({ view }) => trackViews.has(view))
                ) {
                    throw new Error(
                        `Container annotations require a shared ${channel} scale defined by tracks.`
                    );
                }
                const first = placements[0].content;
                for (const { views, content } of placements) {
                    for (const view of views) {
                        if (
                            view.getScaleResolution(
                                localTrackChannel(view, channel)
                            ) !== resolution
                        ) {
                            throw new Error(
                                `Container annotations require all visible tracks to use the shared ${channel} scale resolution.`
                            );
                        }
                    }

                    checkAlignment(
                        first,
                        content,
                        channel,
                        "Container annotation"
                    );
                }
            }

            const content = Rectangle.unionAll(
                placements.map(({ content }) => content)
            );
            const viewports = placements.map(({ viewport }) => viewport);
            const viewport = channel
                ? getCrossTrackBounds(
                      this.visibleChildren,
                      this.#sharedAxes,
                      channel
                  )
                : Rectangle.unionAll(viewports);
            if (!content || !viewport) {
                return undefined;
            }

            return {
                content,
                viewport,
            };
        });
    }

    /**
     * Restricts which legends this grid and its children physically host.
     * Semantic legend ownership and scale resolution remain unchanged.
     *
     * @param {((legend: import("../legendView.js").default, owner: View) => boolean) | undefined} filter
     */
    setLegendFilter(filter) {
        this.#legendFilter = filter;
    }

    /**
     * Recreates guide and chrome views that depend on the child hierarchy.
     * Shared guides always depend on the whole container. Grid-child guides can
     * be limited to newly inserted children during mutations.
     *
     * @param {{
     *   gridChildren?: GridChild[],
     *   legendOwners?: import("../view.js").default[]
     * }} [options]
     */
    async syncGuideViews(options = {}) {
        const gridChildren = options.gridChildren ?? this.#children;

        await Promise.all([
            this.syncSharedAxes(),
            this.#syncSharedLegends(options.legendOwners),
            this.#syncContainerOverlays(),
        ]);
        await Promise.all(
            gridChildren.map((gridChild) =>
                gridChild.syncGuideViews({ legendFilter: this.#legendFilter })
            )
        );
    }

    /**
     * Recreates only GridView-owned legends.
     */
    async syncLegendViews() {
        await this.#syncSharedLegends(getLegendResolutionOwners(this));
    }

    /**
     * Recreates shared axes based on current axis resolutions.
     *
     * This is used after dynamic child insert/remove to keep shared axes in sync.
     */
    async syncSharedAxes() {
        this.#containerGrid?.disposeSubtree();
        this.#containerGrid = undefined;
        for (const axisView of Object.values(this.#sharedAxes)) {
            axisView.disposeSubtree();
        }
        this.#sharedAxes = {};

        /** @type {Promise<void>[]} */
        const promises = [];

        for (const channel of primaryPositionalChannels) {
            const r = this.resolutions.axis[channel];
            const props = r?.getAxisProps();
            if (!props) continue;

            const axisView = new AxisView(
                { orient: CHANNEL_ORIENTS[channel][0], ...props },
                r,
                this.context,
                this,
                this
            );
            this.#sharedAxes[channel] = axisView;
            const axis = axisView.axisProps;
            if (axis.gridExtent === "container") {
                this.#validateGridTracks(r);
                if (axis.grid || ("chromGrid" in axis && axis.chromGrid)) {
                    this.#containerGrid = new AxisGridView(axis, r, this);
                    promises.push(this.#containerGrid.initializeChildren());
                }
            }
            promises.push(axisView.initializeChildren());
        }

        await Promise.all(promises);
    }

    /** @param {import("../../scales/axisResolution.js").default} resolution */
    #validateGridTracks(resolution) {
        const { channel } = resolution;
        const viewport = channel === "x" ? "viewportWidth" : "viewportHeight";
        visitNonChromeViews(this, (view) => {
            const stack = view instanceof GridView;
            if (
                view.getAxisResolution(channel) !== resolution ||
                view.getScaleResolution(channel) !==
                    resolution.scaleResolution ||
                (stack && view.#getConcatSharedChannel() !== channel) ||
                (stack &&
                    view.getConfiguredOrDefaultResolution(channel, "axis") !==
                        "shared")
            ) {
                throw new Error(
                    `gridExtent "container" requires a shared ${channel} axis through every ${channel === "x" ? "vconcat" : "hconcat"} in the stack.`
                );
            }
            if (view !== this && view.spec[viewport] != null) {
                throw new Error(
                    `gridExtent "container" cannot span tracks with ${viewport}.`
                );
            }
        });
    }

    /**
     * Recreates shared legends based on current legend resolutions.
     *
     * Shared legends are GridView-owned for the same reason as shared axes:
     * their placement is relative to the whole child grid, not any individual
     * GridChild.
     *
     * @param {import("../view.js").default[]} [owners]
     */
    async #syncSharedLegends(owners) {
        disposeLegendViews(this.#sharedLegends);
        this.#sharedLegends = {};
        await createLegendViews(
            this.#sharedLegends,
            owners ?? getLegendResolutionOwners(this),
            this,
            (owner, resolution) =>
                getLegendLayoutHost(owner, resolution.channel) === this,
            this.#legendFilter
        );
    }

    async #syncContainerOverlays() {
        this.#disposeContainerOverlays();

        /** @type {Promise<void>[]} */
        const promises = [];

        for (const [paramName, param] of this.paramRuntime.paramConfigs) {
            if ("select" in param) {
                const select = asSelectionConfig(param.select);
                if (
                    !isIntervalSelectionConfig(select) ||
                    ("bind" in param && param.bind === "legend")
                ) {
                    continue;
                }

                const channels =
                    /** @type {import("../../spec/channel.js").PrimaryPositionalChannel[]} */ (
                        select.encodings ?? ["x"]
                    );
                const channel = this.#getContainerOverlayChannel(
                    channels,
                    select.extent,
                    `Interval selection param "${paramName}"`
                );
                if (!channel) {
                    continue;
                }

                // A brush with push: "outer" shares its ancestor's selection.
                const selection = this.paramRuntime.findValue(paramName);
                if (!selection || !isIntervalSelection(selection)) {
                    this.paramRuntime.setValue(
                        paramName,
                        param.value
                            ? { type: "interval", intervals: param.value }
                            : createIntervalSelection(channels)
                    );
                }

                const overlay = createSelectionRectOverlay({
                    selectionExpression: paramName,
                    channels,
                    brushConfig: select.mark,
                    context: this.context,
                    layoutParent: this,
                    dataParent: this,
                    scaleResolutionSource: this,
                });
                this.#containerOverlays.push({
                    overlay,
                    order: DECORATION_ORDER.selectionRect,
                    channel,
                    controller: new IntervalSelectionController(
                        this,
                        paramName,
                        param,
                        select,
                        this.paramRuntime,
                        overlay.setDragActive
                    ),
                });
                promises.push(overlay.view.initializeChildren());
            } else if (
                isRulerParameter(param) &&
                param.ruler.display !== "none"
            ) {
                const channels = param.ruler.encodings ?? ["x"];
                const channel = this.#getContainerOverlayChannel(
                    channels,
                    param.ruler.extent,
                    `Ruler param "${paramName}"`
                );
                if (!channel) {
                    continue;
                }

                const overlay = createConfiguredRulerOverlayView({
                    paramName,
                    channels,
                    config: param.ruler,
                    scaleResolution: this.getScaleResolution(channel),
                    context: this.context,
                    layoutParent: this,
                    dataParent: this,
                    name: "rulerOverlay" + "_" + paramName,
                    expressionRuntime: this.paramRuntime,
                });
                this.#containerOverlays.push({
                    overlay,
                    order: DECORATION_ORDER.ruler,
                    channel,
                });
                promises.push(overlay.view.initializeChildren());
            }
        }

        await Promise.all(promises);
    }

    /**
     * @param {import("../../spec/channel.js").PrimaryPositionalChannel[]} channels
     * @param {"auto" | "view" | "container" | undefined} extent
     * @param {string} label
     */
    #getContainerOverlayChannel(channels, extent, label) {
        if (channels.length !== 1) {
            return;
        }

        return resolveOverlayExtent({
            extent,
            ownerSpec: this.spec,
            channels,
            isAligned: (channel) => this.#hasAlignedOverlayProjection(channel),
            label,
        }) === "container"
            ? channels[0]
            : undefined;
    }

    /** @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel */
    #hasAlignedOverlayProjection(channel) {
        const ownerResolution = this.getScaleResolution(channel);
        return (
            ownerResolution != null &&
            this.#children.every(
                (gridChild) =>
                    gridChild.view.getScaleResolution(channel) ===
                    ownerResolution
            )
        );
    }

    /**
     * @returns {IterableIterator<View>}
     */
    *[Symbol.iterator]() {
        for (const gridChild of this.#children) {
            yield* gridChild.getChildren();
        }

        for (const { overlay } of this.#containerOverlays) {
            yield overlay.view;
        }

        const annotationLayer = this.getAnnotationLayer();
        if (annotationLayer) {
            yield annotationLayer;
        }

        for (const separatorView of Object.values(this.#separatorViews)) {
            yield separatorView.view;
        }

        for (const axisView of Object.values(this.#sharedAxes)) {
            yield axisView;
        }

        if (this.#containerGrid) yield this.#containerGrid;
        yield* Object.values(this.#sharedLegends);
    }

    /**
     * @param {Direction} direction
     */
    #getSizes(direction) {
        return measure(this, direction, () => {
            const dim = direction == "column" ? "width" : "height";
            const channel = direction === "column" ? "x" : "y";
            const before = channel === "x" ? "left" : "top";
            const after = channel === "x" ? "right" : "bottom";

            /**
             * @param {GridChild} child
             * @returns {import("../layout/flexLayout.js").SizeDef}
             */
            const getPlotSize = (child) => {
                // External overhang lives in separate slots.
                const size = this.alignsChild(child.view, channel)
                    ? child.view.getAlignment(channel).size
                    : addPxToSizeDef(
                          child.view.getViewportSize()[dim],
                          -child.getViewOverhang()[dim]
                      );
                return direction === "row" && child.view.hasAspectRatioPlots()
                    ? fitSideLegendHeight(size, child.legends)
                    : size;
            };

            const visibleChildren = this.visibleChildren;
            return this.layoutGrid[
                direction == "column" ? "colIndices" : "rowIndices"
            ].map((col) => {
                const children = col.map((index) => visibleChildren[index]);
                const insets = { before: 0, after: 0 };
                const totals = { before: 0, after: 0 };

                for (const child of children) {
                    const occupied = child.view.getStructuralOverhang();
                    const alignment = this.alignsChild(child.view, channel)
                        ? child.view.getAlignment(channel)
                        : {
                              before: occupied[before],
                              after: occupied[after],
                          };
                    const overhang = this.getChildOverhangAndPadding(child);
                    insets.before = Math.max(insets.before, alignment.before);
                    insets.after = Math.max(insets.after, alignment.after);
                    totals.before = Math.max(totals.before, overhang[before]);
                    totals.after = Math.max(totals.after, overhang[after]);
                }

                const structural = this.getTrackSizeAndInsets(
                    channel,
                    children,
                    getLargestSize(
                        this.getPlotSizeChildren(direction, children).map(
                            getPlotSize
                        )
                    ),
                    insets
                );
                // Replace measured insets with flex reservations, retaining
                // headroom and corner reuse from getTrackSizeAndInsets().
                // Their growth stays separate from the center's plot weight.
                const reservations = children.map((child) =>
                    child.view.getStructuralSizeDefs(channel)
                );

                return {
                    axisBefore: totals.before - insets.before,
                    axisAfter: totals.after - insets.after,
                    structuralBefore: structural.before,
                    structuralAfter: structural.after,
                    flexBefore: addPxToSizeDef(
                        getLargestSize(reservations.map((size) => size.before)),
                        structural.before - insets.before
                    ),
                    flexAfter: addPxToSizeDef(
                        getLargestSize(reservations.map((size) => size.after)),
                        structural.after - insets.after
                    ),
                    view: structural.size,
                };
            });
        });
    }

    /** @param {View} _view @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel */
    alignsChild(_view, channel) {
        return this.options.alignedChannel === channel;
    }

    /** @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel */
    getAlignmentAnchor(channel) {
        return this.options.alignedChannel === channel
            ? this.visibleChildren[0]?.view
            : undefined;
    }

    /**
     * Returns the plot size and structural space reserved before and after it.
     * @param {import("../../spec/channel.js").PrimaryPositionalChannel} _channel
     * @param {GridChild[]} _children
     * @param {import("../layout/flexLayout.js").SizeDef} size
     * @param {{ before: number, after: number }} insets
     */
    getTrackSizeAndInsets(_channel, _children, size, insets) {
        return { size, ...insets };
    }

    /** @override @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel */
    getAlignment(channel) {
        const anchor = this.getAlignmentAnchor(channel);
        if (!anchor) {
            return super.getAlignment(channel);
        }
        return measure(this, channel, () => {
            const direction = channel === "x" ? "column" : "row";
            const index = this.visibleChildren.findIndex(
                (child) => child.view === anchor
            );
            const track =
                this.layoutGrid.getCellCoords(index)[channel === "x" ? 0 : 1];
            const items = this.getFlexItems(direction);
            const slot = this.getViewSlot(track);
            const before = items.slice(0, slot);
            const after = items.slice(slot + 1);
            if ([...before, ...after].some((size) => size.grow)) {
                const growingTrack = this.#getSizes(direction).findIndex(
                    (size, i) => i !== track && size.view.grow
                );
                const indices =
                    this.layoutGrid[
                        direction === "row" ? "rowIndices" : "colIndices"
                    ][growingTrack];
                const dimension = channel === "x" ? "width" : "height";
                const growingViews = indices
                    .flatMap((index) =>
                        this.visibleChildren[index].view.getDescendants()
                    )
                    .filter(
                        (view) =>
                            !isInChromeSubtree(view) &&
                            view.getSize()[dimension].grow
                    );
                const offender =
                    growingViews.find(
                        (view) => view.spec[dimension] !== undefined
                    ) ?? growingViews.at(-1);
                throw new ViewError(
                    "Nested aligned structural panels require fixed or step sizes.",
                    offender
                ).withSpecLocation(offender.spec, [dimension]);
            }
            const chrome = this.getGridOverhang();
            return {
                size: items[slot],
                before:
                    before.reduce(
                        (sum, size) => sum + getSizeDefMinPx(size),
                        0
                    ) - chrome[channel === "x" ? "left" : "top"],
                after:
                    after.reduce(
                        (sum, size) => sum + getSizeDefMinPx(size),
                        0
                    ) - chrome[channel === "x" ? "right" : "bottom"],
            };
        });
    }

    /** @override @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel */
    getAlignmentCoords(channel) {
        const anchor = this.getAlignmentAnchor(channel);
        return anchor
            ? anchor.getAlignmentCoords(channel)
            : super.getAlignmentCoords(channel);
    }

    /** @param {import("../layout/point.js").default} point */
    findPointedChild(point) {
        const candidates = this.visibleChildren.filter((child) =>
            child.coords.presented().containsPoint(point.x, point.y)
        );
        if (!this.getAlignmentAnchor("x") && !this.getAlignmentAnchor("y")) {
            return candidates[0];
        }
        // A decorated board can have empty corners in its bounding box. Prefer
        // painted regions before considering any descendant's navigable gaps.
        return (
            candidates.find((child) =>
                child.view
                    .getLayoutFootprints()
                    .some(({ coords }) =>
                        coords.presented().containsPoint(point.x, point.y)
                    )
            ) ??
            candidates.find(
                ({ view }) =>
                    view instanceof GridView &&
                    view.#containsInteractionPoint(point)
            )
        );
    }

    /** @param {import("../layout/point.js").default} point @returns {boolean} */
    #containsInteractionPoint(point) {
        return (
            (this.getInteractionCoords()?.containsPoint(point.x, point.y) ??
                false) ||
            this.visibleChildren.some(
                ({ view }) =>
                    view instanceof GridView &&
                    view.#containsInteractionPoint(point)
            )
        );
    }

    /** @override */
    getLayoutFootprints() {
        return getCachedOrCall(this, "layoutFootprints", () => {
            /** @type {ReturnType<View["getLayoutFootprints"]>} */
            const footprints = [];
            /** @param {View} view @param {Rectangle} coords @param {boolean} [chrome] */
            const addFootprint = (view, coords, chrome = true) =>
                footprints.push({ view, coords, chrome });

            const grid = this.layoutGrid;
            const sharedAxes = Object.values(this.#sharedAxes);
            for (const [i, child] of this.visibleChildren.entries()) {
                footprints.push(...child.view.getLayoutFootprints());
                const [column, row] = grid.getCellCoords(i);
                const axes = {
                    ...getOuterAxes(sharedAxes, column, row, grid),
                    ...child.axes,
                };
                const plot = child.getAxisCoords();
                for (const coords of edgeBands(
                    plot,
                    getGuideOverhang(axes, {})
                )) {
                    addFootprint(child.view, coords);
                }
                for (const coords of edgeBands(plot, child.view.getPadding())) {
                    addFootprint(child.view, coords);
                }
                for (const legend of Object.values(child.legends).filter(
                    (legend) => legend.isActive()
                )) {
                    addFootprint(child.view, legend.placementBounds);
                }
                const title = child.title;
                if (title?.layoutCoords) {
                    const regions = title.isFitted
                        ? [title.placementBounds]
                        : edgeBands(title.placementBounds, title.getOverhang());
                    for (const coords of regions) {
                        addFootprint(child.view, coords);
                    }
                }
                if (child.background) {
                    addFootprint(
                        child.view,
                        child.background.placementBounds,
                        false
                    );
                }
            }
            for (const legend of Object.values(this.#sharedLegends).filter(
                (legend) => legend.isActive()
            )) {
                addFootprint(this, legend.placementBounds);
            }
            return footprints;
        });
    }

    /**
     * Measures space reserved around a child's plot slots. Arrangement still
     * uses its full overhang, allowing specialized grids to reuse empty cells.
     * @protected
     * @param {GridChild} child
     */
    getChildOverhangAndPadding(child) {
        return child.getOverhangAndPadding();
    }

    /**
     * Selects the children contributing to a row or column's plot size.
     * Decorations from all children remain part of the measured overhang.
     * @protected
     * @param {Direction} direction
     * @param {GridChild[]} children
     * @returns {GridChild[]}
     */
    getPlotSizeChildren(direction, children) {
        return children;
    }

    /**
     * Each track has before-overhang, plot, and after-overhang slots, with
     * a spacing slot between adjacent tracks.
     *
     * @protected
     * @param {Direction} direction
     */
    getFlexItems(direction) {
        return measure(this, direction + "FlexItems", () => {
            /** @type {import("../layout/flexLayout.js").SizeDef[]} */
            const items = [];
            for (const size of this.#getSizes(direction)) {
                if (items.length) items.push({ px: this.#spacing, grow: 0 });
                items.push(
                    addPxToSizeDef(size.flexBefore, size.axisBefore),
                    size.view,
                    addPxToSizeDef(size.flexAfter, size.axisAfter)
                );
            }
            return items;
        });
    }

    /**
     * @param {Direction} direction
     * @return {import("../layout/flexLayout.js").SizeDef}
     */
    #getFlexSize(direction) {
        const explicitSize =
            direction == "row" ? this.spec.height : this.spec.width;
        const preferredSize =
            explicitSize || explicitSize === 0
                ? parseSizeDef(
                      this.resolveSizeValue(
                          direction == "row" ? "height" : "width",
                          explicitSize
                      )
                  )
                : undefined;
        const usePreferredAsViewSlot =
            preferredSize && this.#getSizes(direction).length === 1;
        let items = this.getFlexItems(direction);
        if (usePreferredAsViewSlot) {
            const slot = this.getViewSlot(0);
            items = items.with(
                slot,
                combinePreferredAndContentSize(preferredSize, items[slot])
            );
        }

        const measuredSize = sumSizeDefs(items);
        return preferredSize && !usePreferredAsViewSlot
            ? combinePreferredAndContentSize(preferredSize, measuredSize)
            : measuredSize;
    }

    /** @protected @param {number} index Row or column index. */
    getViewSlot(index) {
        return 4 * index + 1;
    }

    /**
     * @return {Padding}
     */
    getOverhang() {
        return measure(this, "overhang", () =>
            this.getGridOverhang()
                .add(this.#getSharedGuideOverhang())
                .add(this.getStructuralOverhang())
        );
    }

    /** @override */
    getStructuralOverhang() {
        return measure(this, "structuralOverhang", () => {
            const cols = this.#getSizes("column");
            const rows = this.#getSizes("row");
            if (!cols.length || !rows.length) {
                return Padding.zero();
            }

            const x = this.getAlignmentAnchor("x") && this.getAlignment("x");
            const y = this.getAlignmentAnchor("y") && this.getAlignment("y");
            return new Padding(
                y?.before ?? rows[0].structuralBefore,
                x?.after ?? cols.at(-1).structuralAfter,
                y?.after ?? rows.at(-1).structuralAfter,
                x?.before ?? cols[0].structuralBefore
            );
        });
    }

    /** @protected */
    getGridOverhang() {
        const cols = this.#getSizes("column");
        const rows = this.#getSizes("row");

        if (!cols.length || !rows.length) {
            return Padding.zero();
        }

        return new Padding(
            rows.at(0).axisBefore,
            cols.at(-1).axisAfter,
            rows.at(-1).axisAfter,
            cols.at(0).axisBefore
        );
    }

    #getSharedGuideOverhang() {
        return getGuideOverhang(
            this.#getSharedAxesByOrient(),
            this.#sharedLegends
        );
    }

    #getSharedAxesByOrient() {
        /** @type {Partial<Record<import("../../spec/axis.js").AxisOrient, AxisView>>} */
        const axes = {};
        for (const axisView of Object.values(this.#sharedAxes)) {
            axes[axisView.axisProps.orient] = axisView;
        }

        return axes;
    }

    /**
     * @returns {FlexDimensions}
     */
    getSize() {
        return measure(this, "size", () => {
            const height = this.#getFlexSize("row");
            return new FlexDimensions(
                this.#getFlexSize("column"),
                this.hasAspectRatioPlots()
                    ? fitSideLegendHeight(height, this.#sharedLegends)
                    : height
            ).addPadding(this.#getSharedGuideOverhang());
        });
    }

    /**
     * @override
     * @returns {boolean}
     */
    hasAspectRatioPlots() {
        return measure(this, "aspectRatioPlots", () =>
            this.visibleChildren.some(({ view }) => view.hasAspectRatioPlots())
        );
    }

    /**
     * @param {Rectangle} coords
     * @param {number} devicePixelRatio
     */
    #prepareGridLayout(coords, devicePixelRatio) {
        if (!this.layoutParent) {
            // Usually padding is applied by the parent GridView, but if this is the root view, we need to apply it here
            coords = coords.shrink(this.getPadding());
        }

        // A wrapping side legend can make the plot narrower as it gets
        // shorter. Keep its width independent of the derived plot height.
        const fitSideLegends = this.hasAspectRatioPlots();
        let changed = false;
        let plotCoords = coords.shrink(this.#getSharedGuideOverhang());
        let remainingSharedLayoutPasses = MAX_CONSTRAINT_LAYOUT_PASSES;
        while (
            prepareLegendLayoutSize(
                this.#sharedLegends,
                plotCoords.width,
                plotCoords.height,
                fitSideLegends
            )
        ) {
            if (--remainingSharedLayoutPasses === 0) {
                throw new Error("Shared legend layout did not settle.");
            }
            changed = true;
            plotCoords = coords.shrink(this.#getSharedGuideOverhang());
        }

        const flexOpts = {
            // Canvas height contributes to the effective DPR. Keep widths used
            // to derive that height independent of it, through nested grids.
            devicePixelRatio: fitSideLegends ? undefined : devicePixelRatio,
        };
        /**
         * Coordinates and marginal panels must use the same constrained growth.
         * @param {Direction} direction
         * @param {number} extent
         */
        const allocate = (direction, extent) => {
            const items = this.getFlexItems(direction);
            const { sizes, growth } = resolveItemSizes(items, extent);
            return {
                coords: placeFlexItems(items, sizes, extent, flexOpts),
                growth,
            };
        };
        const grid = this.layoutGrid;

        for (let pass = 0; pass < MAX_CONSTRAINT_LAYOUT_PASSES; pass++) {
            const columnLayout = allocate("column", plotCoords.width);
            const rowLayout = allocate("row", plotCoords.height);
            let layoutChanged = false;
            for (const [i, gridChild] of this.visibleChildren.entries()) {
                const { view } = gridChild;
                const [col, row] = grid.getCellCoords(i);
                const colLocSize = columnLayout.coords[this.getViewSlot(col)];
                const rowLocSize = rowLayout.coords[this.getViewSlot(row)];
                const availableWidth = getVisibleSlotSize(
                    colLocSize,
                    plotCoords.width
                );
                const ratio = view.aspectRatio;
                const plotHeight =
                    ratio === undefined
                        ? rowLocSize.size
                        : colLocSize.size / ratio;
                const availableHeight = getVisibleSlotSize(
                    rowLocSize,
                    plotCoords.height,
                    plotHeight
                );

                if (
                    ratio !== undefined &&
                    view.setAspectRatioHeight(plotHeight)
                ) {
                    layoutChanged = true;
                }

                // Measure nested grids before placing the parent's rows. Use
                // the same outer bounds the child gets during arrangement.
                if (view instanceof GridView && view.hasAspectRatioPlots()) {
                    const overhang = gridChild.getViewOverhang();
                    const nested = view.#prepareGridLayout(
                        Rectangle.create(
                            0,
                            0,
                            colLocSize.size + overhang.width,
                            rowLocSize.size + overhang.height
                        ),
                        devicePixelRatio
                    );
                    layoutChanged ||= nested.changed;
                }

                // Some child chrome depends on the final plot allocation.
                // Repeating both dimensions lets external legend rows and
                // columns converge when their overhangs affect each other.
                const viewLayoutChanged =
                    /** @type {{ prepareLayoutSize?: (width: number, height: number, columnGrowth: number, rowGrowth: number) => boolean }} */ (
                        view
                    ).prepareLayoutSize?.(
                        availableWidth,
                        availableHeight,
                        columnLayout.growth,
                        rowLayout.growth
                    ) === true;
                if (viewLayoutChanged) refreshMeasurements();
                const legendLayoutChanged = gridChild.prepareLegendLayoutSize(
                    availableWidth,
                    availableHeight
                );
                layoutChanged ||= viewLayoutChanged || legendLayoutChanged;
            }

            if (!layoutChanged) {
                return {
                    coords: plotCoords,
                    columnLayout,
                    rowLayout,
                    grid,
                    changed,
                };
            }

            changed = true;
        }

        throw new Error("Grid layout did not settle.");
    }

    /**
     * @param {import("../renderingContext/viewRenderingContext.js").default} context
     * @param {Rectangle} coords
     * @param {import("../../types/rendering.js").RenderingOptions} [options]
     */
    arrange(context, coords, options = {}) {
        invalidatePrefix(this, "trackPlotGeometry");
        invalidatePrefix(this, "layoutFootprints");
        if (!this.isConfiguredVisible()) {
            return;
        }
        super.arrange(context, coords, options);

        const devicePixelRatio = context.getDevicePixelRatio();
        const layout = this.#prepareGridLayout(coords, devicePixelRatio);
        const { columnLayout, rowLayout, grid } = layout;
        coords = layout.coords;
        const inherited = options.outerMargin ?? Padding.zero();
        // Shared axes are measured once outside the grid but drawn next
        // to the plots. Shared legends remain outside the available area.
        const axes = Object.values(this.#sharedAxes);
        context.pushView(this, coords);

        /** @param {number} x */
        const round = (x) =>
            Math.round(x * devicePixelRatio) / devicePixelRatio;

        // Compute layout once and then dispatch decorations around the content
        // arrangement pass without recomputing per-child coordinates.
        const layoutItems = [];

        for (const [i, gridChild] of this.visibleChildren.entries()) {
            const { view } = gridChild;

            const [col, row] = grid.getCellCoords(i);
            const x = this.getViewSlot(col);
            const y = this.getViewSlot(row);
            const colLocSize = columnLayout.coords[x];
            const rowLocSize = rowLayout.coords[y];

            const overhang = gridChild.getViewOverhang();
            const plotHeight =
                view.aspectRatio === undefined
                    ? rowLocSize.size
                    : view.getSize().height.px;

            /**
             * Growing dimensions are allocated as plot slots. Restore the
             * view's overhang to obtain the outer bounds passed to arrange.
             *
             * @param {FlexDimensions} size
             * @param {"width" | "height"} dimension
             * @param {import("../../spec/view.js").ViewSpec["viewportHeight"]} viewport
             */
            const getLen = (size, dimension, viewport) => {
                const demand = size[dimension];
                if (viewport != null && !demand.grow) {
                    // Match the constrained extent used to measure a content viewport.
                    return isContentViewport(viewport)
                        ? getSizeDefMinPx(demand)
                        : demand.px;
                }
                const height = viewport == null ? plotHeight : rowLocSize.size;
                return (
                    (dimension === "width" ? colLocSize.size : height) +
                    overhang[dimension]
                );
            };

            /** @param {FlexDimensions} size */
            const getDimensions = (size) => ({
                width: getLen(size, "width", view.spec.viewportWidth),
                height: getLen(size, "height", view.spec.viewportHeight),
            });

            const { width, height } = getDimensions(view.getViewportSize());
            const viewportCoords = Rectangle.create(
                colLocSize.location - overhang.left,
                rowLocSize.location - overhang.top,
                width,
                height
            ).translateBy(coords);
            const { horizontal, vertical } = gridChild.scrollbars;
            const contentCoords = view.isScrollable()
                ? viewportCoords.modify(getDimensions(view.getSize()))
                : viewportCoords;

            // Scroll range depends on allocated sizes. Presentation only
            // translates content and does not change those dimensions.
            for (const scrollbar of Object.values(gridChild.scrollbars)) {
                scrollbar.updateScrollbar(viewportCoords, contentCoords);
            }

            const viewCoords =
                horizontal || vertical
                    ? contentCoords.translateBy(
                          Rectangle.fromPresentation((offset) => {
                              offset.x = round(
                                  horizontal?.contentTranslation ?? 0
                              );
                              offset.y = round(
                                  vertical?.contentTranslation ?? 0
                              );
                          })
                      )
                    : contentCoords;

            gridChild.coords = viewportCoords;
            gridChild.plotCoords = viewCoords;

            // Each plot slot has a reservation on either side. Only an
            // unsplit dimension can borrow space from the enclosing grid.
            const sharedAxes = getOuterAxes(axes, col, row, grid);
            let marginBounds;
            let nestedMargin;
            const marginTitle = gridChild.title?.titleSpec.frame === "margin";
            if (marginTitle || view instanceof GridView) {
                const rows = rowLayout.coords;
                const cols = columnLayout.coords;
                const available = new Padding(
                    rows[y - 1].size + (grid.nRows === 1 ? inherited.top : 0),
                    cols[x + 1].size + (grid.nCols === 1 ? inherited.right : 0),
                    rows[y + 1].size +
                        (grid.nRows === 1 ? inherited.bottom : 0),
                    cols[x - 1].size + (grid.nCols === 1 ? inherited.left : 0)
                )
                    .add(getGuideOverhang(sharedAxes, {}))
                    .subtract(view.getPadding())
                    .subtract(overhang);
                if (marginTitle) {
                    marginBounds = viewportCoords.expand(available);
                }
                if (view instanceof GridView) {
                    // Transfer only unused space. The nested layout deducts
                    // its own shared guides before extending the free sides.
                    const occupied = gridChild.getOverhang();
                    const inner = view.getGridOverhang();
                    /** @param {"left"|"right"|"top"|"bottom"} side */
                    const spare = (side) =>
                        view.spec.overhang?.[side] !== false &&
                        occupied[side] === inner[side]
                            ? Math.max(0, available[side])
                            : 0;
                    nestedMargin = new Padding(
                        spare("top"),
                        spare("right"),
                        spare("bottom"),
                        spare("left")
                    );
                }
            }

            layoutItems.push({
                marginBounds,
                nestedMargin,
                sharedAxes,
                viewportCoords,
                viewCoords,
                containerCoords: coords,
                gridChild,
            });
        }

        const gridOverhang = this.getGridOverhang();
        const gridViewCoords = Rectangle.unionAll(
            layoutItems.map((item) => item.viewCoords)
        );

        const arrangement = createGridArrangement();
        const { queueDecoration } = arrangement;

        for (const direction of /** @type {const} */ ([
            "vertical",
            "horizontal",
        ])) {
            const separator = this.#separatorViews[direction];
            if (!separator) {
                continue;
            }

            let bounds = coords;
            if (separator.aligned) {
                const margin = inherited.add(
                    getGuideOverhang(this.#getSharedAxesByOrient(), {})
                );
                // Extend along the rule only. Gap positions stay local.
                bounds = coords.expand(
                    direction === "vertical"
                        ? margin.getVertical()
                        : margin.getHorizontal()
                );
            }
            separator.update(
                direction === "vertical"
                    ? columnLayout.coords
                    : rowLayout.coords,
                direction === "vertical" ? grid.nCols : grid.nRows,
                bounds,
                (index) => this.getViewSlot(index),
                gridOverhang
            );
            queueDecoration(
                separator.getZindex(),
                DECORATION_ORDER.separator,
                () => separator.arrange(context, bounds, options)
            );
        }

        const spanningGrid = this.#containerGrid;
        if (spanningGrid && layoutItems.length) {
            // Nested plots have not been arranged yet. Use the same current
            // viewport insets as the shared axis, even on the first frame.
            const bounds = Rectangle.unionAll(
                layoutItems.map(({ gridChild }) => gridChild.getAxisCoords())
            );
            queueDecoration(
                spanningGrid.axisProps.zindex ?? 0,
                DECORATION_ORDER.grid,
                () => spanningGrid.arrange(context, bounds, options)
            );
        }

        if (gridViewCoords) {
            for (const { overlay, order, channel } of this.#containerOverlays) {
                queueDecoration(overlay.zindex, order, () => {
                    // Foreground overlays share the completed track layout with
                    // annotations and controllers. Underlays precede nested layout.
                    const geometry =
                        overlay.zindex > 0
                            ? this.getTrackPlotGeometry(channel)
                            : undefined;
                    overlay.view.arrange(
                        context,
                        geometry?.content ??
                            getScaleProjectionCoords(
                                this.getScaleResolution(channel),
                                channel,
                                gridViewCoords,
                                this
                            ),
                        options
                    );
                });
            }
        }

        for (const item of layoutItems) {
            const { gridChild, viewportCoords, sharedAxes } = item;
            const clippedDecorations = queueGridChild(
                context,
                item,
                options,
                arrangement,
                { ...sharedAxes, ...gridChild.axes }
            );
            // Axes shared between children
            // TODO: What if some have scrollable viewports?
            // Should throw an error because cannot have shared axes in such cases.
            for (const axisView of Object.values(sharedAxes)) {
                const props = axisView.axisProps;
                const orient = props.orient;
                queueDecoration(
                    defaultAxisZindex(axisView.axisProps, clippedDecorations),
                    DECORATION_ORDER.axis,
                    () => {
                        const host = gridChild.getAxisCoords(viewportCoords);
                        axisView.arrange(
                            context,
                            translateAxisCoords(host, orient, axisView),
                            options
                        );
                    }
                );
            }
        }

        // A declared scale can keep its guide even when the grid has no tracks.
        if (!layoutItems.length) {
            for (const axis of Object.values(this.#sharedAxes)) {
                const { orient } = axis.axisProps;
                const axisCoords = translateAxisCoords(coords, orient, axis);

                queueDecoration(
                    defaultAxisZindex(axis.axisProps, false),
                    DECORATION_ORDER.axis,
                    () => axis.arrange(context, axisCoords, options)
                );
            }
        }

        arrangeLocalLegends(
            this.#sharedLegends,
            this.#getSharedAxesByOrient(),
            coords,
            context,
            options,
            queueDecoration,
            DECORATION_ORDER.legend,
            this.hasAspectRatioPlots()
        );

        arrangement.arrange();

        // Nested aspect ratios can change a plot's span even with a shared axis.
        if (spanningGrid && layoutItems.length) {
            const { coords } = spanningGrid;
            const channel = this.containerGridChannel;
            for (const plot of this.#visiblePlots()) {
                checkAlignment(coords, plot.plotCoords, channel, "gridExtent");
            }
        }

        const annotationLayer = this.getAnnotationLayer();
        const annotationGeometry = annotationLayer
            ? this.getTrackPlotGeometry(this.#getConcatSharedChannel())
            : undefined;
        if (annotationLayer && annotationGeometry) {
            const parentClip = normalizeClipOptions(options);
            const annotationClip = combineClipOptions(
                parentClip,
                createClipOptions(annotationGeometry.viewport, true, true)
            );
            annotationLayer.arrange(context, annotationGeometry.content, {
                ...options,
                clipRect: annotationClip?.rect,
                clip: annotationClip,
            });
        }

        context.popView(this);
    }

    dispose() {
        this.#cancelActivePan();
        for (const { controller } of this.#containerOverlays) {
            controller?.dispose();
        }
        super.dispose();
    }

    #disposeContainerOverlays() {
        for (const { controller, overlay } of this.#containerOverlays) {
            controller?.dispose();
            overlay.view.disposeSubtree();
        }
        this.#containerOverlays = [];
    }

    *#legendRegions() {
        for (const region of Object.values(this.#sharedLegends)) {
            if (region.isActive()) yield region;
        }
        for (const child of this.visibleChildren) {
            for (const region of Object.values(child.legends)) {
                if (region.isActive()) yield region;
            }
        }
    }

    /**
     * @param {import("../../utils/interaction.js").default} event
     */
    propagateInteraction(event) {
        propagateInteraction(this, event, () => {
            // Newly created legends have no hit area until the next layout places them.
            for (const region of this.#legendRegions()) {
                if (
                    region.coords?.containsPoint(event.point.x, event.point.y)
                ) {
                    region.propagateInteraction(event);
                    return;
                }
            }
            const pointedChild = this.findPointedChild(event.point);
            const pointedView = pointedChild?.view;

            const isWheelProbe = event.type === "wheelclaimprobe";
            if (!isWheelProbe) {
                this.#keyboardZoomController?.handlePointerEvent(
                    pointedChild,
                    event
                );

                for (const scrollbar of Object.values(
                    pointedChild?.scrollbars ?? {}
                )) {
                    propagateInteractionSurface(
                        event,
                        () =>
                            scrollbar.coords.containsPoint(
                                event.point.x,
                                event.point.y
                            ),
                        () => scrollbar.propagateInteraction(event)
                    );

                    if (event.stopped) {
                        return;
                    }
                }
            }

            const annotationLayer = this.getAnnotationLayer();
            const annotationCoords = annotationLayer
                ? this.getTrackPlotGeometry(this.#getConcatSharedChannel())
                      ?.viewport
                : undefined;
            const pointedAnnotation =
                annotationLayer &&
                annotationCoords
                    ?.presented()
                    .containsPoint(event.point.x, event.point.y) &&
                this.context
                    .getCurrentHover()
                    ?.mark?.unitView?.getLayoutAncestors()
                    .includes(annotationLayer);
            if (pointedAnnotation) {
                annotationLayer.propagateInteraction(event);
                if (event.stopped || (isWheelProbe && event.wheelClaimed)) {
                    return;
                }
            }

            if (isWheelProbe) {
                this.#propagateWheelClaimProbe(event, pointedChild);
                return;
            }

            if (!pointedView) {
                const gapZoomTarget = this.#getGapZoomTarget(event.point);
                if (gapZoomTarget) {
                    this.#propagateZoomInteraction(
                        event,
                        gapZoomTarget.coords,
                        gapZoomTarget.zoomableResolutions
                    );
                } else if (
                    event.type === "mousedown" &&
                    (this.#findScrollbar("vertical") ||
                        this.#findScrollbar("horizontal"))
                ) {
                    // No zoomable shared scale in the gap, but an enclosing
                    // viewport can still be scrolled by dragging from here.
                    this.#propagateZoomInteraction(event, Rectangle.ZERO, {
                        x: new Set(),
                        y: new Set(),
                    });
                }
                return;
            }

            propagateInteractionSurface(
                event,
                () => true,
                () => pointedView.propagateInteraction(event),
                () => {
                    if (
                        event.type !== "wheel" &&
                        event.type !== "mousedown" &&
                        event.type !== "touchgesture" &&
                        event.type !== "touchdragstart"
                    ) {
                        return;
                    }
                    const target = getZoomInteractionTarget(
                        pointedView,
                        event.point,
                        pointedChild.coords.snapshot()
                    );
                    if (target) {
                        this.#propagateZoomInteraction(
                            event,
                            target.coords,
                            getZoomableResolutions(target.view, event.point),
                            pointedChild
                        );
                    }
                }
            );
        });
        if (!this.layoutParent) {
            // Brush click suppression must finish before the global reset.
            clearLegendSelectionsOnBackgroundClick(this, event);
        }
    }

    /**
     * Claims a wheel only when the pointed surface would consume a wheel zoom.
     *
     * @param {import("../../utils/interaction.js").default} event
     * @param {GridChild | undefined} pointedChild
     */
    #propagateWheelClaimProbe(event, pointedChild) {
        const pointedView = pointedChild?.view;
        pointedView?.propagateInteraction(event);
        if (event.stopped || event.wheelClaimed) {
            return;
        }

        if (event.wheelIntent === "scroll") {
            // Claim on unwind so intervening containers, including App sample
            // scrolling, get priority over this enclosing viewport.
            const scrollbar = pointedChild?.scrollbars.vertical;
            const scroll = scrollbar?.getWheelScroll(event.wheelEvent);
            if (scroll) {
                event.claimWheel(scrollbar, { scroll });
            }
            return;
        }

        if (!pointedView) {
            if (this.#getGapZoomTarget(event.point)) {
                event.claimWheel(this);
            }
            return;
        }

        const target = getZoomInteractionTarget(pointedView, event.point);
        if (!target) {
            return;
        }

        const zoomableResolutions = getZoomableResolutions(
            target.view,
            event.point
        );
        if (
            Object.values(zoomableResolutions).some(
                (resolutions) => resolutions.size > 0
            )
        ) {
            event.claimWheel(target.view);
        }
    }

    /**
     * @param {import("../layout/point.js").default} point
     * @returns {{ coords: Rectangle, zoomableResolutions: ReturnType<typeof getZoomableResolutions> } | undefined}
     */
    #getGapZoomTarget(point) {
        const channel = this.#getConcatSharedChannel();
        if (!channel) {
            return;
        }

        const resolution = this.getScaleResolution(channel);
        if (!resolution?.isZoomable()) {
            return;
        }

        const coords = this.getInteractionCoords();
        if (!coords?.containsPoint(point.x, point.y)) {
            return;
        }

        /** @type {ReturnType<typeof getZoomableResolutions>} */
        const zoomableResolutions = { x: new Set(), y: new Set() };
        zoomableResolutions[channel].add(resolution);

        return {
            coords,
            zoomableResolutions,
        };
    }

    /**
     * @returns {import("../../spec/channel.js").PrimaryPositionalChannel | undefined}
     */
    #getConcatSharedChannel() {
        return isVConcatSpec(this.spec)
            ? "x"
            : isHConcatSpec(this.spec)
              ? "y"
              : undefined;
    }

    /**
     * @param {import("../../utils/interaction.js").default} event
     * @param {Rectangle} coords
     * @param {ReturnType<typeof getZoomableResolutions>} zoomableResolutions
     * @param {GridChild} [pointedChild] the child under the pointer, if any
     */
    #propagateZoomInteraction(
        event,
        coords,
        zoomableResolutions,
        pointedChild
    ) {
        if ("activeEvent" in event.uiEvent) {
            if (zoomableResolutions.x.size || zoomableResolutions.y.size) {
                event.uiEvent.panAvailable = true;
            }
            return;
        }

        event.target ??= this;

        // A mouse drag on an axis without a zoomable scale scrolls the
        // innermost scrollable viewport containing the pointer in that
        // direction. Zoomable scales keep priority: their viewport can still
        // be scrolled with the scrollbar. Wheel and touch input are unchanged.
        /** @type {{ x?: import("./scrollbar.js").default, y?: import("./scrollbar.js").default }} */
        const dragScrollbars =
            event.type === "mousedown"
                ? {
                      x: zoomableResolutions.x.size
                          ? undefined
                          : this.#findScrollbar("horizontal", pointedChild),
                      y: zoomableResolutions.y.size
                          ? undefined
                          : this.#findScrollbar("vertical", pointedChild),
                  }
                : {};

        const hover = this.context.getCurrentHover();
        const sameFacet =
            !event.facetId ||
            (hover?.facetId &&
                shallowArrayEquals(event.facetId, hover.facetId));
        const cancelPan = interactionToZoom(
            event,
            coords,
            (zoomEvent) => {
                const zoomed = zoomResolutions(
                    coords,
                    zoomEvent,
                    zoomableResolutions,
                    this.context.animator
                );
                const scrolledX = scrollBy(dragScrollbars.x, zoomEvent.xDelta);
                const scrolledY = scrollBy(dragScrollbars.y, zoomEvent.yDelta);
                if (scrolledX || scrolledY) {
                    this.context.animator.requestRender();
                }
                return zoomed || scrolledX || scrolledY;
            },
            // The local y encoder is a lane, not a physical zoom anchor.
            sameFacet && !(pointedChild?.view instanceof RotatedView)
                ? hover
                : undefined,
            this.context.animator,
            // When dragging can scroll, lock to one axis so that a vertical
            // drag doesn't also pan horizontally (and vice versa).
            { lockAxis: Boolean(dragScrollbars.x || dragScrollbars.y) }
        );
        if (cancelPan) {
            this.#cancelActivePan();
            this.#cancelActivePan = cancelPan;
        }
    }

    /**
     * Finds the innermost scrollbar in the given direction whose viewport
     * contains the pointed child (or this view) and actually overflows.
     * Viewports whose content fits are skipped, so an enclosing viewport can
     * receive the drag.
     *
     * @param {import("./scrollbar.js").ScrollDirection} direction
     * @param {GridChild} [pointedChild]
     * @returns {import("./scrollbar.js").default | undefined}
     */
    #findScrollbar(direction, pointedChild) {
        /** @type {View} */
        let view = pointedChild?.view ?? this;
        for (
            let parent = view.layoutParent;
            parent;
            parent = parent.layoutParent
        ) {
            if (parent instanceof GridView) {
                const scrollbar = parent.#children.find(
                    (gridChild) => gridChild.view === view
                )?.scrollbars[direction];
                if (scrollbar?.canScroll()) {
                    return scrollbar;
                }
            }
            view = parent;
        }
    }

    /**
     * @param {import("../../spec/channel.js").Channel} channel
     * @param {import("../../spec/view.js").ResolutionTarget} resolutionType
     * @returns {import("../../spec/view.js").ResolutionBehavior}
     */
    getDefaultResolution(channel, resolutionType) {
        return "independent";
    }
}

/**
 * Resolves the physical grid host separately from semantic collection routing.
 * Keeping this GridView-specific operation here avoids a module cycle with the
 * routing helper.
 *
 * @param {View} declaration
 * @param {import("../../spec/channel.js").ChannelWithScale} channel
 * @returns {GridView}
 */
export function getLegendCollectionLayoutHost(declaration, channel) {
    const host = declaration
        .getLayoutAncestors()
        .find((ancestor) => ancestor instanceof GridView);
    if (!host) {
        throw new Error(
            `Legend collection for channel "${channel}" declared at view "${declaration.name}" requires a GridView layout host.`
        );
    }
    return host;
}

/**
 * Resolves the physical host for a legend while leaving its semantic
 * resolution owner unchanged.
 *
 * Annotation views are deliberately not GridChild instances. Their legends
 * therefore use the nearest concat that owns their annotation layer, while
 * ordinary child legends continue to be hosted by their GridChild. Explicit
 * collection declarations take precedence over this annotation fallback.
 *
 * @param {View} owner
 * @param {import("../../spec/channel.js").ChannelWithScale} channel
 * @returns {GridView | undefined}
 */
export function getLegendLayoutHost(owner, channel) {
    const declaration = findLegendCollectionDeclaration(owner, channel);
    if (declaration) {
        return getLegendCollectionLayoutHost(declaration, channel);
    }

    const layoutAncestors = owner.getLayoutAncestors();
    for (const ancestor of layoutAncestors) {
        if (!(ancestor instanceof GridView)) {
            continue;
        }

        const annotationLayer = ancestor.getAnnotationLayer();
        if (annotationLayer && layoutAncestors.includes(annotationLayer)) {
            return ancestor;
        }
    }

    return owner instanceof GridView ? owner : undefined;
}

/**
 * Scrolls by a drag movement: dragging down (positive delta) pulls the content
 * down, revealing what is above, like panning. Clamped to the scrollable range.
 *
 * @param {import("./scrollbar.js").default | undefined} scrollbar
 * @param {number} delta drag movement in pixels
 * @returns {boolean} whether the scroll position changed
 */
function scrollBy(scrollbar, delta) {
    if (!scrollbar || !delta) {
        return false;
    }
    const previous = scrollbar.viewportOffset;
    // Cancel a scrollbar-thumb animation still in progress: its queued frames
    // would otherwise overwrite this position.
    scrollbar.interpolateViewportOffset.stop();
    // Keeps the thumb-drag smoother in sync with the new position
    scrollbar.setViewportOffset(previous - delta, { syncSmoother: true });
    return scrollbar.viewportOffset !== previous;
}

/**
 * @param {Rectangle} coords
 * @param {import("../zoom.js").ZoomEvent} zoomEvent
 * @param {ReturnType<typeof getZoomableResolutions>} zoomableResolutions
 * @param {import("../../utils/animator.js").default} animator
 */
function zoomResolutions(coords, zoomEvent, zoomableResolutions, animator) {
    let zoomable = false;
    let changed = false;

    const p = coords.normalizePoint(zoomEvent.x, zoomEvent.y);
    const tp = coords.normalizePoint(
        zoomEvent.x + zoomEvent.xDelta,
        zoomEvent.y + zoomEvent.yDelta
    );
    const delta = {
        x: tp.x - p.x,
        y: tp.y - p.y,
    };

    for (const [channel, resolutionSet] of Object.entries(
        zoomableResolutions
    )) {
        if (resolutionSet.size <= 0) {
            continue;
        }

        zoomable = true;

        const driven = new Set();
        for (const resolution of resolutionSet) {
            const reference = resolution.navigation?.reference.resolution;
            if (reference) {
                if (
                    driven.has(reference) ||
                    (reference !== resolution && resolutionSet.has(reference))
                )
                    continue;
                driven.add(reference);
            }
            const resolutionChanged = resolution.zoom(
                2 ** zoomEvent.zDelta,
                channel == "y" ? 1 - p[channel] : p[channel],
                channel == "x" ? delta.x : -delta.y,
                channel == "x" ? coords.width : coords.height
            );
            changed = resolutionChanged || changed;
        }
    }

    if (changed) {
        animator.requestRender();
    }

    return zoomable;
}

/**
 * @param {import("../../spec/view.js").AnyConcatSpec} spec
 * @returns {("horizontal" | "vertical")[]}
 */
function getSeparatorDirections(spec) {
    // vconcat = horizontal separators, hconcat = vertical separators, concat = both
    if ("vconcat" in spec) {
        return ["horizontal"];
    }

    if ("hconcat" in spec) {
        return ["vertical"];
    }

    return ["horizontal", "vertical"];
}

/**
 * Intersects the aligned channel and unions the perpendicular channel.
 *
 * @param {GridChild[]} gridChildren
 * @param {Partial<Record<import("../../spec/channel.js").PrimaryPositionalChannel, AxisView>>} sharedAxes
 * @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel
 * @param {boolean} [presented] Use screen coordinates for interaction queries.
 * @returns {Rectangle | undefined}
 */
function getCrossTrackBounds(
    gridChildren,
    sharedAxes,
    channel,
    presented = false
) {
    if (gridChildren.length === 0) {
        return undefined;
    }

    /** @type {[
     *   "x" | "y",
     *   "x2" | "y2",
     *   "x" | "y",
     *   "x2" | "y2",
     *   "top" | "left",
     *   "bottom" | "right"
     * ]} */
    const [aligned, alignedEnd, perpendicular, perpendicularEnd, start, end] =
        channel == "x"
            ? ["x", "x2", "y", "y2", "top", "bottom"]
            : ["y", "y2", "x", "x2", "left", "right"];
    let alignedMin = -Infinity;
    let alignedMax = Infinity;
    let perpendicularMin = Infinity;
    let perpendicularMax = -Infinity;

    for (const gridChild of gridChildren) {
        const coords = presented
            ? gridChild.coords.presented()
            : gridChild.coords;
        const overhang = gridChild.getOverhang();
        alignedMin = Math.max(alignedMin, coords[aligned]);
        alignedMax = Math.min(alignedMax, coords[alignedEnd]);
        perpendicularMin = Math.min(
            perpendicularMin,
            coords[perpendicular] - overhang[start]
        );
        perpendicularMax = Math.max(
            perpendicularMax,
            coords[perpendicularEnd] + overhang[end]
        );
    }

    const axisOrients = [start, end];
    for (const axisView of Object.values(sharedAxes)) {
        const placement = axisView.placementBounds;
        const coords = presented ? placement?.presented() : placement;
        if (!coords || !axisOrients.includes(axisView.axisProps.orient)) {
            continue;
        }

        perpendicularMin = Math.min(perpendicularMin, coords[perpendicular]);
        perpendicularMax = Math.max(perpendicularMax, coords[perpendicularEnd]);
    }

    if (alignedMin >= alignedMax || perpendicularMin >= perpendicularMax) {
        return undefined;
    }

    const span = alignedMax - alignedMin;
    const crossSpan = perpendicularMax - perpendicularMin;
    return channel === "x"
        ? Rectangle.create(alignedMin, perpendicularMin, span, crossSpan)
        : Rectangle.create(perpendicularMin, alignedMin, crossSpan, span);
}

/** @param {Rectangle} rect @param {Padding} padding */
function edgeBands(rect, padding) {
    return [
        rect.translate(0, -padding.top).modify({ height: padding.top }),
        rect.translate(rect.width, 0).modify({ width: padding.right }),
        rect.translate(0, rect.height).modify({ height: padding.bottom }),
        rect.translate(-padding.left, 0).modify({ width: padding.left }),
    ].filter((rect) => rect.width > 0 && rect.height > 0);
}
