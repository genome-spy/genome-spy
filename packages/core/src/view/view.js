import { refreshMeasurements } from "./layout/measure.js";
import {
    clampSize,
    getSizeDefMinPx,
    parseSizeDef,
    isSizeDef,
    isStepSize,
    FlexDimensions,
    ZERO_FLEXDIMENSIONS,
} from "./layout/flexLayout.js";
import Padding from "./layout/padding.js";
import { isArray, isNumber, isString, span } from "vega-util";
import { scaleLog } from "d3-scale";
import { getPrimaryChannel } from "../encoder/channels.js";
import { isFieldDef } from "../encoder/channelDef.js";
import { concatUrl } from "../utils/url.js";
import { isDiscrete, bandSpace } from "vega-scale";
import ViewError from "./viewError.js";
import ViewParamRuntime from "../paramRuntime/viewParamRuntime.js";
import { collectConfiguredDomainExprRefs } from "../scales/domainExpressions.js";
import { isExprRef } from "../paramRuntime/exprRef.js";
import { InternMap } from "internmap";
import facetKey from "../data/columnar/facetKey.js";
import { endWithSlash } from "../utils/addBaseUrl.js";
import {
    getConfiguredStyleConfig,
    getConfiguredTitle,
} from "../config/styleUtils.js";
import { normalizeConfig } from "../config/resolveConfig.js";
import { mergeConfigs, mergeConfigScopes } from "../config/mergeConfig.js";
import {
    clipViewBounds,
    normalizeClipOptions,
} from "./renderingContext/clipOptions.js";
import { isInChromeSubtree, setChromeOverride } from "./viewChrome.js";
import { getPostScaleParams } from "./postScaleParams.js";
import {
    getTriangleDirection,
    TRIANGLE_ASPECT_PARAM,
} from "./triangleProjection.js";
import { analyzeExpression } from "../utils/expression.js";
import { getOutputDeclarations } from "./transformOutputDeclarations.js";
import { NamedDataScope } from "../data/namedDataScope.js";
import { bindMetadata } from "../data/sources/sourceMetadata.js";
import { annotateSpecError } from "../utils/specError.js";
import { warnOnce } from "../utils/warning.js";
import { VISIT_SKIP, VISIT_STOP } from "./visit.js";

export { isStepSize, VISIT_SKIP, VISIT_STOP };

// TODO: View classes have too many responsibilities. Come up with a way
// to separate the concerns. However, most concerns are tightly tied to
// the hierarchy, which makes the separation quite tricky.
// Separation of concerns would also make the code more easily testable.

/** @type {function(number):number} */
const defaultOpacityFunction = (parentOpacity) => parentOpacity;

/**
 * @typedef {typeof VISIT_SKIP | typeof VISIT_STOP | void} VisitResult
 *
 * @callback VisitorCallback
 * @param {View} view
 * @returns {VisitResult}
 *
 * @typedef {VisitorCallback & {
 *      postOrder?: function(View):void,
 *      beforeChildren?: function(View):void,
 *      afterChildren?: function(View):void}
 * } Visitor
 *
 * @typedef {object} BroadcastMessage
 * @prop {import("../genomeSpy.js").BroadcastEventType} type Broadcast type
 * @prop {any} [payload] Anything
 */

/**
 * Internal listener contract for view interactions.
 *
 * Listeners receive a single `Interaction` object. They are attached per
 * event type and may run either in the capture phase or in the bubbling
 * phase, depending on how the containing view routes the interaction.
 *
 * Ordinary pointer events are routed by container views, which may do hit
 * testing, scrollbar dispatch, zoom policy, or other view-specific work
 * before or after child propagation. In addition, `mouseenter` and
 * `mouseleave` are synthesized by `InteractionDispatcher` from changes in the
 * pointed view path.
 *
 * `stopPropagation()` prevents further routing to later views, but it does
 * not provide DOM-style stop-immediate semantics for sibling listeners on the
 * same view.
 *
 * @callback InteractionListener
 * @param {import("../utils/interaction.js").default} event
 */

/** @type {WeakSet<import("../paramRuntime/types.js").ParamRef<any>>} */
const layoutSizeRefs = new WeakSet();

/**
 * @param {import("../spec/view.js").ViewSpec["viewportHeight"]} value
 * @returns {value is Extract<import("../spec/view.js").ViewportSizeDef, {basis: "content"}>}
 */
function followsContent(value) {
    return (
        typeof value === "object" &&
        value !== null &&
        "basis" in value &&
        value.basis === "content"
    );
}

/** @param {import("../paramRuntime/exprRef.js").ExprRefFunction} expression */
function* expressionInputs(expression) {
    // Visit each derived parameter once in its original binding.
    const inputs = new Set([expression]);
    for (const input of inputs) {
        yield input;
        for (const ref of input.dependencies) {
            if (ref.definingExpression) inputs.add(ref.definingExpression);
        }
    }
}

/** @typedef {import("../types/viewContext.js").ViewOptions} ViewOptions */

/**
 * @typedef {object} ParentGridChromePolicy
 * @prop {boolean} axes
 * @prop {boolean} background
 */

/**
 * @template {import("../spec/view.js").ViewSpec} [TSpec=import("../spec/view.js").ViewSpec]
 */
export default class View {
    /** @type {TSpec} */
    spec;

    /** @type {NamedDataScope} */
    namedDataScope;

    /** @type {Set<import("../data/flowOutput.js").default>} */
    flowOutputs = new Set();

    /** @type {import("../spec/config.js").GenomeSpyConfig[]} */
    #configScopes;

    /** @type {import("../spec/config.js").StyleConfig | undefined} */
    #viewStyle;

    /** @type {string | undefined} */
    #defaultName;

    /** @type {Record<string, (function(BroadcastMessage):void)[]>} */
    #broadcastHandlers = {};

    /** @type {Record<string, InteractionListener[]>} */
    #capturingInteractionListeners = {};

    /** @type {Record<string, InteractionListener[]>} */
    #bubblingInteractionListeners = {};

    /** @type {(value: number) => void} */
    #widthSetter;

    /** @type {(value: number) => void} */
    #heightSetter;
    // TODO: Consider replacing param-backed layout size with built-in layout
    // signals. That would avoid width/height shadowing rules altogether.

    #aspectRatioHeight = 0;

    /** @type {(value: number) => void} */
    #triangleAspectSetter;

    /** @type {boolean} */
    #hasRendered = false;

    /** @type {boolean} */
    #hasLaidOut = false;

    /** @type {boolean | undefined} */
    #postScaleParamDataReady = undefined;

    /**
     * Names to resolve during post-scale configuration. Undefined marks completion.
     * @type {Set<string> | undefined}
     */
    #pendingPostScaleParams = new Set();

    /**
     * @type {function(number):number}
     */
    opacityFunction = defaultOpacityFunction;

    /**
     * @type {(() => void)[]}
     */
    #disposers = [];

    #disposed = false;

    /**
     * @type {"none" | "pending" | "ready"}
     */
    #dataInitializationState = "none";

    /**
     * @type {Map<string, import("../paramRuntime/types.js").ExprRefFunction>}
     */
    #sizeExprRefReaders = new Map();

    /**
     * Coords of the view for each facet, recorded during the last layout rendering pass.
     * Most views have only one facet, so the map is usually of size 1.
     *
     * @type {Map<any, import("./layout/rectangle.js").default>}
     */
    facetCoords = new InternMap([], facetKey);

    /**
     * Full coordinates of an arbitrary occurrence, before viewport clipping.
     * Used for scale sizing; visible coordinates remain in `facetCoords`.
     * @type {import("./layout/rectangle.js").default | undefined}
     */
    layoutCoords;

    /**
     * The latest arranged plot dimensions, in logical pixels.
     * @returns {Readonly<{width: number, height: number}> | undefined}
     */
    getPlotSize() {
        return this.layoutCoords;
    }

