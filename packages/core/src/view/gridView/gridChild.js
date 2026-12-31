import { isRulerParameter } from "../../paramRuntime/paramUtils.js";
import {
    asSelectionConfig,
    isIntervalSelectionConfig,
} from "../../selection/selection.js";
import GridView from "./gridView.js";
import AxisGridView from "../axisGridView.js";
import AxisView, { CHANNEL_ORIENTS } from "../axisView.js";
import LayerView from "../layerView.js";
import Padding, { applyOverhangConfig } from "../layout/padding.js";
import Rectangle from "../layout/rectangle.js";
import TitleView, { getTitleCoords } from "../titleView.js";
import UnitView from "../unitView.js";
import {
    hasChromeAncestor,
    markViewAsNonAddressable,
} from "../viewSelectors.js";
import Scrollbar from "./scrollbar.js";
import { getConfiguredViewBackground } from "../../config/viewConfig.js";
import { getConfiguredAxisDefaults } from "../../config/axisConfig.js";
import {
    createLegendViews,
    disposeLegendViews,
    prepareLegendLayoutSize,
} from "./gridChildLegends.js";
import { getGuideOverhang } from "./legendLayout.js";
import { findLegendCollectionDeclaration } from "./legendCollection.js";
import { RulerMouseEventController } from "../../ruler/rulerMouseEventController.js";
import { RulerViewportController } from "../../ruler/rulerViewportController.js";
import { createConfiguredRulerOverlayView } from "./rulerOverlay.js";
import { createSelectionRectOverlay } from "./selectionRect.js";
import { IntervalSelectionController } from "./intervalSelectionController.js";
import { resolveOverlayExtent } from "./overlayExtent.js";
import { isAnyConcatSpec, isFacetSpec } from "../viewSpecGuards.js";
import { isRulerGapChannel } from "../scaleProjection.js";
import { primaryPositionalChannels } from "../../encoder/channels.js";
import { createBackground, createBackgroundStroke } from "./viewBackground.js";

export { createBackground, createBackgroundStroke };

export { resolveIntervalZoomEventConfig } from "./intervalSelectionController.js";

/**
 * @typedef {{
 *     axisView: AxisView,
 *     channel: import("../../spec/channel.js").PrimaryPositionalChannel,
 *     orient: import("../../spec/axis.js").AxisOrient,
 *     resolution: import("../../scales/axisResolution.js").default,
 * }} AxisCandidate
 */

/**
 * @param {import("../view.js").default} view
 * @returns {import("../view.js").default[]}
 */
function getLegendOwners(view) {
    if (hasChromeAncestor(view)) {
        return [];
    } else if (view instanceof UnitView || isFacetSpec(view.spec)) {
        return Object.keys(view.resolutions.legend).length > 0 ? [view] : [];
    } else if (view instanceof LayerView) {
        return [
            ...(Object.keys(view.resolutions.legend).length > 0 ? [view] : []),
            ...Array.from(view).flatMap((child) => getLegendOwners(child)),
        ];
    } else {
        return [];
    }
}

/**
 * @param {import("../view.js").default} view
 * @param {import("../../spec/channel.js").PrimaryPositionalChannel[]} channels
 */
function supportsRulerGapTracking(view, channels) {
    if (!isRulerGapChannel(view, channels)) {
        return false;
    }

    const channel = channels[0];
    const resolution = view.getScaleResolution(channel);
    return (
        resolution !== undefined &&
        /** @type {import("./gridView.js").default} */ (view).children.every(
            (child) => child.getScaleResolution(channel) === resolution
        )
    );
}

/**
 * @param {import("../../spec/view.js").UnitSpec | undefined} spec
 * @param {import("../containerView.js").default} layoutParent
 * @param {import("../view.js").default} dataParent
 * @param {string} name
 */
function createChromeView(spec, layoutParent, dataParent, name) {
    if (!spec) {
        return;
    }

    const view = new UnitView(
        spec,
        layoutParent.context,
        layoutParent,
        dataParent,
        name,
        { chrome: true }
    );
    markViewAsNonAddressable(view, { skipSubtree: true });
    return view;
}

export default class GridChild {
    /**
     * Users guide:
     * - GridChild is owned by GridView and is not meant to be instantiated or
     *   managed directly by callers.
     * - Use GridView/ConcatView APIs for insertion/removal so decorations and
     *   dataflow are kept in sync.
     */

