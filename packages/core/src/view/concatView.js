import {
    validateNeighborEdit,
    validateNeighborLayout,
} from "./neighborScale.js";
import { cloneWithSpecOrigin } from "../utils/specOrigin.js";
import {
    isConcatSpec,
    isHConcatSpec,
    isVConcatSpec,
} from "./viewSpecGuards.js";
import GridView from "./gridView/gridView.js";
import ContainerMutationHelper from "./containerMutationHelper.js";
import { getLegendResolutionOwners } from "./gridView/legendCollection.js";
import { syncViewGuideViews } from "./gridView/guideViewSync.js";
import { resolveLegendBindings } from "./legend/legendBinding.js";
import { moveArrayItem } from "../utils/arrayUtils.js";
import { isLayerSpec, isUnitSpec } from "./viewSpecGuards.js";
import { markViewAsNonAddressable } from "./viewSelectors.js";
import {
    getPrimaryChannel,
    getSecondaryChannel,
    isPositionalChannel,
} from "../encoder/channels.js";

/**
 * Creates a vertically or horizontally concatenated layout for children.
 *
 * @template {import("../spec/view.js").AnyConcatSpec} [TSpec=import("../spec/view.js").AnyConcatSpec]
 * @extends {GridView<TSpec>}
 */
export default class ConcatView extends GridView {
    /** @type {import("./layerView.js").default | undefined} */
    #annotationLayer;

    /** @type {Set<import("./unitView.js").default>} */
    neighborConsumers = new Set();

    /** @type {import("../types/rendering.js").ArrangeMethod} */
    arrange(context, coords, options) {
        super.arrange(context, coords, options);
        for (const consumer of this.neighborConsumers)
            validateNeighborLayout(consumer);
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
        super(
            spec,
            context,
            layoutParent,
            dataParent,
            name,
            isConcatSpec(spec)
                ? spec.columns
                : isVConcatSpec(spec)
                  ? 1
                  : Infinity,
            options
        );
    }

    /**
     * @override
     */
    async initializeChildren() {
        const childOptions = this.#getChildOptions();

        await this.createChildViews(
            this.#getChildSpecs().map((childSpec) =>
                this.context.createOrImportView(
                    childSpec,
                    this,
                    this,
                    this.getNextAutoName("grid"),
                    this.options.childSpecValidator,
                    childOptions
                )
            ),
            (children) => this.setChildren(children)
        );

