import { withSelectionSource } from "../selection/selectionRecords.js";
import { validateNeighborDefinitions } from "./neighborScale.js";
import RectMark from "../marks/rect.js";
import RasterMark from "../marks/raster.js";
import ArrowMark from "../marks/arrow.js";
import PointMark from "../marks/point.js";
import RuleMark from "../marks/rule.js";
import RibbonMark from "../marks/ribbon.js";
import LinkMark from "../marks/link.js";
import TextMark from "../marks/text.js";

import { getEncoderDataAccessor } from "../encoder/encoder.js";
import { primaryPositionalChannels } from "../encoder/channels.js";
import View from "./view.js";
import {
    asSelectionConfig,
    createMultiPointSelection,
    createSinglePointSelection,
    isPointSelectionConfig,
    updateMultiPointSelection,
    clearPointSelection,
} from "../selection/selection.js";
import {
    resolveCategoryInput,
    updateCategorySelection,
} from "../selection/categorySelection.js";
import { getEncodingFieldDefs } from "../encoder/metadataChannels.js";
import { createAccessor } from "../encoder/accessor.js";
import {
    createEventPredicate,
    getEventFilterLocation,
} from "../utils/interactionConfig.js";
import { field } from "../utils/field.js";
import { resolveViewResolutions } from "./resolutionPlanner.js";
import { hasPlotSelectionInput } from "../paramRuntime/paramUtils.js";

/**
 *
 * @type {Record<import("../spec/mark.js").MarkType, typeof import("../marks/mark.js").default>}
 * TODO: Find a proper place, make extendible
 */
export const markTypes = {
    // @ts-ignore TODO: fix
    point: PointMark,
    // @ts-ignore
    rect: RectMark,
    // @ts-ignore TODO: fix
    raster: RasterMark,
    // @ts-ignore
    arrow: ArrowMark,
    // @ts-ignore
    rule: RuleMark,
    // @ts-ignore
    tick: RuleMark,
    // @ts-ignore
    link: LinkMark,
    // @ts-ignore
    ribbon: RibbonMark,
    // @ts-ignore
    text: TextMark,
};

/**
 * @template {import("../spec/view.js").UnitSpec} [TSpec=import("../spec/view.js").UnitSpec]
 * @extends {View<TSpec>}
 */
export default class UnitView extends View {
    /** @type {Map<import("../spec/channel.js").Channel, import("./neighborScale.js").NeighborBinding>} */
    neighborScales = new Map();

    /** @type {import("../scales/mappedNavigation.js").NavigationEdge | undefined} */
    navigationEdge;

    /** @param {"x" | "y"} axis */
    hasMixedScales(axis) {
        const secondary = axis === "x" ? "x2" : "y2";
        return (
            this.neighborScales.size > 0 &&
            !!this.mark.encoding[secondary] &&
            !("value" in this.mark.encoding[secondary]) &&
            this.getEncodingScaleResolution(axis) !==
                this.getEncodingScaleResolution(secondary)
        );
    }

    /** @param {import("../spec/channel.js").ChannelWithScale} channel */
    getEncodingScaleResolution(channel) {
        return (
            this.neighborScales.get(channel)?.resolution ??
            this.getScaleResolution(channel)
        );
    }

    /**
     * @typedef {import("../spec/channel.js").Channel} Channel
     * @typedef {import("../spec/view.js").ResolutionTarget} ResolutionTarget
     * @typedef {((datum: import("../data/dataReadout.js").Datum) => import("../spec/channel.js").Scalar) & { fieldDef: import("../spec/channel.js").FieldDef}} FieldAccessor
     *
     */

    /**
     * @type {import("../types/encoder.js").Accessor[] | null}
     */
    #searchAccessors = null;

    /** @type {Map<import("../spec/parameter.js").CategorySelectionChannel, (datum: import("../data/dataReadout.js").Datum) => any>} */
    #categorySelectionAccessors = new Map();

    /** @type {Map<string, (event: import("../utils/interaction.js").default) => boolean>} */
    #pointSelectionInputs = new Map();