    /**
     *
     * @param {TSpec} spec
     * @param {import("../types/viewContext.js").default} context
     * @param {import("./containerView.js").default} layoutParent Parent that handles rendering of this view
     * @param {import("./view.js").default} dataParent Parent that provides data, encodings, and is used in scale resolution
     * @param {string} name
     * @param {ViewOptions} [options]
     *
     */
    constructor(spec, context, layoutParent, dataParent, name, options = {}) {
        if (!spec) {
            throw new Error("View spec must be defined!");
        }

        this.context = context;
        this.layoutParent = layoutParent;
        this.dataParent = dataParent;

        if (options.chrome) {
            setChromeOverride(this, "excludeSubtree");
        }

        this.#defaultName = name;
        this.spec = spec;
        this.namedDataScope = new NamedDataScope(this);

        if (dataParent && /** @type {any} */ (spec).theme !== undefined) {
            throw new Error(
                '"theme" is only supported at the root specification. Use "config" and "style" for subtree customization.'
            );
        }

        this.#configScopes = dataParent
            ? dataParent.getConfigScopes()
            : context.getBaseConfig().slice();
        const localScope = normalizeConfig(spec, context);
        if (localScope) this.#configScopes.push(localScope);

        if ("view" in spec && spec.view?.style) {
            this.#viewStyle = getConfiguredStyleConfig(
                this.#configScopes,
                spec.view.style
            );
        }

        this.resolutions = {
            /**
             * Channel-specific scale resolutions
             * @type {Partial<Record<import("../spec/channel.js").ChannelWithScale, import("../scales/scaleResolution.js").default>>}
             */
            scale: {},
            /**
             * Channel-specific axis resolutions
             * @type {Partial<Record<import("../spec/channel.js").PrimaryPositionalChannel, import("../scales/axisResolution.js").default>>}
             */
            axis: {},
            /**
             * Channel-specific legend resolutions.
             * @type {Partial<Record<import("../spec/channel.js").ChannelWithScale, import("../scales/legendResolution.js").default>>}
             */
            legend: {},
        };

        this.options = {
            inheritEncoding: false,
            layoutSizeParams: "own",
            ...options,
        };

        /**
         * Whether GridView or equivalent should draw axis and grid lines for this view.
         * TODO: Use view options for this.
         * @type {Record<import("../spec/channel.js").PrimaryPositionalChannel, boolean>}
         */
        this.needsAxes = { x: false, y: false };

        /** @type {ViewParamRuntime} */
        this.paramRuntime = new ViewParamRuntime(
            () => this.dataParent?.paramRuntime,
            (channel) => this.getScaleResolution(channel),
            context.animator,
            {
                settleTemporalUpdatesImmediately: true,
                onError: context.reportError,
                getSpecOrigin: context.getSpecOrigin,
            }
        );
        this.paramRuntime.setSelectionSource(this);

        if ("mark" in spec) {
            // TODO(v2.0): Remove this alias and its lazy-name plumbing after
            // bare zoomLevel compatibility ends.
            this.paramRuntime.registerLazyExpression(
                "zoomLevel",
                "zoomLevel()",
                () =>
                    warnOnce(
                        'The automatic zoomLevel parameter is deprecated. Use zoomLevel() or an explicit channel such as zoomLevel("x") instead.'
                    )
            );
        }

        this.setSourceMetadata = bindMetadata(spec.data, this.paramRuntime);

        for (const { transform, property, target } of getOutputDeclarations(
            spec.transform ?? []
        )) {
            if (transform.type === "publish") continue;
            try {
                if (typeof target === "string") {
                    this.paramRuntime.registerOutput(target);
                }
                const handle = this.paramRuntime.resolveOutput(target);
                if (handle.producerView)
                    throw new Error("Duplicate transform output producer.");
                handle.producerView = this;
                this.flowOutputs.add(handle);
            } catch (error) {
                throw annotateSpecError(
                    error,
                    this.paramRuntime.getSpecLocation(transform, [property])
                );
            }
        }