        await this.#initializeAnnotationLayer();
    }

    /** @override */
    getAnnotationLayer() {
        return this.#annotationLayer;
    }

    async #initializeAnnotationLayer() {
        const channel = isVConcatSpec(this.spec)
            ? "x"
            : isHConcatSpec(this.spec)
              ? "y"
              : undefined;
        const annotationSpecs =
            isVConcatSpec(this.spec) || isHConcatSpec(this.spec)
                ? this.spec.annotate
                : undefined;
        if (!annotationSpecs?.length || !channel) {
            return;
        }

        const perpendicularChannel = channel === "x" ? "y" : "x";
        const layer = {
            layer: annotationSpecs.map((annotation) =>
                prepareAnnotationSpec(
                    cloneWithSpecOrigin(annotation),
                    channel,
                    perpendicularChannel
                )
            ),
            resolve: { scale: { [channel]: "forced" } },
        };

        this.#annotationLayer =
            /** @type {import("./layerView.js").default} */ (
                await this.context.createOrImportView(
                    layer,
                    this,
                    this,
                    this.getNextAutoName("annotation"),
                    undefined,
                    {
                        inheritEncoding: false,
                        layoutSizeParams: "inherit",
                    }
                )
            );
        markViewAsNonAddressable(this.#annotationLayer);
    }

    /**
     * Adds a child spec dynamically. Intended for post-initialization updates.
     *
     * Callers should prefer this over direct GridView insertion to ensure
     * dataflow initialization, axis wiring, and layout reflow are handled.
     *
     * @param {import("../spec/view.js").ViewSpec | import("../spec/view.js").ImportSpec} childSpec
     * @param {number} [index]
     * @returns {Promise<import("./view.js").default>}
     */
    async addChildSpec(childSpec, index) {
        return this.#getMutationHelper().addChildSpec(childSpec, index);
    }

    /**
     * Removes a child by index. Intended for post-initialization updates.
     *
     * @param {number} index
     */
    async removeChildAt(index) {
        await this.#getMutationHelper().removeChildAt(index);
    }

    /**
     * Moves a child within the concat container without recreating it.
     *
     * @param {number} fromIndex
     * @param {number} index Destination index after temporarily removing the child.
     * @returns {Promise<void>}
     */
    async moveChildAt(fromIndex, index) {
        const mutationHelper = this.#getMutationHelper();
        const children = this.children;
        moveArrayItem(children, fromIndex, index);
        validateNeighborEdit({ container: this, children });
        moveArrayItem(this.#getChildSpecs(), fromIndex, index);
        super.moveChildAt(fromIndex, index);
        // Reordering can move shared guide ownership without changing existing
        // child-local guides.
        const guideRoots = await this.#syncMutationGuideViews([]);
        await mutationHelper.initializeMutationViews(guideRoots);
        this.context.requestLayoutReflow();
    }

    /**
     * @param {import("../spec/channel.js").Channel} channel
     * @param {import("../spec/view.js").ResolutionTarget} resolutionType
     * @returns {import("../spec/view.js").ResolutionBehavior}
     */
    getDefaultResolution(channel, resolutionType) {
        if (resolutionType == "axis") {
            return "independent";
        }

        // Consider a typical uses case: a view that resembles a genome browser with multiple
        // tracks displaying/ genomic or protein coordinates. In these cases, the default
        // resolution for stacked tracks should be "shared".
        // For others, it should be "independent" to provide better compatibility with Vega-Lite.

        if (
            (isVConcatSpec(this.spec) && channel === "x") ||
            (isHConcatSpec(this.spec) && channel === "y")
        ) {
            return "shared";
        } else {
            return "independent";
        }
    }

    /** @override */
    isConfiguredVisible() {
        return (
            super.isConfiguredVisible() &&
            (!this.options.collapseWhenEmpty ||
                this.children.some((child) => child.isConfiguredVisible()))
        );
    }

    /**
     * @returns {(import("../spec/view.js").ViewSpec | import("../spec/view.js").ImportSpec)[]}
     */
    #getChildSpecs() {
        const spec = this.spec;
        return isConcatSpec(spec)
            ? spec.concat
            : isVConcatSpec(spec)
              ? spec.vconcat
              : spec.hconcat;
    }

    /** @returns {import("./view.js").ViewOptions} */
    #getChildOptions() {
        /** @type {import("./view.js").ViewOptions} */
        const options = {
            inheritEncoding: true,
            imposedAlignmentChannel: this.options.alignedChannel,
        };
        if (this.options.layoutSizeParams == "force") {
            options.layoutSizeParams = "force";
        }
        return options;
    }

    /**
     * @returns {ContainerMutationHelper}
     */
    #getMutationHelper() {
        return new ContainerMutationHelper(this, {
            specs: this.#getChildSpecs(),
            insertView: (view, index) => this.insertChildViewAt(view, index),
            removeView: (index) => super.removeChildAt(index),
            syncMutationGuideViews: (gridChild) =>
                this.#syncMutationGuideViews(gridChild ? [gridChild] : []),
            namePrefix: "grid",
            createViewOptions: this.#getChildOptions(),
            specValidator: this.options.childSpecValidator,
        });
    }

    /**
     * Refreshes this grid and ancestor grid-owned guides. An outer grid may
     * collect legends from a dynamically changed nested composition.
     *
     * @param {import("./gridView/gridChild.js").default[]} gridChildren
     * @returns {Promise<Set<GridView>>}
     */
    async #syncMutationGuideViews(gridChildren) {
        resolveLegendBindings(this);
        /** @type {Set<GridView>} */
        const guideRoots = new Set([this]);
        for (const ancestor of this.getDataAncestors()) {
            if (
                Object.values(ancestor.spec.resolve?.legend ?? {}).includes(
                    "collected"
                )
            ) {
                const host = ancestor
                    .getLayoutAncestors()
                    .find((view) => view instanceof GridView);
                if (host && !guideRoots.has(host)) {
                    await host.syncLegendViews();
                    guideRoots.add(host);
                }
            }
        }

        // An encoding can change a shared axis above the mutated concat.
        // Rebuild existing child guides only when grid ownership changes.
        let refresh;
        for (const host of this.getDataAncestors().toReversed()) {
            if (!(host instanceof ConcatView)) continue;
            const channel = isVConcatSpec(host.spec) ? "x" : "y";
            const owned = host.ownsGrid(channel);
            if (host === this) {
                await this.syncGuideViews({
                    gridChildren,
                    legendOwners: getLegendResolutionOwners(this),
                });
            } else if (owned || host.resolutions.axis[channel]) {
                await host.syncSharedAxes();
                guideRoots.add(host);
            }
            if (owned !== host.ownsGrid(channel)) refresh ??= host;
        }
        if (refresh) {
            await syncViewGuideViews(refresh);
        } else {
            for (const child of gridChildren)
                await syncViewGuideViews(child.view);
        }

        return guideRoots;
    }
}