    /** Validate each explicitly authored interaction source after scale initialization. */
    validatePointSelectionSources() {
        for (const param of this.paramRuntime.paramConfigs.values()) {
            if (!("select" in param)) continue;
            const select = asSelectionConfig(param.select);
            if (select.type !== "point" || !select.encodings) continue;
            const component = select.encodings[0];
            const input = resolveCategoryInput(
                hasPlotSelectionInput(param)
                    ? this.mark.encoding
                    : this.mark.selectionEncoding,
                component,
                (channel) =>
                    this.getEncodingScaleResolution(channel)?.getScale()
            );
            this.#categorySelectionAccessors.set(component, field(input.field));
        }
    }

    /**
     *
     * @param {TSpec} spec
     * @param {import("../types/viewContext.js").default} context
     * @param {import("./containerView.js").default} layoutParent
     * @param {import("./view.js").default} dataParent
     * @param {string} name
     * @param {import("./view.js").ViewOptions} [options]
     */
    constructor(spec, context, layoutParent, dataParent, name, options) {
        super(spec, context, layoutParent, dataParent, name, options);

        this.spec = spec; // Set here again to keep types happy

        try {
            const Mark = markTypes[this.getMarkType()];
            if (Mark) {
                /** @type {import("../marks/mark.js").default} */
                this.mark = new Mark(this);
            } else {
                throw new Error(`No such mark: ${this.getMarkType()}`);
            }

            validateNeighborDefinitions(this, super.getEncoding());
            this.resolve();

            // Domain-inert linked scales have no collector publication to seed the
            // brush. Keep this startup bridge until that case has an owner boundary.
            this.registerDisposer(
                this._addBroadcastHandler("subtreeDataReady", () => {
                    for (const channel of primaryPositionalChannels) {
                        this.getScaleResolution(
                            channel
                        )?.syncLinkedSelectionFromDomain();
                    }
                })
            );

            this.needsAxes = { x: true, y: true };

            this.#setupPointSelection();
        } catch (error) {
            // The factory cannot own a view whose constructor never returned.
            this.disposeSubtree({ checkDependencies: false });
            throw error;
        }
    }