        if (getTriangleDirection(spec)) {
            this.#triangleAspectSetter = this.paramRuntime.allocateSetter(
                TRIANGLE_ASPECT_PARAM,
                0
            );
            layoutSizeRefs.add(
                this.paramRuntime.getParamRef(TRIANGLE_ASPECT_PARAM)
            );
        }
        const params = [
            ...(spec.params ?? []),
            ...(getPostScaleParams(spec) ?? []),
        ];
        if (this.options.layoutSizeParams !== "inherit") {
            // Expressions declared here must bind this view's automatic size
            // refs before child views can shadow them. Authored params take precedence.
            if (!params.some((param) => param.name === "width")) {
                this.#widthSetter = this.#createLayoutSizeSetter("width");
            }
            if (!params.some((param) => param.name === "height")) {
                this.#heightSetter = this.#createLayoutSizeSetter("height");
            }
        }

        try {
            if (params.length) this.#initializeParams(params);
        } catch (error) {
            // The factory cannot dispose a view whose constructor never returned.
            this.paramRuntime.dispose();
            throw error;
        }
    }

    /** @param {import("../spec/parameter.js").Parameter[]} params */
    #initializeParams(params) {
        const runtime = this.paramRuntime;
        const pending = this.#pendingPostScaleParams;
        /** @type {Map<string, string[]>} */
        const consumers = new Map();

        // Reserve all local names before binding expressions. Control order
        // follows registration, even when dependencies resolve in reverse.
        for (const param of params) {
            const defer = isExprRef(param) && param.push !== "outer";
            runtime.registerParam(param, { defer });
            if (defer) consumers.set(param.name, []);
        }

        for (const param of params) {
            if (!isExprRef(param)) continue;
            const { usesScaleHelper, globals } = this.#analyzeExpression(param);
            // Outer aliases retain syntax checks but own no expression.
            if (param.push === "outer") continue;

            if (usesScaleHelper) pending.add(param.name);
            for (const input of globals) {
                const local = consumers.get(input);
                if (local) local.push(param.name);
                else if (runtime.isPendingParam(input)) pending.add(param.name);
            }
        }

        // Set iteration visits newly added consumers once. Only classify the
        // phase here. ParamStore resolves dependencies and detects cycles.
        for (const input of pending) {
            for (const name of consumers.get(input)) pending.add(name);
        }
        for (const name of consumers.keys()) {
            if (!pending.has(name)) runtime.getValue(name);
        }
    }

    /** @param {import("../spec/parameter.js").ExprRef} expr */
    #analyzeExpression(expr) {
        return analyzeExpression(
            expr.expr,
            this.paramRuntime.getSpecLocation(expr, ["expr"])
        );
    }

    /**
     * @param {"width" | "height"} name
     * @returns {(value: number) => void}
     */
    #createLayoutSizeSetter(name) {
        if (
            this.paramRuntime.hasLocalParam(name) ||
            (this.options.layoutSizeParams != "force" &&
                this.paramRuntime.hasConfiguredParamInScopeChain(name))
        ) {
            return undefined;
        }

        const setter = this.paramRuntime.allocateSetter(name, 0);
        layoutSizeRefs.add(this.paramRuntime.getParamRef(name));
        return setter;
    }

    /**
     * Effective view name. Equals the explicit name (`spec.name`) when provided,
     * otherwise falls back to an auto-generated default name.
     */
    get name() {
        return this.spec.name ?? this.#defaultName;
    }

    /**
     * The explicit name from the spec (`spec.name`), if any.
     */
    get explicitName() {
        return this.spec.name;
    }

    /**
     * Z-order among sibling views in a composition.
     *
     * @returns {number}
     */
    getZindex() {
        return this.spec.zindex ?? 0;
    }

    /**
     * The auto-generated default name that was assigned by the parent/factory.
     * Intended for debugging only.
     */
    get defaultName() {
        return this.#defaultName;
    }

    getConfig() {
        return mergeConfigs(this.#configScopes);
    }

    getCursorSpec() {
        return this.spec.cursor;
    }

    getCursor() {
        const cursor = this.getCursorSpec();
        return isExprRef(cursor)
            ? this.paramRuntime.evaluateAndGet(cursor)
            : cursor;
    }

    /**
     * @param {() => void} listener
     * @param {(disposer: () => void) => void} [registerDisposer]
     */
    watchCursor(listener, registerDisposer) {
        const cursor = this.getCursorSpec();
        if (!isExprRef(cursor)) {
            return;
        }

        this.paramRuntime.watchExpression(cursor, listener, {
            scopeOwned: false,
            registerDisposer,
        });
    }

    getConfigScopes() {
        return this.#configScopes.slice();
    }

    /**
     * Returns the coords of the view. If view has been faceted, returns the coords
     * of an arbitrary facet. If all or specific facet coords are needed, use `facetCoords`.
     *
     * @returns {import("./layout/rectangle.js").default}
     */
    get coords() {
        return this.placementBounds?.snapshot();
    }

    /** Bounds reference for layout and retained placements. */
    get placementBounds() {
        return this.facetCoords.values().next().value;
    }

    getPadding() {
        return Padding.createFromConfig(this.spec.padding);
    }

    /**
     * Returns the extent of guides and surrounding panels beyond the plot area.
     *
     * @returns {Padding}
     */
    getOverhang() {
        return Padding.zero();
    }

    /**
     * Occupied panels included in overhang, whose reservation cannot be
     * suppressed by the chrome-only `overhang` configuration.
     * @returns {Padding}
     */
    getStructuralOverhang() {
        return Padding.zero();
    }

    /**
     * Flex reservations outside the central plot, allocated in separate slots.
     * @param {import("../spec/channel.js").PrimaryPositionalChannel} channel
     * @returns {{ before: import("./layout/flexLayout.js").SizeDef, after: import("./layout/flexLayout.js").SizeDef }}
     */
    getStructuralSizeDefs(channel) {
        const overhang = this.getStructuralOverhang();
        return {
            before: { px: overhang[channel === "x" ? "left" : "top"] },
            after: { px: overhang[channel === "x" ? "right" : "bottom"] },
        };
    }

    /**
     * Plotting interval exported to an alignment-aware parent. Structural
     * insets are included in getOverhang() alongside external chrome.
     * @param {import("../spec/channel.js").PrimaryPositionalChannel} channel
     * @returns {{ size: import("./layout/flexLayout.js").SizeDef, before: number, after: number }}
     */
    getAlignment(channel) {
        const dimension = channel === "x" ? "width" : "height";
        return {
            size: this.getViewportSize().subtractPadding(this.getOverhang())[
                dimension
            ],
            before: 0,
            after: 0,
        };
    }

    /** @param {import("../spec/channel.js").PrimaryPositionalChannel} _channel */
    getAlignmentCoords(_channel) {
        return this.placementBounds.shrink(this.getOverhang());
    }

    /**
     * Returns the plot frame for a title anchored to the allocated viewport.
     * Use the view's own insets even when its parent collapses their reservation.
     * @param {import("./layout/rectangle.js").default} viewportCoords
     * @param {number} _devicePixelRatio
     */
    getTitlePlotCoords(viewportCoords, _devicePixelRatio) {
        return viewportCoords.shrink(this.getOverhang());
    }

    /** @returns {{ view: View, coords: import("./layout/rectangle.js").default, chrome: boolean }[]} */
    getLayoutFootprints() {
        return [
            {
                view: this,
                coords: this.placementBounds.shrink(this.getOverhang()),
                chrome: false,
            },
        ];
    }

    /**
     * Returns true if the view has explicit viewport size specified and should be
     * scrollable.
     *
     * @returns {boolean}
     */
    isScrollable() {
        return (
            this.spec.viewportWidth != null || this.spec.viewportHeight != null
        );
    }

    get aspectRatio() {
        return "aspectRatio" in this.spec ? this.spec.aspectRatio : undefined;
    }

    /** @internal */
    hasAspectRatioPlots() {
        return this.aspectRatio !== undefined;
    }

    /** @param {number} height Plot height measured from the allocated width. */
    setAspectRatioHeight(height) {
        if (height === this.#aspectRatioHeight) {
            return false;
        }

        this.#aspectRatioHeight = height;
        refreshMeasurements();
        return true;
    }

    /**
     * Returns the configured size, if present. Otherwise a computed or default
     * height is returned.
     *
     * @returns {FlexDimensions}
     */
    getSize() {
        return this.isConfiguredVisible()
            ? new FlexDimensions(
                  this.#getDimensionSize("width"),
                  this.aspectRatio === undefined
                      ? this.#getDimensionSize("height")
                      : { px: this.#aspectRatioHeight, grow: 0 }
              )
            : ZERO_FLEXDIMENSIONS;
    }

    /**
     * @returns {FlexDimensions}
     */
    getViewportSize() {
        if (!this.isScrollable()) {
            return this.getSize();
        }

        if (!this.isConfiguredVisible()) {
            return ZERO_FLEXDIMENSIONS;
        }

        const size = this.getScrollContentSize();
        return new FlexDimensions(
            this.#getViewportDimension("viewportWidth", size.width),
            this.#getViewportDimension("viewportHeight", size.height)
        );
    }

    /** Full scrollable extent shared by measurement and placement. */
    getScrollContentSize() {
        const size = this.getSize();
        const width = followsContent(this.spec.viewportWidth);
        const height = followsContent(this.spec.viewportHeight);
        if (!width && !height) return size;

        /** @param {"width" | "height"} dimension */
        const fixed = (dimension) => {
            const demand = size[dimension];
            if (demand.grow) {
                throw new ViewError(
                    `Content-based viewport requires a non-growing ${dimension}.`,
                    this
                );
            }
            return { px: getSizeDefMinPx(demand), grow: 0 };
        };

        return new FlexDimensions(
            width ? fixed("width") : size.width,
            height ? fixed("height") : size.height
        );
    }

    /**
     * @param {"viewportWidth" | "viewportHeight"} dimension
     * @param {import("./layout/flexLayout.js").SizeDef} content
     */
    #getViewportDimension(dimension, content) {
        const value = this.spec[dimension];
        return followsContent(value)
            ? { px: clampSize(content.px, value), grow: 0 }
            : (this.#getDimensionSize(dimension) ?? content);
    }

    /**
     * @param {"width" | "height" | "viewportWidth" | "viewportHeight"} dimension
     * @returns {"start" | "end"}
     */
    getViewportAnchor(dimension) {
        const value = this.spec[dimension];
        if (!value || typeof value !== "object" || !("anchor" in value)) {
            return "start";
        }

        if (dimension !== "viewportWidth" && dimension !== "viewportHeight") {
            throw new ViewError(
                "Anchors are supported only on viewport sizes.",
                this
            );
        }
        if (!isSizeDef(value) && !isExprRef(value) && !followsContent(value)) {
            throw new ViewError(
                "An anchored viewport must define a size.",
                this
            );
        }

        const anchor = value.anchor === undefined ? "start" : value.anchor;
        if (anchor !== "start" && anchor !== "end") {
            throw new ViewError(
                'Viewport anchor must be "start" or "end".',
                this
            );
        }
        return anchor;
    }

    /**
     * @param {"width" | "height" | "viewportWidth" | "viewportHeight"} dimension
     * @return {import("./layout/flexLayout.js").SizeDef}
     */
    #getDimensionSize(dimension) {
        const { value: dimensionValue, implicit } =
            this.#getDimensionValue(dimension);
        const value = this.resolveSizeValue(dimension, dimensionValue);
        const viewport =
            dimension == "viewportWidth" || dimension == "viewportHeight";

        if (isStepSize(value)) {
            if (viewport) {
                throw new ViewError(
                    `Cannot use step-based size with "${dimension}"!`,
                    this
                );
            }

            const stepSize = this.#resolveStepSizeExprRef(dimension, value);

            const scale = this.getScaleResolution(
                dimension == "width" ? "x" : "y"
            )?.getScale();

            if (scale) {
                if (!("sizeForStep" in scale)) {
                    throw new ViewError(
                        `Cannot use step-based size with "${scale.type}" scale!`,
                        this
                    );
                }

                const offsetChannel =
                    dimension == "width" ? "xOffset" : "yOffset";
                const offsetScale =
                    this.getScaleResolution(offsetChannel)?.getScale();
                const stepFor =
                    value.for ??
                    (offsetScale && isDiscrete(offsetScale.type)
                        ? "offset"
                        : "position");

                let effectiveStepSize = stepSize;
                if (stepFor == "offset") {
                    const paddingInner = scale.paddingInner?.() ?? 1;
                    if (paddingInner === 1) {
                        throw new ViewError(
                            "Offset-step sizing requires a primary scale with nonzero bandwidth.",
                            this
                        );
                    }
                    if (!offsetScale || !isDiscrete(offsetScale.type)) {
                        throw new ViewError(
                            `Cannot use ${dimension}.step.for = "offset" without a discrete ${offsetChannel} scale!`,
                            this
                        );
                    }

                    const discreteOffsetScale =
                        /** @type {import("d3-scale").ScaleBand<any>} */ (
                            offsetScale
                        );
                    const offsetSteps = bandSpace(
                        offsetScale.domain().length,
                        offsetScale.type === "point"
                            ? 1
                            : discreteOffsetScale.paddingInner(),
                        discreteOffsetScale.paddingOuter()
                    );
                    effectiveStepSize *= offsetSteps / (1 - paddingInner);
                }

                const px = scale.sizeForStep(effectiveStepSize);
                return { px: this.#rememberSizeDemand(dimension, px), grow: 0 };
            } else if (implicit) {
                // Vega-Lite treats a missing positional channel as one
                // discrete step. Keep explicit step sizes strict.
                return {
                    px: this.#rememberSizeDemand(dimension, stepSize),
                    grow: 0,
                };
            } else {
                throw new ViewError(
                    `Cannot use step-based size with "${dimension}"!`,
                    this
                );
            }
        } else {
            return (
                (value != null ? parseSizeDef(value) : undefined) ??
                (viewport ? undefined : { px: 0, grow: 1 })
            );
        }
    }

    /**
     * @param {"width" | "height" | "viewportWidth" | "viewportHeight"} dimension
     * @returns {{ value: "container" | number | import("../spec/view.js").SizeDef | import("../spec/view.js").Step | import("../spec/parameter.js").ExprRef | undefined, implicit: boolean }}
     */
    #getDimensionValue(dimension) {
        const value = this.spec[dimension];
        if (value != null) {
            return { value, implicit: false };
        }

        const viewport =
            dimension == "viewportWidth" || dimension == "viewportHeight";
        if (viewport) {
            return { value, implicit: false };
        }

        return {
            value: this.#getConfiguredDefaultSize(
                /** @type {"width" | "height"} */ (dimension)
            ),
            implicit: true,
        };
    }

    /**
     * @param {"width" | "height"} dimension
     * @returns {import("../spec/view.js").ViewSize | undefined}
     */
    #getConfiguredDefaultSize(dimension) {
        if (isInChromeSubtree(this)) {
            return undefined;
        }

        const styled = this.#viewStyle?.[dimension];
        if (styled !== undefined) return styled;

        /** @type {import("../spec/config.js").ViewConfig | undefined} */
        const viewConfig = mergeConfigScopes(
            this.#configScopes.map(({ view }) => ({ view }))
        ).view;
        if (!viewConfig) {
            return undefined;
        }

        const channel = dimension == "width" ? "x" : "y";
        const scaleType =
            this.getScaleResolution(channel)?.getResolvedScaleType();
        if (scaleType && !isDiscrete(scaleType)) {
            return dimension == "width"
                ? viewConfig.continuousWidth
                : viewConfig.continuousHeight;
        } else {
            return (
                (dimension == "width"
                    ? viewConfig.discreteWidth
                    : viewConfig.discreteHeight) ??
                (viewConfig.step !== undefined
                    ? { step: viewConfig.step }
                    : undefined)
            );
        }
    }

    /**
     * Resolves scalar ExprRefs used in view sizing. Size ExprRefs are
     * registered before layout so repeated size queries do not compile new
     * expression functions.
     *
     * @param {"width" | "height" | "viewportWidth" | "viewportHeight"} dimension
     * @param {"container" | number | import("../spec/view.js").SizeDef | import("../spec/view.js").Step | import("../spec/parameter.js").ExprRef | undefined} value
     * @returns {"container" | number | import("../spec/view.js").SizeDef | import("../spec/view.js").Step | undefined}
     */
    resolveSizeValue(dimension, value) {
        this.getViewportAnchor(dimension);
        if (!isExprRef(value)) {
            return value;
        }

        const resolvedValue = this.#readSizeExprRef(dimension)();

        if (isFiniteNumber(resolvedValue) || resolvedValue === "container") {
            return this.#rememberSizeDemand(dimension, resolvedValue);
        }

        throw new ViewError(
            `"${dimension}" ExprRef must resolve to a finite number or "container"!`,
            this
        );
    }

    #registerSizeExpressions() {
        for (const dimension of /** @type {const} */ ([
            "width",
            "height",
            "viewportWidth",
            "viewportHeight",
        ])) {
            const { value } = this.#getDimensionValue(dimension);
            if (value && typeof value === "object" && "basis" in value) {
                if (
                    (dimension !== "viewportWidth" &&
                        dimension !== "viewportHeight") ||
                    value.basis !== "content" ||
                    "px" in value ||
                    "grow" in value ||
                    "step" in value ||
                    "expr" in value
                ) {
                    throw new ViewError(
                        "Invalid content-based viewport definition.",
                        this
                    );
                }
                const { minPx = 0, maxPx } = value;
                if (
                    !isFiniteNumber(minPx) ||
                    minPx < 0 ||
                    (maxPx !== undefined &&
                        (!isFiniteNumber(maxPx) || maxPx < minPx))
                ) {
                    throw new ViewError(
                        "Invalid content-based viewport bounds.",
                        this
                    );
                }
                this.getViewportAnchor(dimension);
                continue;
            }
            const source = isStepSize(value) ? value.step : value;
            if (!isExprRef(source)) continue;

            const read = this.paramRuntime.createExpression(source);
            if (
                ((dimension === "height" &&
                    followsContent(this.spec.viewportHeight)) ||
                    (dimension === "width" &&
                        followsContent(this.spec.viewportWidth))) &&
                expressionInputs(read).some((input) =>
                    input.dependencies.some((ref) => layoutSizeRefs.has(ref))
                )
            ) {
                throw new ViewError(
                    "Content-based viewport sizing cannot depend on layout parameters.",
                    this
                );
            }
            this.#sizeExprRefReaders.set(dimension, read);
            if (isExprRef(value)) {
                const { dependencies } = read;
                this.#observeSizeInputs(dimension, dependencies, read, true);
            }
        }
    }

    /** @type {Map<string, unknown>} Previous demand for reflow comparisons. */
    #sizeDemand = new Map();

    /**
     * Run after streaming and domain publications, before an effect can draw.
     * @param {string} dimension
     * @param {import("../paramRuntime/types.js").ParamRef<any>[]} deps
     * @param {() => unknown} read
     * @param {boolean} [waitForMeasure] Defer scalar observation until the first size query.
     */
    #observeSizeInputs(dimension, deps, read, waitForMeasure = false) {
        if (!deps.length) return;

        const update = () => {
            if (!this.isVisible()) {
                this.#sizeDemand.delete(dimension);
                return;
            }
            if (waitForMeasure && !this.#sizeDemand.has(dimension)) return;

            const previous = this.#sizeDemand.get(dimension);
            const next = read();
            if (previous !== next) {
                this.#sizeDemand.set(dimension, next);
                refreshMeasurements();
                this.context.requestLayoutReflow();
            }
        };
        for (const dep of deps) {
            this.registerDisposer(
                dep.subscribe(() => {
                    this.paramRuntime.requestUpdate(update, Number.MAX_VALUE);
                    if (dep.propagation === "sync")
                        this.paramRuntime.flushNow();
                })
            );
        }
        this.registerDisposer(() => this.paramRuntime.cancelUpdate(update));
    }

    /**
     * A direct measurement must not overwrite an established comparison.
     * @template {number | "container"} T
     * @param {string} dimension
     * @param {T} value
     */
    #rememberSizeDemand(dimension, value) {
        if (!this.#sizeDemand.has(dimension))
            this.#sizeDemand.set(dimension, value);
        return value;
    }

    /**
     * Whether the authored or configured size is step-based, without materializing scales.
     * @param {"width" | "height"} dimension
     * @param {boolean} offset Require the offset scale to contribute to the step size.
     */
    isStepSized(dimension, offset = false) {
        const { value } = this.#getDimensionValue(dimension);
        return isStepSize(value) && (!offset || value.for !== "position");
    }

    /**
     * @param {"width" | "height"} dimension
     * @param {import("../spec/channel.js").PrimaryPositionalChannel} channel
     */
    #observeStepSize(dimension, channel) {
        const { value, implicit } = this.#getDimensionValue(dimension);
        if (!isStepSize(value)) return;

        const resolution = this.getScaleResolution(channel);
        if (!resolution && !implicit) {
            throw new ViewError(
                "Cannot use 'step' size without a scale!",
                this
            );
        }

        const deps =
            this.#sizeExprRefReaders.get(dimension)?.dependencies.slice() ?? [];
        if (resolution) {
            deps.push(resolution.getMappingRef());
            if (value.for !== "position") {
                const offset = this.getScaleResolution(
                    dimension === "width" ? "xOffset" : "yOffset"
                );
                if (offset && isDiscrete(offset.getResolvedScaleType())) {
                    deps.push(offset.getMappingRef());
                }
            }
        }
        this.#observeSizeInputs(dimension, deps, () => {
            refreshMeasurements();
            return this.getSize()[dimension].px;
        });
    }

    /**
     * @param {"width" | "height" | "viewportWidth" | "viewportHeight"} dimension
     * @param {import("../spec/view.js").Step} value
     * @returns {number}
     */
    #resolveStepSizeExprRef(dimension, value) {
        const stepSize = isExprRef(value.step)
            ? this.#readSizeExprRef(dimension)()
            : value.step;

        if (isFiniteNumber(stepSize)) {
            return stepSize;
        }

        throw new ViewError(
            `"${dimension}.step" ExprRef must resolve to a finite number!`,
            this
        );
    }

    /**
     * @param {string} key
     * @returns {import("../paramRuntime/types.js").ExprRefFunction}
     */
    #readSizeExprRef(key) {
        const reader = this.#sizeExprRefReaders.get(key);
        if (!reader) {
            throw new ViewError(
                `"${key}" ExprRef was not registered before layout!`,
                this
            );
        }

        return reader;
    }

    get visibilityIsExpression() {
        return isExprRef(this.spec.visible);
    }

    /** @type {boolean | undefined} */
    visibilityOverride;

    isLocallyVisible() {
        return this.visibilityIsExpression
            ? this.isVisibleInSpec()
            : (this.visibilityOverride ??
                  this.context.isViewConfiguredVisible(this));
    }

    isConfiguredVisible() {
        return this.isLocallyVisible();
    }

    /** @type {import("../paramRuntime/types.js").ParamRef<boolean>} */
    #visibility;

    /**
     * @param {import("../paramRuntime/types.js").ExprRefFunction} expression
     * @param {import("../spec/parameter.js").ExprRef} visible
     */
    #validateVisibilityInputs(expression, visible) {
        for (const input of expressionInputs(expression)) {
            if (
                input.dependencies.some((ref) => layoutSizeRefs.has(ref)) ||
                input.scaleBindings.keys().some((kind) => kind !== "domain")
            ) {
                throw new ViewError(
                    "visible.expr supports parameters available before layout and domain().",
                    this
                ).withSpecLocation(visible, ["expr"]);
            }
            for (const resolution of input.scaleBindings.get("domain") ?? []) {
                const props = resolution.getViewLevelScaleProps()?.props;
                const fixedExtent = Array.isArray(props?.domain)
                    ? !collectConfiguredDomainExprRefs(props.domain).length
                    : props?.type === "locus" && props.domain === undefined;
                if (!fixedExtent || !resolution.isExplicitlyOwned()) {
                    throw new ViewError(
                        `visible.expr requires domain('${resolution.channel}') to read a typed view-level scale with a literal domain or a locus assembly extent.`,
                        this
                    ).withSpecLocation(visible, ["expr"]);
                }
            }
        }
    }

    isVisibleInSpec() {
        const visible = this.spec.visible ?? true;
        if (!isExprRef(visible)) return visible;
        if (this.#visibility) return this.#visibility.get();

        // Scale construction consults member visibility before domains are ready.
        const runtime = this.paramRuntime;
        if (this.#pendingPostScaleParams !== undefined) {
            const { usesScaleHelper, globals } =
                this.#analyzeExpression(visible);
            if (
                usesScaleHelper ||
                globals.some((name) => runtime.isPendingParam(name))
            ) {
                return false;
            }
        }

        const expression = runtime.createExpression(visible);
        this.#validateVisibilityInputs(expression, visible);
        this.#visibility = runtime.computed(
            "visible",
            expression.dependencies,
            () => {
                const value = expression();
                if (typeof value === "boolean") return value;
                throw new ViewError(
                    "visible.expr must return a boolean.",
                    this
                ).withSpecLocation(visible, ["expr"]);
            }
        );
        runtime.effect([this.#visibility], () =>
            this.context.requestVisibilityRefresh?.()
        );
        return this.#visibility.get();
    }

    /**
     * Returns the effective visibility of this view, e.g., whether this view
     * and all its ancestors are visible.
     *
     * When doing a depth-first traversal on the view hierarchy, it's best to
     * use `isConfiguredVisible()` instead of this method.
     *
     * @returns {boolean}
     */
    isVisible() {
        if (this.layoutParent && !this.layoutParent.isVisible()) return false;
        return this.isConfiguredVisible();
    }

    /**
     * Returns true if this view or any ancestor is marked as domain inert.
     *
     * @returns {boolean}
     */
    isDomainInert() {
        if (this.spec.domainInert) {
            return true;
        }

        const parent = this.dataParent;
        if (!parent) {
            return false;
        }

        return parent.isDomainInert();
    }

    /**
     * Resolve owner-local inputs that must be available before loaders run.
     * @returns {void | Promise<void>}
     * @internal
     */
    prepareData() {}

    /**
     * @returns {"none" | "pending" | "ready"}
     */
    getDataInitializationState() {
        return this.#dataInitializationState;
    }

    /**
     * Internal hook for lazy dataflow initialization.
     * Use only from flow initialization helpers to avoid inconsistent state.
     *
     * @param {"none" | "pending" | "ready"} state
     */
    _setDataInitializationState(state) {
        this.#dataInitializationState = state;
    }

    isDataInitialized() {
        return this.#dataInitializationState === "ready";
    }

    /**
     * Returns the effective opacity of this view, e.g., view's opacity multiplied
     * by opacities of its ancestors.
     *
     * TODO: Remove ancestor-opacity multiplication when the WebGL renderer is
     * retired. WebGL bakes effective view opacity into mark colors because it
     * cannot isolate and composite view scopes like Canvas2D and WebGPU.
     *
     * TODO: This method makes sense only in Unit and Layer views.
     *
     * @returns {number}
     */
    getEffectiveOpacity() {
        return this.opacityFunction(
            this.layoutParent?.getEffectiveOpacity() ?? 1.0
        );
    }

    /**
     * Returns this view's opacity without applying ancestor opacity.
     *
     * @returns {number}
     */
    getOpacity() {
        return this.opacityFunction(1.0);
    }

    /**
     * Whether this view introduces a local opacity transform.
     *
     * Unlike getOpacity(), this is stable across semantic zoom and reactive
     * expression updates and can therefore be used when compiling retained
     * rendering structure.
     */
    hasLocalOpacity() {
        return this.opacityFunction !== defaultOpacityFunction;
    }

    getPathString() {
        return this.getLayoutAncestors()
            .map((v) => v.name)
            .reverse()
            .join("/");
    }

    /**
     * @param {"dataParent" | "layoutParent"} prop
     * @returns {View[]}
     */
    #getAncestors(prop) {
        /** @type {View[]} */
        const ancestors = [];
        let view = /** @type {View} */ (this);
        do {
            ancestors.push(view);
            view = view[prop];
        } while (view);
        return ancestors;
    }

    /**
     * Returns the ancestor views, starting with this view.
     */
    getLayoutAncestors() {
        return this.#getAncestors("layoutParent");
    }

    /**
     * Returns the ancestor views, starting with this view.
     */
    getDataAncestors() {
        return this.#getAncestors("dataParent");
    }

    /**
     * Handles a broadcast message that is intended for the whole view hierarchy.
     *
     * @param {BroadcastMessage} message
     */
    handleBroadcast(message) {
        // TODO: message types should be constants
        for (const handler of this.#broadcastHandlers[message.type] || []) {
            handler(message);
        }
    }

    /**
     *
     * @param {string} type
     * @param {function(BroadcastMessage):void} handler
     * @returns {() => void}
     */
    _addBroadcastHandler(type, handler) {
        let handlers = this.#broadcastHandlers[type];
        if (!handlers) {
            handlers = [];
            this.#broadcastHandlers[type] = handlers;
        }
        handlers.push(handler);

        return () => {
            const currentHandlers = this.#broadcastHandlers[type];
            if (!currentHandlers) {
                return;
            }

            const index = currentHandlers.indexOf(handler);
            if (index >= 0) {
                currentHandlers.splice(index, 1);
            }
        };
    }

    /**
     * Invokes this view's listeners for the current interaction phase.
     *
     * This method does not route the event to children or parents. Container
     * subclasses implement that routing in `propagateInteraction(...)`
     * and call `handleInteraction(...)` when the current phase reaches
     * this view.
     *
     * @param {import("../utils/interaction.js").default} event
     * @param {boolean} capturing
     */
    handleInteraction(event, capturing) {
        if (capturing && event.type === "mousemove") {
            event.pointedViews.set(this, event.facetId);
        }

        const listenersByType = capturing
            ? this.#capturingInteractionListeners
            : this.#bubblingInteractionListeners;
        for (const listener of listenersByType[event.type] || []) {
            listener(event);
        }
    }

    /**
     * Registers an internal interaction listener.
     *
     * Interaction listeners are internal view-hierarchy hooks, not part of
     * the supported embed API. They receive the refactored `Interaction`
     * object directly, without the removed legacy `coords` argument.
     *
     * @param {string} type
     * @param {InteractionListener} listener
     * @param {boolean} [useCapture]
     */
    addInteractionListener(type, listener, useCapture) {
        const listenersByType = useCapture
            ? this.#capturingInteractionListeners
            : this.#bubblingInteractionListeners;
        let listeners = listenersByType[type];
        if (!listeners) {
            listeners = [];
            listenersByType[type] = listeners;
        }

        listeners.push(listener);
    }

    /**
     * Removes a previously registered interaction listener.
     *
     * @param {string} type
     * @param {InteractionListener} listener
     * @param {boolean} [useCapture]
     */
    removeInteractionListener(type, listener, useCapture) {
        const listenersByType = useCapture
            ? this.#capturingInteractionListeners
            : this.#bubblingInteractionListeners;
        let listeners = listenersByType?.[type];
        if (listeners) {
            const index = listeners.indexOf(listener);
            if (index >= 0) {
                listeners.splice(index, 1);
            }
        }
    }

    /**
     * Visits child views in depth-first order. Visitor's return value
     * controls the traversal.
     *
     * @param {Visitor} visitor
     * @returns {VisitResult}
     *
     */
    visit(visitor) {
        try {
            const result = visitor(this);

            if (visitor.postOrder) {
                visitor.postOrder(this);
            }

            if (result !== VISIT_STOP) {
                return result;
            }
        } catch (e) {
            // Augment the exception with the view
            e.view = this;
            throw e;
        }
    }

    /**
     * Get this view and all descendants in depth-first order.
     */
    getDescendants() {
        /** @type {View[]} */
        const descendants = [];
        this.visit((view) => {
            descendants.push(view);
        });
        return descendants;
    }

    /** @returns {import("../data/dataReadout.js").DataReadout | undefined} */
    getDataReadout() {
        return this.context.columnarBinding?.readout(this);
    }

    /** The loader declared by this view. */
    getDataSource() {
        return this.context.columnarBinding?.dataSource(this);
    }

    /** Scale domains that affect data produced for this view. */
    getDomainSensitiveScaleChannels() {
        return (
            this.context.columnarBinding?.getDomainSensitiveScaleChannels(
                this
            ) ?? new Set()
        );
    }

    get isDisposed() {
        return this.#disposed;
    }

    /**
     * Release resources owned by this view.
     */
    dispose() {
        this.#disposed = true;
        this.preparePresentation = undefined;
        this.context.columnarBinding?.disposeViews([this]);
        for (const disposer of this.#disposers) {
            disposer();
        }
        this.#disposers.length = 0;

        this.paramRuntime.dispose();
        this.namedDataScope.dispose();

        for (const output of this.flowOutputs) {
            output.producerView = undefined;
        }
        this.flowOutputs.clear();

        this.context.dataFlow.loadingStatusRegistry.invalidateIndicators();
    }

    /**
     * @param {() => void} disposer
     */
    registerDisposer(disposer) {
        this.#disposers.push(disposer);
    }

    /** Reject unsupported producer removal before any hierarchy or guide mutation. */
    assertCanDisposeSubtree() {
        const subtree = new Set(this.getDescendants());
        for (const view of subtree) {
            for (const output of view.flowOutputs) {
                if (output.owner && !subtree.has(output.owner)) {
                    throw new Error(
                        "Cannot remove a shared output producer while its owner survives."
                    );
                }
            }
        }
        this.context.columnarBinding?.assertCanDispose(subtree);
    }

    /**
     * Dispose owned scales before releasing views in post-order. Only failed
     * construction may skip the live output-dependency removal check.
     * @param {{checkDependencies?: boolean}} [options]
     */
    disposeSubtree({ checkDependencies = true } = {}) {
        if (checkDependencies) this.assertCanDisposeSubtree();
        this.context.columnarBinding?.disposeViews(this.getDescendants());
        /** @type {Visitor} */
        const visitor = (view) => {
            // Member removal must not reconfigure scales that are being torn down.
            for (const resolution of Object.values(view.resolutions.scale)) {
                resolution.dispose();
            }
        };
        visitor.postOrder = (view) => {
            view.dispose();
        };
        this.visit(visitor);
    }

    /**
     * Initializes remaining params that depend on resolved scales.
     * For example, multiscale stage wrappers use `domain('x')` to select a
     * detail level, but their child views create the x resolution later.
     */
    configurePostScaleParams() {
        const pendingParams = this.#pendingPostScaleParams;
        if (pendingParams === undefined) return;

        // Both size expressions and step mappings can read scale domains.
        // Bind them only after view-level scales and assemblies are ready.
        this.#registerSizeExpressions();
        this.#observeStepSize("width", "x");
        this.#observeStepSize("height", "y");

        if (pendingParams.size) {
            this.#postScaleParamDataReady = false;

            for (const name of pendingParams) {
                this.paramRuntime.getValue(name);
            }

            this.registerDisposer(
                this._addBroadcastHandler("subtreeDataReady", () => {
                    this.#postScaleParamDataReady = true;
                    this.#finalizePostScaleParams();
                })
            );
        }
        this.#pendingPostScaleParams = undefined;
    }

    /**
     * Called after all scales in the view hierarchy have been resolved.
     */
    configureViewOpacity() {
        // Only set the opacity function once. The idea is to allow custom functions
        // and prevent accidental overwrites.
        if (
            !this.opacityFunction ||
            this.opacityFunction === defaultOpacityFunction
        ) {
            this.opacityFunction = createViewOpacityFunction(this);
        }
    }

    /**
     * Marks view-owned params as ready for interactive updates.
     */
    finalizeParamRuntimeInitialization() {
        if (this.#postScaleParamDataReady === undefined) {
            this.paramRuntime.finalizeInitialization();
        } else {
            // These params additionally depend on initial layout and data;
            // other transitioned expressions currently finalize after scales.
            this.#finalizePostScaleParams();
        }
    }

    /**
     * ViewRenderingContext calls this method once for each view during each rendering
     * pass. The order is depth first, pre order.
     */
    /** @type {(() => void) | undefined} Prepares current presentation inputs. */
    preparePresentation;

    /** @type {(() => () => void) | undefined} Preserves presentation state across temporary layout. */
    preservePresentation;

    onBeforeRender() {
        if (!this.#hasRendered) {
            this.#hasRendered = true;
        }
    }

    hasRendered() {
        return this.#hasRendered;
    }

    /**
     * Recursively traverses the view hierarchy, computes the view coordinates,
     * and coordinates the mark rendering.
     *
     * @type {import("../types/rendering.js").ArrangeMethod}
     */
    arrange(context, coords, options = {}) {
        if (!this.layoutParent) {
            // Clear the whole tree once: hidden views are skipped below and
            // would retain stale dimensions in shared-scale axis-length queries.
            this.visit((view) => {
                view.layoutCoords = undefined;
            });
        }
        this.layoutCoords = coords;

        // TODO: When using sample faceting, all facets have the same coords.
        // It would be better to save only single coords with an `undefined` facetId.
        if (options.firstFacet) {
            this.facetCoords.clear();
        }
        // Picking and exported bounds are physical, including individual guides.
        const visible = clipViewBounds(coords, normalizeClipOptions(options));
        const frame = options.rotationFrame;
        this.facetCoords.set(
            options.facetId,
            frame ? visible.turnIn(frame) : visible
        );

        if (
            this.#widthSetter ||
            this.#heightSetter ||
            this.#triangleAspectSetter
        ) {
            const overhang = this.getOverhang();
            const rootPadding = this.layoutParent
                ? Padding.zero()
                : this.getPadding();

            const width = coords.width - overhang.width - rootPadding.width;
            const height = coords.height - overhang.height - rootPadding.height;
            this.#widthSetter?.(width);
            this.#heightSetter?.(height);
            this.#triangleAspectSetter?.(
                width > 0 && height > 0 ? height / width : 0
            );
        }

        this.#hasLaidOut = true;
        this.#finalizePostScaleParams();

        // override
    }

    #finalizePostScaleParams() {
        if (this.#postScaleParamDataReady && this.#hasLaidOut) {
            this.#postScaleParamDataReady = undefined;
            this.paramRuntime.finalizeInitialization();
        }
    }

    /**
     * Returns the encodings specified in this view combined with the inherited
     * encodings. However, this does not contain any defaults or inferred/adjusted/fixed
     * encodings. Those are available in Mark's encoding property.
     *
     * @return {import("../spec/channel.js").Encoding}
     */
    getEncoding() {
        const pe =
            this.dataParent && this.options.inheritEncoding
                ? this.dataParent.getEncoding()
                : {};
        const te = this.spec.encoding || {};

        /** @type {import("../spec/channel.js").Encoding} */
        const combined = {
            ...pe,
            ...te,
        };

        for (const [channel, channelDef] of Object.entries(combined)) {
            if (channelDef === null) {
                // Prevent propagation
                delete combined[channel];
            }
        }

        return combined;
    }

    /**
     * @param {View} [whoIsAsking] Passed to the immediate parent. Allows for
     *      selectively breaking the inheritance.
     * @return {function(object):any}
     */
    getFacetAccessor(whoIsAsking) {
        if (this.layoutParent) {
            return this.layoutParent.getFacetAccessor(this);
        }
    }

    /**
     * Returns the fields that should be used for partitioning the data for facets.
     *
     * @param {View} [whoIsAsking]
     * @returns {string[]}
     */
    getFacetFields(whoIsAsking) {
        const sampleFieldDef = this.getEncoding().sample;
        if (isFieldDef(sampleFieldDef)) {
            return [sampleFieldDef.field];
        } else if (!this.options.inheritEncoding) {
            return [];
        } else {
            return this.layoutParent?.getFacetFields(this);
        }
    }

    /**
     * Whether descendant marks need the sample-facet shader transform.
     * The owning layout view declares this explicitly; renderer resources are
     * carried separately in rendering options.
     * @returns {boolean}
     */
    usesSampleFacetRendering() {
        return this.layoutParent?.usesSampleFacetRendering() ?? false;
    }

    /**
     * Controls which decorations the parent GridView draws around this view.
     *
     * @returns {ParentGridChromePolicy}
     */
    getParentGridChromePolicy() {
        return {
            axes: true,
            background: true,
        };
    }

    /**
     * @param {import("../spec/channel.js").ChannelWithScale} channel
     */
    getScaleResolution(channel) {
        return this.#getResolution(channel, "scale");
    }

    /** @param {import("../spec/channel.js").PositionalChannel} channel */
    getAxisResolution(channel) {
        return this.#getResolution(channel, "axis");
    }

    /**
     * @template {"scale" | "axis"} T
     * @param {import("../spec/channel.js").ChannelWithScale} channel
     * @param {T} type
     * @returns {View["resolutions"][T][keyof View["resolutions"][T]]}
     */
    #getResolution(channel, type) {
        const primary = getPrimaryChannel(channel);
        for (const view of this.getDataAncestors()) {
            const resolution =
                view.resolutions[type][
                    /** @type {keyof View["resolutions"][T]} */ (primary)
                ];
            if (
                !resolution &&
                type === "scale" &&
                primary === "x" &&
                view.options.rotatedRoot
            ) {
                return view.dataParent.#getResolution("y", type);
            }
            if (resolution || view.isResolutionBoundary(primary))
                return resolution;
        }
    }

    /** @param {import("../spec/channel.js").Channel} channel */
    isResolutionBoundary(channel) {
        return (
            this.options.resolutionBoundaryChannels?.some(
                (boundary) => boundary === getPrimaryChannel(channel)
            ) ?? false
        );
    }

    /**
     * @param {import("../spec/channel.js").ChannelWithScale} channel
     */
    getLegendResolution(channel) {
        const primaryChannel =
            /** @type {import("../spec/channel.js").ChannelWithScale} */ (
                getPrimaryChannel(channel)
            );

        return this.getDataAncestors()
            .map((view) => view.resolutions.legend[primaryChannel])
            .find((resolution) => resolution);
    }

    /**
     * @param {import("../spec/channel.js").Channel | "default"} channel
     * @param {import("../spec/view.js").ResolutionTarget} resolutionType
     * @returns {import("../spec/view.js").LegendResolutionBehavior | import("../spec/view.js").ResolutionBehavior | undefined}
     */
    getConfiguredResolution(channel, resolutionType) {
        return this.spec.resolve?.[resolutionType]?.[channel];
    }

    /**
     * @param {import("../spec/channel.js").Channel} channel
     * @param {import("../spec/view.js").ResolutionTarget} resolutionType
     * @returns {import("../spec/view.js").LegendResolutionBehavior | import("../spec/view.js").ResolutionBehavior}
     */
    getConfiguredOrDefaultResolution(channel, resolutionType) {
        const configuredResolution =
            this.getConfiguredResolution(channel, resolutionType) ??
            this.getConfiguredResolution("default", resolutionType);

        if (configuredResolution) {
            return configuredResolution;
        } else if (resolutionType == "legend") {
            return this.getConfiguredOrDefaultResolution(channel, "scale");
        } else {
            return this.getDefaultResolution(channel, resolutionType);
        }
    }

    /**
     * @param {import("../spec/channel.js").Channel} channel
     * @param {import("../spec/view.js").ResolutionTarget} resolutionType
     * @returns {import("../spec/view.js").ResolutionBehavior}
     */
    getDefaultResolution(channel, resolutionType) {
        return "independent";
    }

    /**
     * @returns {string}
     */
    getBaseUrl() {
        return concatUrl(
            () => this.dataParent?.getBaseUrl(),
            endWithSlash(this.spec.baseUrl)
        );
    }

    /**
     * Returns `true` if this view and its children supports picking.
     */
    isPickingSupported() {
        return true;
    }

    getTitleText() {
        const title = this.spec.title;
        if (title == null) return;

        const text = isString(title)
            ? title
            : (title.text ??
              getConfiguredTitle(this.#configScopes, title).text);
        const value = isExprRef(text)
            ? this.paramRuntime.evaluateAndGet(text)
            : text;
        if (value == null || value === "") return;
        return String(value);
    }

    /**
     * Broadcasts a message to views that include the given (x, y) point.
     * This is mainly intended for mouse events.
     *
     * @param {import("../utils/interaction.js").default} event
     */
    propagateInteraction(event) {
        // Subclasses must implement proper handling
    }
}

/**
 *
 * @param {any} opacity
 * @returns {opacity is import("../spec/view.js").DynamicOpacity}
 */
function isDynamicOpacity(opacity) {
    return "unitsPerPixel" in opacity;
}

/**
 * Builds the effective opacity function for a view.
 *
 * TODO: Remove the parent-opacity argument when the WebGL renderer is retired
 * and make this function return local view opacity only. Hierarchical renderers
 * apply ancestor opacity by compositing view scopes.
 *
 * The resulting function multiplies parent opacity with one of:
 * 1. constant opacity (`number`)
 * 2. zoom-driven dynamic opacity (`DynamicOpacity`) that maps the current
 *    units-per-pixel metric through a log interpolation
 * 3. expression-driven opacity (`ExprRef`) that is evaluated reactively
 *
 * Dynamic opacity supports scale selection via `channel` (`x`, `y`, or
 * `"auto"`), where `"auto"` averages available x/y metrics.
 *
 * @param {View} view
 * @returns {function(number):number}
 */
function createViewOpacityFunction(view) {
    const opacityDef = "opacity" in view.spec ? view.spec.opacity : undefined;

    if (opacityDef !== undefined) {
        if (isNumber(opacityDef)) {
            return (parentOpacity) => parentOpacity * opacityDef;
        } else if (isDynamicOpacity(opacityDef)) {
            /**
             * @param {import("../spec/channel.js").PrimaryPositionalChannel} channel
             */
            const getScaleContext = (channel) => {
                const scaleResolution = view.getScaleResolution(channel);
                const scale = scaleResolution?.getScale();
                // Only works on linear scales
                if (["linear", "index", "locus"].includes(scale?.type)) {
                    return { scale, scaleResolution };
                }
            };

            const opacityValues = asFiniteNumberArray(
                opacityDef.values,
                "opacity.values",
                view
            );

            if (!isArray(opacityDef.unitsPerPixel)) {
                throw new ViewError(
                    '"opacity.unitsPerPixel" must be an array.',
                    view
                );
            }

            /** @type {function(number): number} */
            let interpolate = () => 1;

            /** @type {(() => number)[]} */
            let stopReaders = [];

            const updateInterpolator = () => {
                const rawUnitsPerPixel = asFiniteNumberArray(
                    stopReaders.map((readStop) => readStop()),
                    "opacity.unitsPerPixel",
                    view
                );

                const normalizedStops = normalizeDynamicOpacityStops(
                    rawUnitsPerPixel,
                    opacityValues,
                    view
                );

                const scale = scaleLog()
                    .domain(normalizedStops.unitsPerPixel)
                    .range(normalizedStops.values)
                    .clamp(true);

                interpolate = (value) => scale(value);
            };

            stopReaders = opacityDef.unitsPerPixel.map((stop) => {
                if (isExprRef(stop)) {
                    const fn = view.paramRuntime.watchExpression(stop, () => {
                        updateInterpolator();
                        view.context.animator.requestRender();
                    });
                    return () => fn(null);
                } else {
                    return () => stop;
                }
            });

            updateInterpolator();

            /**
             * @param {{ scale: any, scaleResolution: import("../scales/scaleResolution.js").default }} scaleContext
             */
            const getUnitsPerPixel = (scaleContext) => {
                const axisLength = scaleContext.scaleResolution.getAxisLength();
                const rangeSpan = axisLength || 1000;
                return span(scaleContext.scale.domain()) / rangeSpan;
            };

            /** @type {() => number} */
            let getMetric;

            if (opacityDef.channel === "auto") {
                const xScale = getScaleContext("x");
                const yScale = getScaleContext("y");

                if (xScale && yScale) {
                    getMetric = () =>
                        (getUnitsPerPixel(xScale) + getUnitsPerPixel(yScale)) /
                        2;
                } else if (xScale) {
                    getMetric = () => getUnitsPerPixel(xScale);
                } else if (yScale) {
                    getMetric = () => getUnitsPerPixel(yScale);
                } else {
                    throw new ViewError(
                        "Cannot find a resolved quantitative x or y scale for dynamic opacity!",
                        view
                    );
                }
            } else {
                const scaleContext = opacityDef.channel
                    ? getScaleContext(opacityDef.channel)
                    : (getScaleContext("x") ?? getScaleContext("y"));

                if (!scaleContext) {
                    throw new ViewError(
                        "Cannot find a resolved quantitative scale for dynamic opacity!",
                        view
                    );
                }

                getMetric = () => getUnitsPerPixel(scaleContext);
            }

            return (parentOpacity) => {
                return interpolate(getMetric()) * parentOpacity;
            };
        } else if (isExprRef(opacityDef)) {
            const fn = view.paramRuntime.watchExpression(opacityDef, () =>
                view.context.animator.requestRender()
            );
            return (parentOpacity) => fn(null) * parentOpacity;
        }
    }
    return defaultOpacityFunction;
}

/**
 * @param {number[]} unitsPerPixel
 * @param {number[]} values
 * @param {View} view
 */
function normalizeDynamicOpacityStops(unitsPerPixel, values, view) {
    if (!unitsPerPixel.length) {
        throw new ViewError(
            '"opacity.unitsPerPixel" must contain at least one stop.',
            view
        );
    }

    if (unitsPerPixel.length !== values.length) {
        throw new ViewError(
            '"opacity.unitsPerPixel" and "opacity.values" must have the same length.',
            view
        );
    }

    unitsPerPixel.forEach((value, index) => {
        if (value <= 0) {
            throw new ViewError(
                "Invalid opacity.unitsPerPixel value at index " +
                    index +
                    ". Stop values must be positive.",
                view
            );
        }
    });

    const pairs = unitsPerPixel.map((stop, index) => ({
        stop,
        value: values[index],
    }));
    pairs.sort((a, b) => b.stop - a.stop);

    const sortedUnits = pairs.map((pair) => pair.stop);
    const sortedValues = pairs.map((pair) => pair.value);

    for (let i = 1; i < unitsPerPixel.length; i++) {
        if (sortedUnits[i - 1] <= sortedUnits[i]) {
            throw new ViewError(
                '"opacity.unitsPerPixel" must be strictly decreasing.',
                view
            );
        }
    }

    return {
        unitsPerPixel: sortedUnits,
        values: sortedValues,
    };
}

/**
 * @param {unknown} value
 * @param {string} label
 * @param {View} view
 * @returns {number[]}
 */
function asFiniteNumberArray(value, label, view) {
    if (!isArray(value)) {
        throw new ViewError('"' + label + '" must evaluate to an array.', view);
    }

    return value.map((item, index) => {
        if (!isNumber(item) || !Number.isFinite(item)) {
            throw new ViewError(
                "Invalid " +
                    label +
                    " value at index " +
                    index +
                    ". Expected a finite number.",
                view
            );
        }

        return item;
    });
}

/**
 * @param {any} value
 * @returns {value is number}
 */
function isFiniteNumber(value) {
    return typeof value == "number" && Number.isFinite(value);
}