    /** @type {{ dispose: () => void }[]} */
    #controllers = [];

    /** @type {number} */
    #serial;

    #generatedOverlaysInitialized = false;

    /**
     * @param {import("../view.js").default} view
     * @param {import("../containerView.js").default} layoutParent
     * @param {number} serial
     */
    constructor(view, layoutParent, serial) {
        this.layoutParent = layoutParent;
        this.view = view;
        this.#serial = serial;

        /** @type {UnitView} */
        this.background = undefined;

        /** @type {UnitView} */
        this.backgroundStroke = undefined;

        /** @type {Partial<Record<import("../../spec/axis.js").AxisOrient, AxisView>>} axes */
        this.axes = {};

        /** @type {AxisCandidate[]} */
        this.axisCandidates = [];

        /** @type {Partial<Record<import("../../spec/axis.js").AxisOrient, AxisGridView>>} gridLines */
        this.gridLines = {};

        /** @type {import("./gridChildLegends.js").GridChildLegends} */
        this.legends = {};

        /** @type {Partial<Record<import("./scrollbar.js").ScrollDirection, Scrollbar>>} */
        this.scrollbars = {};

        /** @type {import("./selectionRect.js").SelectionRectOverlay} */
        this.selectionRect = undefined;

        /** @type {{ view: LayerView, zindex: number }[]} */
        this.rulerOverlays = [];

        /** @type {TitleView} */
        this.title = undefined;

        /** @type {number} */
        this.backgroundZindex = 0;

        /** @type {number | undefined} */
        this.backgroundStrokeZindex = undefined;

        /** @type {Rectangle} */
        this.coords = Rectangle.ZERO;

        /** @type {Rectangle} */
        this.plotCoords = Rectangle.ZERO;

        const needsAxes = view.needsAxes.x || view.needsAxes.y;
        const parentChromePolicy = view.getParentGridChromePolicy();
        const spec = view.spec;
        const explicitViewBackground = "view" in spec ? spec.view : undefined;

        if (
            parentChromePolicy.background &&
            (needsAxes || explicitViewBackground)
        ) {
            const viewBackground = getConfiguredViewBackground(
                view.getConfigScopes(),
                explicitViewBackground
            );
            this.backgroundZindex = viewBackground?.zindex ?? 0;
            this.backgroundStrokeZindex = viewBackground?.strokeZindex;

            this.background = createChromeView(
                createBackground(viewBackground),
                layoutParent,
                view,
                "background" + serial
            );
            this.backgroundStroke = createChromeView(
                createBackgroundStroke(viewBackground),
                layoutParent,
                view,
                "backgroundStroke" + serial
            );
        }

        if (spec.title != null) {
            this.title = TitleView.create(
                spec.title,
                view.getConfigScopes(),
                layoutParent.context,
                layoutParent,
                view,
                "title" + serial
            );
        }

        // TODO: More specific getter for this
        if (view.spec.viewportWidth != null) {
            this.scrollbars.horizontal = new Scrollbar(this, "horizontal", {
                anchor: view.getViewportAnchor("viewportWidth"),
            });
        }

        if (view.spec.viewportHeight != null) {
            this.scrollbars.vertical = new Scrollbar(this, "vertical", {
                anchor: view.getViewportAnchor("viewportHeight"),
            });
        }

        if (!hasChromeAncestor(view)) {
            this.#setupIntervalSelection();
            this.#setupRulers();
        }

        // Cancel document drags before this view's parameter runtime is disposed.
        view.registerDisposer(() => this.#disposeControllers());
    }

    #setupRulers() {
        // The repeated child owns rulers and projects through the pointed cell.
        if (isFacetSpec(this.view.spec)) {
            return;
        }

        for (const { owner, paramName, param } of this.#getInheritedParams()) {
            if (!isRulerParameter(param)) {
                continue;
            }

            const ruler = param.ruler;
            const channels = ruler.encodings ?? ["x"];
            // The concat owner handles points in its inter-child gaps. Its
            // descendants still handle points inside their own plots.
            if (
                isAnyConcatSpec(this.view.spec) &&
                (ruler.source === "viewport" ||
                    owner !== this.view ||
                    !supportsRulerGapTracking(this.view, channels))
            ) {
                continue;
            }

            const scaleResolutions = this.#getRulerScaleResolutions(
                paramName,
                channels
            );

            if (ruler.source === "viewport") {
                this.#controllers.push(
                    new RulerViewportController(
                        this,
                        paramName,
                        ruler,
                        channels,
                        scaleResolutions,
                        owner.paramRuntime
                    )
                );
            } else {
                this.#controllers.push(
                    new RulerMouseEventController(
                        this,
                        paramName,
                        ruler,
                        channels,
                        scaleResolutions,
                        owner.paramRuntime
                    )
                );
            }

            if (ruler.display === "none") {
                continue;
            } else if (
                this.#usesContainerOverlay(
                    owner,
                    channels,
                    ruler.extent,
                    `Ruler param "${paramName}"`
                )
            ) {
                continue;
            } else {
                this.rulerOverlays.push(
                    createConfiguredRulerOverlayView({
                        paramName,
                        channels,
                        config: ruler,
                        scaleResolution: scaleResolutions[channels[0]],
                        context: this.layoutParent.context,
                        layoutParent: this.layoutParent,
                        dataParent: this.view,
                        name: "rulerOverlay" + this.#serial + "_" + paramName,
                        expressionRuntime: owner.paramRuntime,
                    })
                );
            }
        }
    }

    /**
     * Iterates visible parameter declarations from nearest to farthest owner.
     *
     * @returns {IterableIterator<{
     *     owner: import("../view.js").default,
     *     paramName: string,
     *     param: import("../../spec/parameter.js").Parameter,
     * }>}
     */
    *#getInheritedParams() {
        const seen = new Set();

        for (const owner of this.view.getDataAncestors()) {
            // The physical wrapper already handles controllers outside the local grid.
            if (owner === this.layoutParent && this.rotated) break;
            for (const [paramName, param] of owner.paramRuntime.paramConfigs) {
                if (seen.has(paramName)) {
                    continue;
                }

                seen.add(paramName);
                yield { owner, paramName, param };
            }
        }
    }

    /**
     * @param {import("../view.js").default} owner
     * @param {import("../../spec/channel.js").PrimaryPositionalChannel[]} channels
     * @param {"auto" | "view" | "container" | undefined} extent
     * @param {string} label
     */
    #usesContainerOverlay(owner, channels, extent, label) {
        return (
            resolveOverlayExtent({
                extent,
                ownerSpec: owner.spec,
                channels,
                isAligned: (channel) =>
                    owner.getScaleResolution?.(channel) ===
                    this.view.getScaleResolution(channel),
                label,
            }) === "container"
        );
    }

    async #initializeGeneratedOverlays() {
        if (!this.#generatedOverlaysInitialized) {
            const overlays = [
                ...(this.selectionRect ? [this.selectionRect] : []),
                ...this.rulerOverlays,
            ];

            await Promise.all(
                overlays.map((overlay) => overlay.view.initializeChildren())
            );
            this.#generatedOverlaysInitialized = true;
        }
    }

    /**
     * @param {string} paramName
     * @param {import("../../spec/channel.js").PrimaryPositionalChannel[]} channels
     */
    #getRulerScaleResolutions(paramName, channels) {
        return Object.fromEntries(
            channels.map((channel) => {
                const resolution = this.view.getScaleResolution(channel);

                if (!resolution?.getResolvedScaleType?.()) {
                    throw new Error(
                        `No scale found for ruler param "${paramName}" on channel "${channel}".`
                    );
                }

                return [channel, resolution];
            })
        );
    }

    #setupIntervalSelection() {
        // The facet's repeated child wrapper owns its shared brush.
        if (isFacetSpec(this.view.spec)) {
            return;
        }

        for (const { owner, paramName, param } of this.#getInheritedParams()) {
            if (!("select" in param)) {
                continue;
            }

            const select = asSelectionConfig(param.select);
            if (
                !isIntervalSelectionConfig(select) ||
                ("bind" in param && param.bind === "legend") ||
                (owner === this.view && isAnyConcatSpec(owner.spec))
            ) {
                continue;
            }

            const channels =
                /** @type {import("../../spec/channel.js").PrimaryPositionalChannel[]} */ (
                    select.encodings ?? ["x"]
                );
            if (
                this.#usesContainerOverlay(
                    owner,
                    channels,
                    select.extent,
                    `Interval selection param "${paramName}"`
                )
            ) {
                continue;
            }

            if (this.selectionRect) {
                throw new Error(
                    "Only one interval selection per container is currently allowed!"
                );
            }

            // Validate the interaction scales before the overlay reads them.
            this.#controllers.push(
                new IntervalSelectionController(
                    this,
                    paramName,
                    param,
                    select,
                    owner.paramRuntime,
                    (translating) =>
                        this.selectionRect.setDragActive(translating)
                )
            );
            this.selectionRect = createSelectionRectOverlay({
                selectionExpression: paramName,
                channels,
                brushConfig: select.mark,
                context: this.layoutParent.context,
                layoutParent: this.layoutParent,
                dataParent: this.view,
                scaleResolutionSource: this.view,
            });
        }
    }

    get rotated() {
        return this.layoutParent.options.rotatedRoot;
    }

    /** @param {import("../layout/point.js").default} _point */
    getInteractionCoords(_point) {
        if (this.rotated) return this.view.coords;
        const bounds = this.coords.snapshot();
        return bounds.width > 0 && bounds.height > 0
            ? bounds
            : this.view.coords;
    }

    /**
     * @param {import("../../spec/channel.js").PrimaryPositionalChannel} _channel
     * @param {import("../layout/point.js").default} _point
     */
    getProjectionCoords(_channel, _point) {
        return this.view.coords;
    }

    *getChildren() {
        if (this.background) {
            yield this.background;
        }
        if (this.backgroundStroke) {
            yield this.backgroundStroke;
        }
        if (this.title) {
            yield this.title;
        }
        for (const candidate of this.axisCandidates) {
            yield candidate.axisView;
        }
        yield* Object.values(this.legends);
        yield* Object.values(this.gridLines);
        yield this.view;
        yield* Object.values(this.scrollbars);
        if (this.selectionRect) {
            yield this.selectionRect.view;
        }
        for (const overlay of this.rulerOverlays) {
            yield overlay.view;
        }
    }

    /**
     * Recreates GridChild-owned guide and generated chrome views.
     *
     * @param {{
     *     legendOwners?: import("../view.js").default[],
     *     legendFilter?: (legend: import("../legendView.js").default, owner: import("../view.js").default) => boolean
     * }} [options]
     */
    async syncGuideViews(options = {}) {
        this.#disposeAxisViews();
        await this.#initializeGeneratedOverlays();

        const { view, axes, gridLines } = this;
        const parentChromePolicy = view.getParentGridChromePolicy();
        /**
         * @param {import("../../scales/axisResolution.js").default} r
         * @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel
         */
        const getAxisPropsWithDefaults = (r, channel) => {
            const propsWithoutDefaults = r.getAxisProps();
            if (propsWithoutDefaults === null) {
                return;
            }

            const props = { ...propsWithoutDefaults };

            // Pick a default orient based on what is available.
            // This logic is needed for layer views that have independent axes.
            if (!props.orient) {
                // A local right axis turns into a top axis with an upright title.
                const orientations =
                    this.rotated && channel === "y"
                        ? CHANNEL_ORIENTS[channel].toReversed()
                        : CHANNEL_ORIENTS[channel];
                props.orient = orientations.find((orient) => !axes[orient]);
                if (!props.orient) {
                    throw new Error(
                        "No slots available for an axis! Perhaps a LayerView has more than two children?"
                    );
                }
            }

            if (!CHANNEL_ORIENTS[channel].includes(props.orient)) {
                throw new Error(
                    `Invalid axis orientation "${props.orient}" on channel "${channel}"!`
                );
            }

            return props;
        };

        /**
         * @param {import("../../scales/axisResolution.js").default} r
         * @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel
         * @param {import("../view.js").default} axisParent
         */
        const createAxis = async (r, channel, axisParent) => {
            const props = getAxisPropsWithDefaults(r, channel);

            if (props) {
                if (axes[props.orient] && !this.allowDuplicateAxes()) {
                    throw new Error(
                        `An axis with the orient "${props.orient}" already exists!`
                    );
                }

                const axisView = new AxisView(
                    props,
                    r,
                    this.layoutParent.context,
                    this.layoutParent,
                    axisParent,
                    {
                        labelClipPolicy: this.getAxisLabelClipPolicy(
                            channel,
                            view
                        ),
                    }
                );
                if (axisView.axisProps.gridExtent === "container") {
                    throw new Error(
                        `gridExtent "container" requires a shared ${channel} axis on a concat.`
                    );
                }
                axes[props.orient] ??= axisView;
                this.axisCandidates.push({
                    axisView,
                    channel,
                    orient: props.orient,
                    resolution: r,
                });
                await axisView.initializeChildren();
            }
        };

        /**
         * @param {import("../../scales/axisResolution.js").default} r
         * @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel
         * @param {import("../view.js").default} axisParent
         */
        const createAxisGrid = async (r, channel, axisParent) => {
            if (r.hostView instanceof GridView && r.hostView.ownsGrid(channel))
                return;
            const props = getAxisPropsWithDefaults(r, channel);
            if (!props) {
                return;
            }

            const defaults = getConfiguredAxisDefaults(
                axisParent.getConfigScopes(),
                {
                    channel,
                    orient: props.orient,
                    type: /** @type {import("../../spec/channel.js").Type} */ (
                        r.scaleResolution.type
                    ),
                    style: props.style,
                }
            );
            const effectiveProps = {
                ...defaults,
                ...props,
            };

            if (effectiveProps.gridExtent === "container") {
                throw new Error(
                    'Set gridExtent "container" on the shared axis host.'
                );
            }

            if (effectiveProps.grid || effectiveProps.chromGrid) {
                const axisGridView = new AxisGridView(
                    effectiveProps,
                    r.scaleResolution.type,
                    this.layoutParent.context,
                    this.layoutParent,
                    axisParent
                );
                gridLines[props.orient] = axisGridView;
                await axisGridView.initializeChildren();
            }
        };

        if (parentChromePolicy.axes) {
            for (const channel of primaryPositionalChannels) {
                if (!view.needsAxes[channel]) {
                    continue;
                }

                const axisResolution = this.getAxisResolutionForAxis(channel);
                if (axisResolution) {
                    await createAxis(axisResolution, channel, view);
                }

                // Gridlines also follow axis resolutions caught by ancestors.
                if (
                    view.getConfiguredOrDefaultResolution(channel, "axis") !=
                    "excluded"
                ) {
                    const r = view.getAxisResolution(channel);
                    if (r) {
                        await createAxisGrid(r, channel, view);
                    }
                }
            }

            // Handle LayerView's possible independent axes
            if (view instanceof LayerView) {
                // Reserve explicit orientations before assigning free slots.
                for (const preferred of [true, false]) {
                    for (const layerChild of view) {
                        for (const [channel, r] of Object.entries(
                            layerChild.resolutions.axis
                        )) {
                            const props = r.getAxisProps();
                            if (props && Boolean(props.orient) === preferred) {
                                await createAxis(r, channel, layerChild);
                            }
                        }
                    }
                }

                // TODO: Axis grid
            }
        }

        await createLegendViews(
            this.legends,
            options.legendOwners ?? getLegendOwners(view),
            this.layoutParent,
            (owner, resolution) =>
                findLegendCollectionDeclaration(owner, resolution.channel) ===
                undefined,
            options.legendFilter
        );
    }

    /**
     * Allows subclasses such as SampleGridChild to keep multiple same-orient
     * axis candidates. Ordinary GridView behavior still rejects duplicates.
     *
     * @protected
     * @returns {boolean}
     */
    allowDuplicateAxes() {
        return false;
    }

    /**
     * Returns the axis resolution used for creating a rendered axis.
     * Subclasses may override this when the rendered child uses a resolution
     * caught by an ancestor.
     *
     * @protected
     * @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel
     */
    getAxisResolutionForAxis(channel) {
        return this.view.resolutions.axis[channel];
    }

    /**
     * @param {import("../../spec/axis.js").AxisOrient} orient
     * @returns {AxisCandidate | undefined}
     */
    getActiveAxisCandidate(orient) {
        // Later candidates win, matching the existing layer draw order.
        return this.axisCandidates
            .filter(
                (candidate) =>
                    candidate.orient === orient &&
                    candidate.resolution.isVisible()
            )
            .at(-1);
    }

    /**
     * Disposes GridChild-owned controllers and generated guide views.
     */
    dispose() {
        this.#disposeControllers();
        this.#disposeAxisViews();
    }

    #disposeControllers() {
        for (const controller of this.#controllers) {
            controller.dispose();
        }
        this.#controllers = [];
    }

    /**
     * Disposes axis and gridline views so axes can be recreated safely.
     */
    #disposeAxisViews() {
        for (const candidate of this.axisCandidates) {
            candidate.axisView.disposeSubtree();
        }

        for (const gridView of Object.values(this.gridLines)) {
            gridView.disposeSubtree();
        }

        disposeLegendViews(this.legends);

        this.axes = {};
        this.axisCandidates = [];
        this.gridLines = {};
        this.legends = {};
    }

    /**
     * @param {import("../../spec/channel.js").PrimaryPositionalChannel} channel
     * @param {import("../view.js").default} view
     * @returns {import("../axisView.js").AxisLabelClipPolicy}
     */
    getAxisLabelClipPolicy(channel, view) {
        const configuredPolicy = view.options.axisLabelClipPolicy?.[channel];
        if (configuredPolicy) {
            return configuredPolicy;
        }

        const scaleType = view
            .getScaleResolution(channel)
            ?.getResolvedScaleType();
        if (scaleType === "band" || scaleType === "point") return "anchor";

        return (channel === "x" &&
            (view.spec.viewportWidth != null ||
                this.layoutParent.spec.viewportWidth != null)) ||
            (channel === "y" &&
                (view.spec.viewportHeight != null ||
                    this.layoutParent.spec.viewportHeight != null))
            ? "anchor"
            : "pixel";
    }

    /** @param {GridChild["axes"]} [axes] */
    getOverhang(axes = this.axes) {
        // Axes and overhang should be mutually exclusive, so we can just add them together
        return applyOverhangConfig(
            getGuideOverhang(axes, this.legends)
                .add(this.title?.getOverhang() ?? Padding.zero())
                .add(this.view.getOverhang()),
            this.view.spec.overhang,
            this.view.getStructuralOverhang()
        );
    }

    /**
     * Resolves width- or height-constrained legend wrapping.
     *
     * @param {number} width
     * @param {number} height
     * @returns {boolean}
     */
    prepareLegendLayoutSize(width, height) {
        return prepareLegendLayoutSize(
            this.legends,
            width,
            height,
            this.view.hasAspectRatioPlots()
        );
    }

    /**
     * Returns the view-owned part of overhang after applying the view's
     * reservation policy. Local guide overhang is placed in separate grid
     * slots and is therefore not included here.
     *
     * @returns {Padding}
     */
    getViewOverhang() {
        return applyOverhangConfig(
            this.view.getOverhang(),
            this.view.spec.overhang,
            this.view.getStructuralOverhang()
        );
    }

    /** @param {Rectangle} [viewport] */
    getAxisCoords(viewport = this.coords) {
        return viewport.shrink(this.getViewOverhang());
    }

    getTitleZindex() {
        return this.title?.titleSpec.zindex ?? 1;
    }

    /**
     * @param {import("../renderingContext/viewRenderingContext.js").default} context
     * @param {Rectangle} viewportCoords
     * @param {import("../../types/rendering.js").RenderingOptions} options
     * @param {GridChild["axes"]} [axes]
     * @param {Rectangle} [marginBounds]
     */
    arrangeTitle(
        context,
        viewportCoords,
        options,
        axes = this.axes,
        marginBounds
    ) {
        if (!this.title) return;

        const { titleSpec } = this.title;
        const plot =
            titleSpec.frame === "bounds"
                ? viewportCoords
                : this.view.getTitlePlotCoords(
                      viewportCoords,
                      context.getDevicePixelRatio()
                  );
        const guides = viewportCoords.expand(
            getGuideOverhang(axes, this.legends)
        );
        // A standalone child (e.g. SampleView) has only its own reserved margin.
        if (titleSpec.frame === "margin" && !marginBounds) {
            marginBounds = guides.expand(this.title.getOverhang());
        }
        this.title.arrange(
            context,
            getTitleCoords(plot, guides, titleSpec, marginBounds),
            options
        );
    }

    /** @param {GridChild["axes"]} [axes] */
    getOverhangAndPadding(axes = this.axes) {
        return this.getOverhang(axes).add(this.view.getPadding());
    }
}