    #setupPointSelection() {
        for (const [name, param] of this.paramRuntime.paramConfigs) {
            if (!("select" in param) || !hasPlotSelectionInput(param)) {
                continue;
            }

            const source =
                typeof param.select === "object" ? param.select : undefined;
            const select = asSelectionConfig(
                param.select,
                "bind" in param ? param.bind : undefined
            );
            // Normalized config has eventConfig in "on"
            const eventConfig =
                /** @type {import("../spec/parameter.js").EventConfig} */ (
                    select.on
                );

            const clearEventConfig =
                /** @type {import("../spec/parameter.js").EventConfig} */ (
                    select.clear
                );

            if (isPointSelectionConfig(select)) {
                // Handle projection-free point selections

                const hoverSelection = ["mouseover", "pointerover"].includes(
                    eventConfig.type
                );
                /** @type {import("../types/selectionTypes.js").Selection | undefined} */
                let lastSelection;

                const setter = (
                    /** @type {any} */
                    selection
                ) => {
                    lastSelection = selection;
                    this.paramRuntime.setValue(name, selection);
                };

                const eventPredicate = createEventPredicate(
                    eventConfig,
                    getEventFilterLocation(this.paramRuntime, source, "on")
                );
                const inputEvent = hoverSelection
                    ? "mousemove"
                    : eventConfig.type;
                /** @param {import("../utils/interaction.js").default} event */
                const acceptsInput = (event) =>
                    event.type === inputEvent &&
                    eventPredicate(event.proxiedMouseEvent);
                this.#pointSelectionInputs.set(name, acceptsInput);

                const clearPredicate = createEventPredicate(
                    clearEventConfig,
                    getEventFilterLocation(this.paramRuntime, source, "clear")
                );

                const clearSelection = () => {
                    setter(clearPointSelection(select));
                };

                const listener = (
                    /** @type {import("../utils/interaction.js").default} */ event
                ) => {
                    if (!acceptsInput(event)) {
                        return;
                    }
                    const hit =
                        event.markHit === undefined
                            ? this.context.getCurrentHover()
                            : event.markHit;
                    const pickedView = hit?.mark?.unitView;
                    const datum = pickedView === this ? hit.datum : null;

                    // Let the picked layer update the shared parameter when
                    // it accepts this gesture. Siblings would otherwise clear it.
                    if (
                        !hoverSelection &&
                        pickedView &&
                        pickedView !== this &&
                        pickedView.paramRuntime.findRuntimeForParam(name) ===
                            this.paramRuntime.findRuntimeForParam(name) &&
                        pickedView.#pointSelectionInputs.get(name)?.(event)
                    ) {
                        return;
                    }

                    // Other layers may receive this move after the picked mark.
                    if (
                        hoverSelection &&
                        !datum &&
                        this.paramRuntime.findValue(name) !== lastSelection
                    ) {
                        return;
                    }

                    /** @type {any} */
                    let selection;

                    if (select.encodings) {
                        selection = updateCategorySelection(
                            this.paramRuntime.findValue(name),
                            datum
                                ? this.#categorySelectionAccessors.get(
                                      select.encodings[0]
                                  )(datum)
                                : undefined,
                            !!select.toggle && event.mouseEvent.shiftKey
                        );
                    } else if (select.toggle) {
                        const toggle = event.mouseEvent.shiftKey;

                        if (toggle) {
                            if (datum) {
                                const previousSelection =
                                    this.paramRuntime.findValue(name);
                                selection = updateMultiPointSelection(
                                    previousSelection,
                                    {
                                        toggle: [datum],
                                    }
                                );
                            }
                        } else {
                            selection = createMultiPointSelection(
                                datum ? [datum] : null
                            );
                        }
                    } else {
                        // Compare with current membership: an API write may
                        // have replaced or cleared the last interactive choice.
                        const previousSelection =
                            this.paramRuntime.findValue(name);
                        if (
                            datum !== previousSelection.datum ||
                            (hoverSelection &&
                                previousSelection !== lastSelection)
                        ) {
                            selection = createSinglePointSelection(datum);
                        }
                    }

                    if (selection !== undefined) {
                        if (datum && !select.encodings)
                            withSelectionSource(selection, this, datum);
                        setter(selection);
                    }
                };

                this.addInteractionListener(inputEvent, listener);
                if (
                    eventConfig.type === "wheel" ||
                    clearEventConfig?.type === "wheel"
                ) {
                    this.addInteractionListener("wheelclaimprobe", (event) => {
                        if (
                            event.wheelIntent !== "scroll" &&
                            ((eventConfig.type === "wheel" &&
                                eventPredicate(event.proxiedMouseEvent)) ||
                                (clearEventConfig?.type === "wheel" &&
                                    clearPredicate(event.proxiedMouseEvent)))
                        ) {
                            event.claimWheel(this, { smooth: false });
                        }
                    });
                }

                if (hoverSelection) {
                    // Hover selections are continuously derived from the picked
                    // mark. A sibling view receives subsequent mousemove events,
                    // so clear this view when the dispatcher detects that its
                    // pointed subtree has been left.
                    this.addInteractionListener("mouseleave", (event) => {
                        // Crossing cells keeps the shared view's hover selection.
                        // A new binding may already have published to the same
                        // outer parameter before this leave event is dispatched.
                        if (
                            !event.pointedViews.has(this) &&
                            this.paramRuntime.findValue(name) === lastSelection
                        ) {
                            clearSelection();
                        }
                    });
                }

                const clearHandledByHoverExit =
                    hoverSelection && clearEventConfig?.type === "mouseleave";
                if (clearEventConfig && !clearHandledByHoverExit) {
                    const clearListener = (
                        /** @type {import("../utils/interaction.js").default} */ event
                    ) => {
                        if (!clearPredicate(event.proxiedMouseEvent)) {
                            return;
                        }
                        clearSelection();
                    };

                    this.addInteractionListener(
                        clearEventConfig.type,
                        clearListener
                    );
                }
            }
        }
    }

    /**
     * @param {import("./renderingContext/viewRenderingContext.js").default} context
     * @param {import("./layout/rectangle.js").default} coords
     * @param {import("../types/rendering.js").RenderingOptions} [options]
     */
    arrange(context, coords, options = {}) {
        if (!this.isConfiguredVisible()) {
            return;
        }
        for (const { target } of this.neighborScales.values()) {
            if (!target.isConfiguredVisible()) return;
        }
        super.arrange(context, coords, options);

        context.pushView(this, coords);
        context.renderMark(this.mark, options);
        context.popView(this);
    }

    getMarkType() {
        return typeof this.spec.mark == "object"
            ? this.spec.mark.type
            : this.spec.mark;
    }

    getEncoding() {
        // The view may inherit encoding for a channel that is not supported by the mark.
        // Remove them to prevent any odd side effects.
        const encoding = super.getEncoding();

        const supportedChannels = this.mark.getSupportedChannels();
        for (const channel of Object.keys(encoding)) {
            if (channel === "key" || channel === "retain") {
                continue;
            }

            if (!supportedChannels.includes(channel)) {
                delete encoding[channel];
            }
        }

        return encoding;
    }

    /**
     * Pulls scales and axes up in the view hierarchy according to the resolution rules, using dataParents.
     * Legends are registered after scales so their resolution can refer to the source scale.
     *
     * @param {ResolutionTarget} [type] If not specified, both scales and axes are resolved.
     */
    resolve(type) {
        if (!type) {
            this.resolve("scale");
            this.resolve("axis");
            this.resolve("legend");
            return;
        }
        resolveViewResolutions(this, type);
    }

    /**
     * Returns an accessor that accesses a field or an evaluated expression,
     * if there is one.
     *
     * @param {Channel} channel
     */
    getDataAccessor(channel) {
        const encoders = this.mark.encoders;
        if (!encoders) {
            return undefined;
        }
        return encoders[channel]
            ? getEncoderDataAccessor(encoders[channel])
            : undefined;
    }

    /**
     * Returns data accessors configured for the `search` channel.
     *
     * @returns {import("../types/encoder.js").Accessor[]}
     */
    getSearchAccessors() {
        if (!this.#searchAccessors) {
            const definitions =
                getEncodingFieldDefs(this.getEncoding().search, "search") ?? [];
            this.#searchAccessors = definitions.map((definition) =>
                createAccessor("search", definition, this.paramRuntime)
            );
        }

        return this.#searchAccessors;
    }

    /**
     * Returns an accessor that returns a (composite) key for partitioning the data
     *
     * @param {View} [whoIsAsking]
     * @returns {function(object):any}
     */
    getFacetAccessor(whoIsAsking) {
        // TODO: Rewrite, call getFacetFields
        const sampleAccessor = this.getDataAccessor("sample");
        if (sampleAccessor) {
            return sampleAccessor;
        }

        return super.getFacetAccessor(this);
    }

    getZoomLevel() {
        /** @param {import("../spec/channel.js").ChannelWithScale} channel */
        const getZoomLevel = (channel) =>
            this.getEncodingScaleResolution(channel)?.getZoomLevel() ?? 1.0;

        return primaryPositionalChannels
            .map(getZoomLevel)
            .reduce((a, c) => a * c, 1);
    }

    /**
     * @param {import("../utils/interaction.js").default} event
     */
    propagateInteraction(event) {
        this.handleInteraction(event, true);
        event.target = this;

        if (event.stopped) {
            return;
        }

        this.handleInteraction(event, false);
    }

    /**
     * @param {string} channel
     * @param {ResolutionTarget} resolutionType
     * @returns {import("../spec/view.js").ResolutionBehavior}
     */
    getDefaultResolution(channel, resolutionType) {
        // This affects the sample aggregate views.
        return channel == "x" ? "shared" : "independent";
    }
}