/**
 * @param {import("../spec/view.js").UnitSpec | import("../spec/view.js").LayerSpec} prepared
 * @param {import("../spec/channel.js").PrimaryPositionalChannel} sharedChannel
 * @param {import("../spec/channel.js").PrimaryPositionalChannel} perpendicularChannel
 * @returns {import("../spec/view.js").UnitSpec | import("../spec/view.js").LayerSpec}
 */
function prepareAnnotationSpec(prepared, sharedChannel, perpendicularChannel) {
    if (!isUnitSpec(prepared) && !isLayerSpec(prepared)) {
        throw new Error(
            "Container annotations accept only unit or layer specifications."
        );
    }

    const resolveScale = prepared.resolve?.scale;
    const sharedResolution =
        resolveScale?.[sharedChannel] ?? resolveScale?.default;
    if (sharedResolution === "independent" || sharedResolution === "excluded") {
        throw new Error(
            `Container annotations cannot use an independent ${sharedChannel} scale.`
        );
    }

    if (
        prepared.scales?.[sharedChannel] !== undefined ||
        prepared.scales?.[perpendicularChannel] !== undefined
    ) {
        throw new Error(
            "Container annotations cannot override positional scale settings."
        );
    }

    if (prepared.encoding) {
        prepareAnnotationEncoding(
            prepared.encoding,
            sharedChannel,
            perpendicularChannel
        );
    }

    if (isLayerSpec(prepared)) {
        prepared.resolve = {
            ...prepared.resolve,
            scale: {
                ...prepared.resolve?.scale,
                [sharedChannel]: "forced",
            },
        };
        prepared.layer = prepared.layer.map((child) =>
            prepareAnnotationSpec(
                /** @type {import("../spec/view.js").UnitSpec | import("../spec/view.js").LayerSpec} */ (
                    child
                ),
                sharedChannel,
                perpendicularChannel
            )
        );
    }

    return prepared;
}

/**
 * @param {import("../spec/channel.js").Encoding} encoding
 * @param {import("../spec/channel.js").PrimaryPositionalChannel} sharedChannel
 * @param {import("../spec/channel.js").PrimaryPositionalChannel} perpendicularChannel
 */
function prepareAnnotationEncoding(
    encoding,
    sharedChannel,
    perpendicularChannel
) {
    for (const [channel, channelDef] of Object.entries(encoding)) {
        if (Array.isArray(channelDef)) {
            continue;
        }

        forEachAnnotationDefinition(
            /** @type {import("../spec/channel.js").ChannelDef} */ (channelDef),
            (definition) => {
                const resolutionChannel = definition.resolutionChannel;
                if (
                    resolutionChannel !== undefined &&
                    isPositionalChannel(getPrimaryChannel(resolutionChannel)) &&
                    getPrimaryChannel(channel) !== sharedChannel
                ) {
                    throw new Error(
                        `Container annotation channel ${channel} cannot resolve through positional channel ${resolutionChannel}.`
                    );
                }
            }
        );
    }

    for (const channel of [sharedChannel, getSecondaryChannel(sharedChannel)]) {
        const channelDef = encoding[channel];
        if (!channelDef) {
            continue;
        }

        forEachAnnotationDefinition(channelDef, (definition) => {
            if (definition.scale !== undefined) {
                throw new Error(
                    `Container annotation encodings on ${channel} cannot define scale settings.`
                );
            }
            if (
                definition.resolutionChannel !== undefined &&
                getPrimaryChannel(definition.resolutionChannel) !==
                    sharedChannel
            ) {
                throw new Error(
                    `Container annotation channel ${channel} must resolve through ${sharedChannel}.`
                );
            }
            if (!("value" in definition)) {
                definition.domainInert = true;
            }
        });
    }

    for (const channel of [
        perpendicularChannel,
        getSecondaryChannel(perpendicularChannel),
    ]) {
        const channelDef = encoding[channel];
        if (!channelDef) {
            continue;
        }

        forEachAnnotationDefinition(channelDef, (definition) => {
            if (!("value" in definition) && definition.scale !== null) {
                throw new Error(
                    `Container annotation encodings on ${channel} must use scale: null.`
                );
            }
        });
    }
}

/**
 * @param {import("../spec/channel.js").ChannelDef} channelDef
 * @param {(definition: Record<string, any>) => void} callback
 */
function forEachAnnotationDefinition(channelDef, callback) {
    if (!channelDef || typeof channelDef !== "object") {
        return;
    }

    callback(/** @type {Record<string, any>} */ (channelDef));
    const condition = /** @type {{ condition?: unknown }} */ (channelDef)
        .condition;
    if (condition) {
        for (const definition of Array.isArray(condition)
            ? condition
            : [condition]) {
            if (definition && typeof definition === "object") {
                callback(/** @type {Record<string, any>} */ (definition));
            }
        }
    }
}
