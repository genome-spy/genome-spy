import { isScalar } from "../utils/variableTools.js";
import deepEqual from "../utils/deepEqual.js";
import DomainRuntime from "./domainRuntime.js";
import ViewParamRuntime from "../paramRuntime/viewParamRuntime.js";
import createDomainInputs from "./domainInputs.js";
import scaleLocus, {
    fromComplexInterval as locusFromComplexInterval,
    fromComplexValue,
    getGenomeExtent,
    toComplexInterval,
    toComplexValue,
} from "../genome/scaleLocus.js";
import scaleIndex from "../genome/scaleIndex.js";
import scaleNull from "../utils/scaleNull.js";
import { hasGroupingGaps } from "../genome/indexGapMapping.js";

import { scale as vegaScale, isDiscrete, isContinuous } from "vega-scale";

import ScaleInstanceManager from "./scaleInstanceManager.js";
import { resolveScalePropsBase } from "./scalePropsResolver.js";
import {
    bindConfiguredDomain,
    getDomainAccessors,
    getDomainSources,
    isViewportDomainRef,
    resolveDataDomain,
    resolveDefaultDomain,
    resolveSelectionDomainInfo,
    validateSharedSelectionDomain,
} from "./domainPlanner.js";
import {
    getViewportConstraints,
    getViewportDependencies,
    resolveVisibleDataDomain,
    validateSharedViewportDomain,
} from "./viewportDomain.js";
import ScaleInteractionController from "./scaleInteractionController.js";
import { copyViewport } from "./scaleBand.js";
import {
    isCategoricalPositionScale,
    supportsScaleNavigation,
    validateScaleTypeCompatibility,
} from "./scaleRules.js";
import {
    INDEX,
    LOCUS,
    NOMINAL,
    ORDINAL,
    QUANTITATIVE,
} from "./scaleResolutionConstants.js";

import { getPrimaryChannel, isSecondaryChannel } from "../encoder/channels.js";
import { getCachedOrCall, invalidate } from "../utils/propertyCacher.js";
import { resolveUrl } from "../utils/url.js";
import { orderResolutionMembers } from "./resolutionMemberOrder.js";
import { getResolutionOwnerPrecedence } from "./resolutionOwnerPrecedence.js";
import {
    hasPersistentIntervalSelection,
    readIntervalSelection,
    readLinkedSelection,
} from "./selectionDomainUtils.js";
import { toExternalIndexLikeInterval } from "./indexLikeDomainUtils.js";
import { isInChromeSubtree } from "../view/viewChrome.js";
import { dependsOn } from "../paramRuntime/graphRuntime.js";

// Register scaleLocus to Vega-Scale.
// Loci are discrete but the scale's domain can be adjusted in a continuous manner.
vegaScale("index", scaleIndex, ["continuous"]);
vegaScale("locus", scaleLocus, ["continuous"]);
vegaScale("null", scaleNull, []);

export { INDEX, LOCUS, NOMINAL, ORDINAL, QUANTITATIVE };

/**
 * @template {ChannelWithScale}[T=ChannelWithScale]
 *
 * @typedef {object} ScaleResolutionMember
 * @prop {import("../view/unitView.js").default} view TODO: Get rid of the view reference
 * @prop {T} channel
 * @prop {import("../spec/channel.js").ChannelDefWithScale} channelDef
 * @prop {boolean} contributesToDomain
 */
/**
 * @typedef {{
 *   member: ScaleResolutionMember,
 *   setDisposer: (unregister: () => boolean) => void
 * }} ScaleMemberRegistration
 */

/**
 * @typedef {{
 *   view: import("../view/view.js").default,
 *   props: import("../spec/scale.js").Scale
 * }} ViewLevelScaleProps
 */

/** @import { ScaleResolutionApi } from "../types/scaleResolutionApi.js" */

/**
 * Resolves a shared scale for a channel by merging scale properties and domains
 * across participating views, then coordinating range updates and zoom/pan
 * interactions. It is the central wiring point for scale-related state and
 * notifications, while delegating domain aggregation, scale instance setup, and
 * interaction logic to focused helpers.
 *
 * Documentation overview of current concerns this class (and its helpers) deal with:
 * - Resolution membership and rules (shared/independent/forced/excluded, visibility, registration).
 * - Scale property aggregation (merge props, channel overrides, unique scale names).
 * - Domain computation and caching (configured/data unions, defaults, indexer stability, subscriptions).
 * - Scale instance lifecycle (create, reconfigure props, apply domains, notify changes).
 * - Interaction and zoom (zoom/pan/reset coordination, snapshots, zoom extents).
 * - Rendering integration (range textures, axis sizing/positioning).
 * - Locus-specific conversions (complex intervals, genome extent bindings).
 * - Diagnostics and edge cases (ordinal unknown, nice/zero/padding, log warnings).
 *
 * @implements {ScaleResolutionApi}
 */
export default class ScaleResolution {
    /** @type {WeakMap<import("../types/viewContext.js").default, Set<ScaleResolution>>} */
    static #pendingMemberRemovals = new WeakMap();

    /**
     * @typedef {import("../types/scaleResolutionApi.js").ScaleResolutionEventType} ScaleResolutionEventType
     * @typedef {import("../spec/channel.js").Channel} Channel
     * @typedef {import("../spec/channel.js").ChannelWithScale} ChannelWithScale
     * @typedef {import("../spec/scale.js").NumericDomain} NumericDomain
     * @typedef {import("../spec/scale.js").ScalarDomain} ScalarDomain
     * @typedef {import("../spec/scale.js").ComplexDomain} ComplexDomain
     * @typedef {import("../view/unitView.js").default} UnitView
     * @typedef {import("../types/encoder.js").VegaScale} VegaScale
     * @typedef {import("../utils/domainArray.js").DomainArray} DomainArray
     * @typedef {import("../genome/genome.js").ChromosomalLocus} ChromosomalLocus
     * @typedef {import("../types/scaleResolutionApi.js").ScaleResolutionListener} ScaleResolutionListener
     *
     * @typedef {VegaScale & { props: import("../spec/scale.js").Scale }} ScaleWithProps
     */

    /** @type {Set<ScaleResolutionMember>} The involved views */
    #members = new Set();

    #disposed = false;

    /** @type {Set<() => void>} */
    #disposers = new Set();

    /** @type {DomainRuntime | undefined} */
    #domainRuntime;

    /** @type {import("../paramRuntime/types.js").ComputedParamRef<{extent: readonly number[], ready: boolean}> | undefined} */
    #fullExtentRef;

    /** @type {ReturnType<typeof createDomainInputs> | undefined} */
    #domainInputs;

    get #domainState() {
        return this.#domainRuntime?.state;
    }

    /** @type {Set<() => void>} */
    #zoomExtentListeners = new Set();

    /** @type {ScaleResolutionMember[] | undefined} */
    #orderedMembers;

    /**
     * @type {Record<ScaleResolutionEventType, Set<ScaleResolutionListener>>}
     */
    #listeners = {
        domain: new Set(),
        range: new Set(),
        viewport: new Set(),
    };

    /** @type {ScaleInstanceManager} */
    #scaleManager;

    /** @type {ScaleInteractionController} */
    #interactionController;

    #ignoreSelectionInitial = false;

    /** @type {import("../view/view.js").default | undefined} */
    #hostView;

    /**
     * @type {ViewLevelScaleProps | undefined}
     */
    #viewLevelScaleProps;

    #resolvingScaleProps = 0;

    /** @type {ViewParamRuntime | undefined} */
    #paramRuntime;

    /** @type {import("../paramRuntime/types.js").WritableParamRef<number> | undefined} */
    #configurationRef;

    /** @type {import("../paramRuntime/types.js").WritableParamRef<number> | undefined} */
    #zoomRevisionRef;

    /** @type {import("../paramRuntime/types.js").ComputedParamRef<number> | undefined} */
    #zoomLevelRef;

    get #runtime() {
        return (this.#paramRuntime ??= new ViewParamRuntime(
            () => this.#resolutionView.paramRuntime
        ));
    }

    /**
     * @param {Channel} channel
     * @param {import("../view/view.js").default} [hostView]
     * @param {boolean} [direct] Whether this scale is local pass-through for a mark.
     */
    constructor(channel, hostView, direct = false) {
        this.channel = channel;
        this.direct = direct;
        /** @type {import("../spec/channel.js").Type} Data type (quantitative, nominal, etc...) */
        this.type = null;

        /** @type {string} An optional unique identifier for the scale */
        this.name = undefined;

        this.#hostView = hostView;
        if (this.isExplicitlyOwned()) {
            hostView.registerDisposer(() => this.dispose());
        }

        this.#scaleManager = new ScaleInstanceManager({
            channel,
            getRuntime: () => this.#runtime,
            createExpression: (expr, layoutProperty) => {
                const expression = this.#createExpression(expr);
                if (layoutProperty)
                    this.#validateLayoutExpression(expression, layoutProperty);
                return expression;
            },
            onRangeChange: () => {
                this.#notifyListeners("range");
                this.#viewContext.animator.requestRender();
            },
            onDomainChange: (domain) => {
                if (this.navigation)
                    void this.navigateMapped(/** @type {number[]} */ (domain));
                else void this.#domainRuntime.update({ type: "set", domain });
            },
            onViewportChange: (viewport) => {
                // Imperative setters publish exact state; navigation commands
                // apply gesture limits separately.
                void this.#domainRuntime.update({
                    type: "navigate",
                    target: { viewport: copyViewport(viewport) },
                    duration: 0,
                });
            },
            getGenomeStore: () => this.#viewContext.genomeStore,
            getAxisLength: () => this.getAxisLength(),
        });

        this.#interactionController = new ScaleInteractionController({
            // Zoom level does not depend on the range, so an initialized scale
            // is safe to read while its range expression is being configured.
            getLinkedExtent: () => this.navigation?.extent,
            getScale: () => this.#scaleManager.scale ?? this.getScale(),
            navigate: (target, duration, renderImmediately = false) =>
                this.navigation && "domain" in target
                    ? this.navigateMapped(
                          /** @type {number[]} */ (target.domain),
                          { duration, renderImmediately }
                      )
                    : this.#domainRuntime.update(
                          { type: "navigate", target, duration },
                          !renderImmediately
                      ),
            renderImmediately: () => this.#domainRuntime.renderImmediately(),
            getInitialDomainSnapshot: () =>
                /** @type {number[]} */ (this.#domainState.initialReference),
            getDataZoomExtent: () =>
                isCategoricalPositionScale(this.getResolvedScaleType())
                    ? [0, this.#domainState.visibleDomain.length]
                    : /** @type {number[]} */ (this.#domainState.dataExtent),
            getResetDomain: () =>
                /** @type {number[]} */ (this.#domainState.resetDomain),
            fromComplexInterval: this.fromComplexInterval.bind(this),
            getGenomeExtent: () => this.#getLocusExtent(),
        });
    }

    /**
     * @returns {import("../view/view.js").default}
     */
    get #firstMemberView() {
        const first = this.#members.values().next().value;
        if (!first) {
            throw new Error("ScaleResolution has no members!");
        }
        return first.view;
    }

    /** Whether the host declares a typed scale independently of encodings. */
    isExplicitlyOwned() {
        const scales = this.#hostView?.spec.scales;
        const channel = /** @type {keyof NonNullable<typeof scales>} */ (
            this.channel
        );
        const type = scales?.[channel]?.type;
        return !!type && type !== "null" && !this.direct;
    }

    get #resolutionView() {
        return this.#hostView ?? this.#firstMemberView;
    }

    get #expressionScopeView() {
        if (!this.#viewLevelScaleProps) {
            /** @type {import("../view/view.js").default | undefined} */
            let memberView;
            for (const member of this.#members) {
                if (isInChromeSubtree(member.view)) {
                    // TODO(#413): Use the consolidated internal guide/chrome
                    // contract instead of checking view classification here.
                    continue;
                }
                if (!memberView) {
                    memberView = member.view;
                } else if (member.view !== memberView) {
                    return this.#resolutionView;
                }
            }

            if (memberView) {
                // TODO(v2.0): Remove this compatibility fallback and always
                // bind scale expressions to the resolution owner's scope.
                return memberView;
            }
        }

        return this.#resolutionView;
    }

    /**
     * Binds an ordinary scale expression through its effective parameter
     * scope.
     *
     * @param {import("../spec/parameter.js").ExprRef} expr
     * @returns {import("../paramRuntime/types.js").ExprRefFunction}
     */
    #createExpression(expr) {
        try {
            return this.#expressionScopeView.paramRuntime.createExpression(
                expr
            );
        } catch (error) {
            const message = error instanceof Error ? error.message : "";
            const match = /^Unknown variable "([^"]+)" in expression: /.exec(
                message
            );
            if (!match) {
                throw error;
            }

            throw this.#createParameterScopeError(match[1], error);
        }
    }

    /** Reject graph-visible feedback from a step-sized view's own layout signal.
     * Authored width/height parameters are external inputs, not layout signals.
     * @param {import("../paramRuntime/types.js").ExprRefFunction} expression
     * @param {string} property
     */
    #validateLayoutExpression(expression, property) {
        const { channel } = this;
        if (!["x", "xOffset", "y", "yOffset"].includes(channel)) return;
        const dimension = channel.startsWith("x") ? "width" : "height";
        const offset = channel.endsWith("Offset");
        const views = new Set([
            this.#expressionScopeView,
            ...Array.from(this.#members, (member) => member.view),
        ]);
        for (const view of views) {
            if (
                !view.isStepSized(dimension, offset) ||
                view.paramRuntime.hasConfiguredParamInScopeChain(dimension)
            )
                continue;
            const size = view.paramRuntime.getParamRef(dimension);
            if (
                size &&
                expression.dependencies.some((ref) => dependsOn(ref, size))
            )
                throw new Error(
                    `${property} on a step-sized axis cannot depend on its allocated ${dimension}.`
                );
        }
    }

    // TODO: Replace this scale-specific traversal with generic graph cycle
    // validation if zoom publication becomes an ordinary graph dependency.
    /**
     * @param {ScaleResolution} target
     * @returns {boolean}
     */
    #hasZoomInputPathTo(target) {
        if (this === target) {
            return true;
        }
        return Array.from(this.#domainInputs?.zoomLevelResolutions ?? []).some(
            (dependency) => dependency.#hasZoomInputPathTo(target)
        );
    }

    /** @param {string} paramName */
    #resolveSelectionRuntime(paramName) {
        const runtime =
            this.#expressionScopeView.paramRuntime.findRuntimeForParam(
                paramName
            );
        if (!runtime) {
            throw this.#createParameterScopeError(
                paramName,
                new Error(
                    `Selection domain parameter "${paramName}" was not found.`
                )
            );
        }
        readIntervalSelection(runtime, paramName);
        return runtime;
    }

    /**
     * @param {string} paramName
     * @param {unknown} cause
     */
    #createParameterScopeError(paramName, cause) {
        const expressionScopeView = this.#expressionScopeView;
        const shared =
            expressionScopeView === this.#resolutionView &&
            (this.#members.size > 1 ||
                Array.from(this.#members).some(
                    (member) => member.view !== this.#resolutionView
                ));
        return new Error(
            `Parameter "${paramName}" is not visible from the ${shared ? "shared " : ""}${this.channel} scale resolution. ` +
                `Move the parameter to the resolution-owning view and use push: "outer" if a child must update it.`,
            { cause }
        );
    }

    #getDataMembers(members = this.#members) {
        return members.values().filter((member) => member.contributesToDomain);
    }

    /**
     * @param {Iterable<ScaleResolutionMember>} [members]
     */
    #getActiveMembers(members = this.#members) {
        /** @type {Set<ScaleResolutionMember>} */
        const active = new Set();
        for (const member of members) {
            const view = member.view;
            if (!view.isVisible()) {
                continue;
            }
            const domain = member.channelDef?.scale?.domain;
            if (
                !view.isDataInitialized() &&
                (domain === undefined || isViewportDomainRef(domain))
            ) {
                // Explicit domains should be honored even before data init.
                continue;
            }
            active.add(member);
        }
        return active;
    }

    get #viewContext() {
        return this.#resolutionView.context;
    }

    /** @type {import("./mappedNavigation.js").NavigationNode | undefined} */
    navigation;

    /** Persist only the reference destination, even while the display is moving.
     * @returns {Readonly<Pick<import("./mappedNavigation.js").NavigationNode, "followerOf"|"getTargetDomain"|"isZoomed"|"restore">> | undefined}
     */
    get navigationPersistence() {
        return this.navigation;
    }

    /** @type {string|undefined} */
    implicitName;

    get navigationReset() {
        const { resetDomain, initialReference } = this.#domainState;
        // An inferred domain has no configured reset interval.
        const explicit =
            this.isDomainDefinedExplicitly() || this.type === LOCUS;
        return /** @type {number[]} */ (
            explicit ? resetDomain : initialReference
        );
    }

    get domainSources() {
        const viewDomain = this.#getViewLevelDomainSource();
        return getDomainSources(this.#members, viewDomain);
    }

    publishZoom() {
        if (this.#disposed) return;
        if (this.#zoomRevisionRef)
            this.#zoomRevisionRef.set(this.#zoomRevisionRef.get() + 1);
        for (const listener of this.#zoomExtentListeners) listener();
    }

    /** Commit a driver or follower without starting another traversal.
     * @param {number[]} domain @param {import("./mappedNavigation.js").Interaction} [interaction] */
    applyMappedDomain(domain, interaction) {
        const duration = interaction?.duration ?? 0;
        return this.#domainRuntime.update(
            { type: "navigate", target: { domain }, duration },
            !interaction?.renderImmediately
        );
    }

    get configuredZoomExtent() {
        return this.#interactionController.getConfiguredExtent();
    }

    get zoomExtent() {
        return (
            (this.#scaleManager.scale &&
                isContinuous(this.#scaleManager.scale.type) &&
                this.#interactionController.getZoomExtent()) ?? [
                -Infinity,
                Infinity,
            ]
        );
    }

    /**
     * @param {import("../spec/scale.js").Scale["assembly"]} [assembly]
     * @returns {number[]}
     */
    #getLocusExtent(assembly) {
        return getGenomeExtent(this.#getGenomeSource(assembly));
    }

    /**
     * @param {import("../spec/scale.js").Scale["assembly"]} [assembly]
     * @returns {import("../genome/scaleLocus.js").GenomeSource}
     */
    #getGenomeSource(assembly) {
        if (this.type !== LOCUS) {
            return undefined;
        }
        return /** @type {import("../genome/scaleLocus.js").GenomeSource} */ (
            this.#scaleManager.scale ??
                this.#scaleManager.getLocusGenome(assembly)
        );
    }

    /**
     * Adds a listener that is called when the scale domain is changed,
     * e.g., zoomed. The call is synchronous and happens before the views
     * are rendered.
     *
     * @param {ScaleResolutionEventType} type
     * @param {ScaleResolutionListener} listener function
     */
    addEventListener(type, listener) {
        this.#listeners[type].add(listener);
    }

    /**
     * @param {ScaleResolutionEventType} type
     * @param {ScaleResolutionListener} listener function
     */
    removeEventListener(type, listener) {
        this.#listeners[type].delete(listener);
    }

    /**
     * Publishes zoom inputs during domain propagation, before observer effects.
     * Covers display, initial reference and loaded-extent changes.
     * @param {() => void} listener
     * @returns {() => void}
     */
    subscribeZoomExtent(listener) {
        this.#zoomExtentListeners.add(listener);
        return () => this.#zoomExtentListeners.delete(listener);
    }

    /**
     * @param {ScaleResolutionEventType} type
     */
    #notifyListeners(type) {
        const runtime = this.#resolutionView.paramRuntime;
        runtime.runInTransaction(() => {
            for (const listener of this.#listeners[type].values()) {
                listener({ type, scaleResolution: this });
            }
        });
        runtime.flushNow();
    }

    syncLinkedSelectionFromDomain() {
        this.#domainInputs?.syncSelection();
    }

    #getLinkedSelectionInfo() {
        const link = resolveSelectionDomainInfo(
            this.#getActiveMembers(),
            this.#getViewLevelDomainSource(),
            (param) => this.#resolveSelectionRuntime(param)
        );
        validateSharedSelectionDomain(this.#members, link);
        return link;
    }

    #getViewportDomainMode() {
        return validateSharedViewportDomain(
            this.#members,
            this.#getViewLevelDomainSource()
        );
    }

    #shouldIncludeSelectionInitial() {
        return !(
            this.#domainInputs?.ignoreSelectionInitial ??
            this.#ignoreSelectionInitial
        );
    }

    #bindConfiguredDomain() {
        return bindConfiguredDomain(
            new Set(
                this.#members
                    .values()
                    .filter((member) => member.view.isVisible())
            ),
            this.#getViewLevelDomainSource(),
            (expr) => this.#createExpression(expr),
            this.#getLinkedSelectionInfo(),
            (interval) => this.fromComplexInterval(interval)
        );
    }

    /** @param {ReturnType<typeof bindConfiguredDomain>} configuredDomain */
    #readConfiguredDomain(configuredDomain) {
        return configuredDomain.read(
            this.#shouldIncludeSelectionInitial(),
            readLinkedSelection(configuredDomain.link)
        );
    }

    /**
     * Add a view to this resolution.
     * N.B. This is expected to be called in depth-first order
     *
     * @param {ScaleResolutionMember} member
     */
    #addMember(member) {
        const { channel, channelDef } = member;

        if (this.#viewLevelScaleProps)
            this.#assertMemberHasNoScaleProps(member);

        // A convenience hack for cases where the new member should adapt
        // the scale type to the existing one. For example: SelectionRect
        // TODO: Add test
        const adapt = channelDef.type == null && this.type;

        if (!channelDef.type && !isSecondaryChannel(channel) && !adapt) {
            throw new Error(
                `The "type" property must be defined in channel definition: "${channel}": ${JSON.stringify(
                    channelDef
                )}. Must be one of: "quantitative", "ordinal", "nominal", "locus", "index"`
            );
        }

        const type = channelDef.type;
        const name = channelDef?.scale?.name;
        const explicitScaleType = channelDef.scale?.type;
        const effectiveScaleType =
            explicitScaleType ??
            (type === INDEX || type === LOCUS ? type : undefined);

        validateScaleTypeCompatibility(
            this.channel,
            type,
            effectiveScaleType,
            `encoding.${channel}.scale.type`
        );

        if (name) {
            if (this.name !== undefined && name != this.name) {
                throw new Error(
                    `Shared scales have conflicting names: "${name}" vs. "${this.name}"!`
                );
            }
            this.name = name;
        }

        if (!adapt) {
            if (!this.type || this.#members.size === 0) {
                this.type = type;
            } else if (type !== this.type && !isSecondaryChannel(channel)) {
                // TODO: Revisit shared discrete positional scales when
                // implementing Vega-Lite-like band-vs-point inference.
                // Nominal/ordinal members should be able to share a scale even
                // if one member wants "point" and another wants "band"; the
                // merged result should resolve to "band". Explicit
                // user-specified incompatible scale types should still error.
                // TODO: Include a reference to the layer
                throw new Error(
                    `Can not use shared scale for different data types: ${this.type} vs. ${type}. Use "resolve: independent" for channel ${this.channel}`
                );
            }
        }

        this.#members.add(member);
    }

    #syncMembers() {
        // Host disposal can precede its own encoding member unregistration.
        if (this.#disposed) return;

        if (
            this.#scaleManager.scale &&
            (this.#members.size > 0 || this.isExplicitlyOwned())
        ) {
            this.#runtime.runInTransaction(() => this.#refreshMemberBindings());
        }
    }

    /** @param {Set<ScaleResolution>} [batch] */
    #membersChanged(batch) {
        if (this.#disposed) return;
        this.#invalidateMembership();
        if (batch && this.#scaleManager.scale && this.#viewLevelScaleProps) {
            batch.add(this);
        } else {
            this.#syncMembers();
        }
    }

    /**
     * Unregister members immediately and group refreshes of initialized scales
     * with view-level declarations. Wrap synchronous bulk removal, as in
     * `GridView.setChildren`, to avoid rebuilding shared scale bindings after
     * each child is removed.
     * @param {import("../types/viewContext.js").default} context
     * @param {() => void} remove
     */
    static batchMemberRemovals(context, remove) {
        if (this.#pendingMemberRemovals.has(context)) return remove();

        const affected = new Set();
        this.#pendingMemberRemovals.set(context, affected);
        try {
            remove();
        } finally {
            this.#pendingMemberRemovals.delete(context);
            this.#flushMemberRemovals(affected);
        }
    }

    /** @param {Set<ScaleResolution>} batch */
    static #flushMemberRemovals(batch) {
        for (const resolution of batch) {
            batch.delete(resolution);
            resolution.#syncMembers();
        }
    }

    /**
     * Registers all members before refreshing the affected resolutions.
     * @param {Map<ScaleResolution, ScaleMemberRegistration[]>} registrations
     * @param {boolean} [inserting] The resolutions already exist in the live chart.
     */
    static registerInBatch(registrations, inserting = false) {
        const snapshots = Array.from(registrations)
            .filter(([, entries]) => entries.length)
            .map(([resolution, entries]) => ({
                resolution,
                entries,
                members: new Set(resolution.#members),
                type: resolution.type,
                name: resolution.name,
            }));
        let synced = 0;
        try {
            for (const { resolution, entries } of snapshots) {
                for (const { member, setDisposer } of entries) {
                    setDisposer(resolution.#registerMember(member, inserting));
                }
                resolution.#invalidateMembership();
            }

            // Validate the batch before refreshing live bindings. Refresh uses the cached props.
            for (const { resolution } of snapshots) {
                resolution.#getMergedScaleProps();
            }

            for (const { resolution } of snapshots) {
                synced++;
                resolution.#syncMembers();
            }
        } catch (error) {
            for (const { resolution, members, type, name } of snapshots) {
                resolution.#members = members;
                resolution.type = type;
                resolution.name = name;
                resolution.#invalidateMembership();
            }
            try {
                for (const { resolution } of snapshots.slice(0, synced)) {
                    resolution.#syncMembers();
                }
            } catch (rollbackError) {
                if (error && typeof error === "object") {
                    /** @type {any} */ (error).rollbackError = rollbackError;
                }
            }
            throw error;
        }
    }

    /**
     * @param {ScaleResolutionMember} newMember
     * @param {boolean} [inserting]
     */
    #registerMember(newMember, inserting = false) {
        const member = normalizeMember(newMember);
        const props = member.channelDef.scale;
        if (
            inserting &&
            props &&
            Object.keys(props).length &&
            !this.#members
                .values()
                .some(({ channelDef }) => deepEqual(channelDef.scale, props))
        ) {
            this.#rejectLiveScaleDeclaration();
        }
        this.#addMember(member);
        return () => {
            const batch = this.#disposed
                ? undefined
                : ScaleResolution.#pendingMemberRemovals.get(
                      member.view.context
                  );
            if (
                batch?.size &&
                this.#members.has(member) &&
                ((this.#members.size === 1 && !this.isExplicitlyOwned()) ||
                    (this.#scaleManager.scale && !this.#viewLevelScaleProps))
            ) {
                // Refresh queued consumers before a peer is rebound or removed.
                ScaleResolution.#flushMemberRemovals(batch);
            }
            const removed = this.#members.delete(member);
            if (removed) this.#membersChanged(batch);
            return (
                removed && this.#members.size === 0 && !this.isExplicitlyOwned()
            );
        };
    }

    isScaleInitialized() {
        return !!this.#scaleManager.scale;
    }

    /** @param {import("../view/view.js").default} view */
    validateInsertedViewLevelScaleProps(view) {
        // An existing ancestor declaration still shadows the new declaration.
        if (
            !view.getDataAncestors().includes(this.#viewLevelScaleProps?.view)
        ) {
            this.#rejectLiveScaleDeclaration();
        }
    }

    #rejectLiveScaleDeclaration() {
        throw new Error(
            `Cannot change the declaration of an existing shared ${this.channel} scale during insertion. Configure it before insertion or use an independent scale.`
        );
    }

    /**
     * @param {import("../view/view.js").default} view
     * @param {import("../spec/scale.js").Scale} props
     */
    attachViewLevelScaleProps(view, props) {
        if (
            this.#viewLevelScaleProps &&
            this.#viewLevelScaleProps.view !== view
        ) {
            const precedence = getResolutionOwnerPrecedence(
                this.#viewLevelScaleProps.view,
                view
            );
            if (precedence === "current") {
                return;
            } else if (precedence === "conflict") {
                throw new Error(
                    `Multiple view-level scale declarations target the same ${this.channel} scale resolution.`
                );
            }
        }

        for (const member of this.#members) {
            this.#assertMemberHasNoScaleProps(member);
        }

        this.#setViewLevelScaleProps({ view, props });
    }

    /** @param {import("../view/view.js").default} view */
    clearViewLevelScaleProps(view) {
        if (this.#viewLevelScaleProps?.view === view) {
            this.#setViewLevelScaleProps(undefined);
        }
    }

    /** @param {ViewLevelScaleProps | undefined} attachment */
    #setViewLevelScaleProps(attachment) {
        const previousProps = this.#viewLevelScaleProps?.props;
        const props = attachment?.props;
        if (props?.name || previousProps?.name) {
            this.name = props?.name;
        }

        this.#viewLevelScaleProps = attachment;
        this.#invalidateMergedScaleProps();

        this.#reconfigureInitializedScale(
            domainConfigurationChanged(previousProps, props)
                ? "configuration"
                : "membership"
        );
    }

    /** @param {"configuration" | "membership"} reason */
    #reconfigureInitializedScale(reason) {
        if (!this.#scaleManager.scale) {
            return;
        }

        this.#runtime.runInTransaction(() => {
            // Retained encoders, opacity functions, and renderer callbacks share
            // this instance. Only a different scale type needs a new instance.
            if (
                this.#getMergedScaleProps().type !==
                this.#scaleManager.scale.type
            ) {
                this.#scaleManager.resetScale();
                this.initializeScale();
            } else {
                this.bindDomainInputs();
            }
            this.#updateDomainSource(reason);
            this.#runtime.flushNow({ afterTransaction: true });
        });
    }

    /**
     * @returns {ViewLevelScaleProps | undefined}
     */
    getViewLevelScaleProps() {
        return this.#viewLevelScaleProps;
    }

    #getViewLevelDomainSource() {
        const domain = this.#viewLevelScaleProps?.props.domain;
        if (domain === undefined) return;

        return {
            channel:
                /** @type {import("../spec/channel.js").ChannelWithScale} */ (
                    this.channel
                ),
            type: this.type,
            domain,
        };
    }

    /**
     * @param {ScaleResolutionMember} member
     * @param {import("../spec/scale.js").ViewportDomainRef["mode"]} mode
     * @returns {import("../data/viewportDomain.js").ViewportConstraint[]}
     */
    #getViewportConstraints(member, mode) {
        return getViewportConstraints(
            member,
            this,
            (resolution) =>
                this.#hasVisibleDependencyPath(resolution, new Set()),
            mode
        );
    }

    /**
     * @param {ScaleResolution} resolution
     * @param {Set<ScaleResolution>} visited
     * @returns {boolean}
     */
    #hasVisibleDependencyPath(resolution, visited) {
        if (resolution === this) {
            return true;
        }
        if (visited.has(resolution) || !resolution.#getViewportDomainMode()) {
            return false;
        }

        visited.add(resolution);
        return getViewportDependencies(
            resolution.#getDataMembers(),
            resolution
        ).some((dependency) =>
            this.#hasVisibleDependencyPath(dependency, visited)
        );
    }

    /**
     * @param {ScaleResolutionMember} member
     */
    #assertMemberHasNoScaleProps(member) {
        if (member.channelDef.scale === undefined) {
            return;
        }

        throw new Error(
            `Cannot mix view-level scales.${this.channel} with encoding.${member.channel}.scale in the same scale resolution.`
        );
    }

    /**
     * Registers cleanup for consumers whose lifetime is bounded by this scale.
     * @param {() => void} disposer
     * @returns {() => void}
     */
    registerDisposer(disposer) {
        this.#disposers.add(disposer);
        return () => {
            this.#disposers.delete(disposer);
        };
    }

    dispose() {
        if (this.#disposed) return;
        this.#disposed = true;
        for (const disposer of this.#disposers) disposer();
        this.#disposers.clear();
        this.#domainInputs?.dispose();
        this.#zoomExtentListeners.clear();
        this.#listeners.domain.clear();
        this.#listeners.range.clear();
        this.#listeners.viewport.clear();
        this.#domainRuntime?.dispose();
        this.#scaleManager.dispose();
        this.#paramRuntime?.dispose();
        this.#viewLevelScaleProps = undefined;
    }

    /**
     * Rebind after configuration, membership, or encoder initialization changes.
     * The binding owns input subscriptions; DomainRuntime retains displayed-domain
     * state and animation across replacements. Ordinary data/parameter updates
     * use the installed binding instead of resolving membership again.
     * @param {ReturnType<typeof bindConfiguredDomain>} [configuredDomain] The binding used for initial scale construction.
     * @param {import("./domainInputs.js").RequestDomains} [requestDomains]
     * @internal
     */
    bindDomainInputs(configuredDomain, requestDomains) {
        // Preserve only input history. Drop queued snapshots from the old binding
        // and its subscriptions; public navigation commands remain with the owner.
        const lastVisible = this.#domainInputs?.lastVisible;
        this.#domainRuntime?.cancelSourceUpdates();
        if (this.#domainInputs) {
            this.#ignoreSelectionInitial =
                this.#domainInputs.ignoreSelectionInitial;
            this.#domainInputs.dispose();
            this.#domainInputs = undefined;
        }

        const scale = this.#scaleManager.scale;
        if (
            !scale ||
            scale.type === "null" ||
            (!this.#members.size && !this.isExplicitlyOwned())
        )
            return;

        configuredDomain ??= this.#bindConfiguredDomain();
        const dataMembers = new Set(
            this.#getDataMembers(configuredDomain.members)
        );

        const props = this.#getMergedScaleProps();
        const viewportMode = this.#getViewportDomainMode();

        // Pass resolved participants/configuration and scope-aware readers into
        // one replaceable binding. It derives source snapshots for the owner;
        // creating it does not itself request an initial source publication.
        const inputs = createDomainInputs({
            owner: this.#domainRuntime,
            manager: this.#scaleManager,
            props,
            explicit: this.isDomainDefinedExplicitly(),
            type: this.type,
            configuredDomain,
            dataMembers,
            requestDomains,
            getLocusExtent: (assembly) => this.#getLocusExtent(assembly),
            viewport: viewportMode !== undefined,
            viewportDependencies: new Set(
                viewportMode && getViewportDependencies(dataMembers, this)
            ),
            getConstraints: (member) =>
                this.#getViewportConstraints(member, viewportMode),
            getZoomExtent: () => this.zoomExtent,
            ignoreSelectionInitial: this.#ignoreSelectionInitial,
            lastVisible,
        });
        const cycle = Array.from(inputs.zoomLevelResolutions).find(
            (dependency) => dependency.#hasZoomInputPathTo(this)
        );
        if (cycle) {
            inputs.dispose();
            throw new Error(
                `Scale zoom dependency cycle: ${this.channel} domain reads the zoom level of ${cycle.channel}.`
            );
        }
        this.#domainInputs = inputs;
    }

    /**
     * Returns true if the domain has been defined explicitly, i.e. not extracted from the data.
     */
    isDomainDefinedExplicitly() {
        return getDomainSources(
            this.#members,
            this.#getViewLevelDomainSource()
        ).some(({ domain }) => !isViewportDomainRef(domain));
    }

    /** @deprecated Legacy placeholder check, not data readiness or axis usability. */
    isDomainInitialized() {
        const scale = this.#scaleManager.scale;
        if (!scale) return false;
        const domain = scale.domain();
        return isContinuous(scale.type)
            ? domain.length > 2 ||
                  (domain.length === 2 && domain.some((value) => value !== 0))
            : domain.length > 0;
    }

    /**
     * Collects and merges scale properties from the participating views.
     * Does not include inferred default values such as schemes etc.
     *
     * @returns {import("../spec/scale.js").Scale}
     */
    #getMergedScaleProps() {
        return getCachedOrCall(this, "mergedScaleProps", () => {
            const props = resolveScalePropsBase({
                channel: this.channel,
                dataType: this.type,
                reverseQuantitativeY:
                    !this.direct &&
                    this.#resolutionView.dataParent?.options
                        .reverseQuantitativeY,
                orderedMembers: this.#getOrderedMembers(),
                viewLevelScaleProps: this.#viewLevelScaleProps,
                isExplicitDomain: this.isDomainDefinedExplicitly(),
                configScopes: this.#resolutionView.getConfigScopes(),
                getOwnerScaleResolution: (channel) =>
                    this.#resolutionView.getScaleResolution(channel),
            });
            const { labelRange } = props;
            this.#labels = undefined;
            if (labelRange !== undefined) {
                if (this.type !== NOMINAL && this.type !== ORDINAL)
                    throw new Error(
                        "labelRange requires nominal or ordinal data."
                    );
                const domains = this.domainSources;
                const domain = domains.next().value?.domain;
                if (
                    !isDiscrete(props.type) ||
                    !Array.isArray(domain) ||
                    !domain.every(isScalar) ||
                    new Set(/** @type {unknown[]} */ (domain)).size !==
                        domain.length ||
                    !Array.isArray(labelRange) ||
                    labelRange.length !== domain.length ||
                    labelRange.some((label) => typeof label !== "string")
                )
                    throw new Error(
                        "labelRange requires one string per unique value in a literal discrete domain."
                    );
                if (domains.some((source) => !deepEqual(source.domain, domain)))
                    throw new Error(
                        "Shared scales with labelRange require matching domains."
                    );

                this.#labels = new Map(
                    domain.map((value, i) => [value, labelRange[i]])
                );
                delete props.labelRange;
            }
            this.#validateLinkedSelectionConfiguration(props);
            this.#validateViewportDomainConfiguration(props);
            return props;
        });
    }

    /** @type {ReadonlyMap<unknown, string> | undefined} */
    #labels;

    /** The configured keys stay fixed as the viewport changes. */
    get labels() {
        this.#getMergedScaleProps();
        return this.#labels;
    }

    #invalidateMergedScaleProps() {
        invalidate(this, "mergedScaleProps");
        if (this.#configurationRef)
            this.#configurationRef.set(this.#configurationRef.get() + 1);
    }

    #invalidateMembership() {
        this.#orderedMembers = undefined;
        this.#invalidateMergedScaleProps();
    }

    /**
     * Returns the participating members in a stable order.
     *
     * The membership set changes rarely, so cache the sorted order separately
     * from merged scale props. That keeps parameter-driven domain updates from
     * re-running the same path-based sort work.
     *
     * @returns {ScaleResolutionMember[]}
     */
    #getOrderedMembers() {
        if (!this.#orderedMembers) {
            this.#orderedMembers = orderResolutionMembers(this.#members);
        }
        return this.#orderedMembers;
    }

    /**
     * Returns the participating members in the same deterministic order used
     * for scale property merging.
     *
     * @returns {ScaleResolutionMember[]}
     */
    getOrderedMembers() {
        return this.#getOrderedMembers().slice();
    }

    getDebugState() {
        const scale = this.#scaleManager.scale;
        const canReadDomain = scale && typeof scale.domain === "function";
        const canReadRange = scale && typeof scale.range === "function";

        return {
            kind: "scale",
            channel: this.channel,
            hostView: this.#resolutionView,
            name: this.name,
            type: this.type,
            resolvedScaleType: this.getResolvedScaleType(),
            domain: canReadDomain ? this.getDomain() : undefined,
            complexDomain: canReadDomain ? this.getComplexDomain() : undefined,
            range: canReadRange ? scale.range() : undefined,
            zoomable: this.isZoomable(),
            zoomed: this.isZoomable() ? this.isZoomed() : false,
            members: this.#getOrderedMembers().map((member) =>
                this.#createDebugMember(member)
            ),
            activeMemberCount: this.#getActiveMembers().size,
            dataDomainMemberCount: Array.from(this.#getDataMembers()).length,
            viewLevelScaleProps: this.#viewLevelScaleProps
                ? {
                      view: this.#viewLevelScaleProps.view,
                      props: structuredClone(this.#viewLevelScaleProps.props),
                  }
                : undefined,
        };
    }

    /**
     * @param {ScaleResolutionMember} member
     */
    #createDebugMember(member) {
        return {
            view: member.view,
            channel: member.channel,
            channelDef: structuredClone(member.channelDef),
            contributesToDomain: member.contributesToDomain,
            active: this.#getActiveMembers().has(member),
        };
    }

    /**
     * @param {import("../spec/scale.js").Scale} props
     */
    #validateLinkedSelectionConfiguration(props) {
        const linkInfo = this.#getLinkedSelectionInfo();
        if (!linkInfo || props === null || props.type === "null") {
            return;
        }

        const isZoomable =
            isContinuous(props.type) && !isDiscrete(props.type) && !!props.zoom;

        if (linkInfo.hasInitial && !isZoomable) {
            throw new Error(
                `Selection domain reference "${linkInfo.param}.${linkInfo.encoding}" cannot use "initial" with a non-zoomable ${this.channel} scale. ` +
                    `Enable zoom on the linked scale or remove "initial".`
            );
        }
    }

    /**
     * @param {import("../spec/scale.js").Scale} props
     */
    #validateViewportDomainConfiguration(props) {
        if (
            !this.#getViewportDomainMode() ||
            props === null ||
            props.type === "null"
        ) {
            return;
        }

        if (!isContinuous(props.type) || isDiscrete(props.type)) {
            throw new Error(
                `Viewport-derived domains require a continuous ${this.channel} scale.`
            );
        }

        if ((this.channel === "x" || this.channel === "y") && props.zoom) {
            throw new Error(
                `Viewport-derived domains cannot target a zoomable ${this.channel} scale.`
            );
        }
    }

    /**
     * Returns locus assembly requirements without initializing the scale.
     *
     * This is intentionally side-effect free: it only inspects explicit scale
     * properties from registered members and does not resolve domains or
     * instantiate scale instances.
     *
     * @returns {{
     *   assembly: import("../spec/scale.js").Scale["assembly"] | undefined,
     *   needsDefaultAssembly: boolean
     * }}
     */
    getAssemblyRequirement() {
        if (this.type !== LOCUS) {
            return {
                assembly: undefined,
                needsDefaultAssembly: false,
            };
        }

        const scaleProps = this.#viewLevelScaleProps
            ? [this.#viewLevelScaleProps.props]
            : this.#getOrderedMembers()
                  .map((member) => member.channelDef.scale)
                  .filter((props) => props !== undefined);

        if (
            scaleProps.some((props) => props === null || props.type === "null")
        ) {
            return {
                assembly: undefined,
                needsDefaultAssembly: false,
            };
        }

        const assembly = scaleProps.find(
            (props) => props?.assembly !== undefined
        )?.assembly;

        return {
            assembly,
            needsDefaultAssembly: assembly === undefined,
        };
    }

    /**
     * Returns the resolved scale type without instantiating the scale.
     *
     * Useful during view construction, before assembly preflight has loaded
     * URL-backed locus genomes.
     *
     * @returns {import("../spec/scale.js").Scale["type"] | undefined}
     */
    getResolvedScaleType() {
        const props = this.#getMergedScaleProps();
        if (props === null || props.type === "null") {
            return undefined;
        }

        return props.type;
    }

    /** Static gap classification without initializing the scale or assembly. */
    hasGroupingGaps() {
        const props = this.#getMergedScaleProps();
        return props !== null && hasGroupingGaps(props);
    }

    /** A loaded track can leave or rejoin the domain without publishing new data. */
    refreshVisibility() {
        const bound = this.#domainInputs?.members;
        if (
            bound &&
            this.#members
                .values()
                .some((member) => bound.has(member) !== member.view.isVisible())
        ) {
            this.reconfigure();
        }
    }

    /**
     * Reconfigures the scale: updates domain and other settings.
     *
     * Use this when the set of participating members changes (views added or removed),
     * or when scale properties are otherwise re-resolved from the view hierarchy.
     */
    reconfigure() {
        this.#runtime.runInTransaction(() => {
            this.#invalidateMergedScaleProps();
            this.#refreshMemberBindings();
        });
    }

    #refreshMemberBindings() {
        this.bindDomainInputs();
        this.#updateDomainSource("membership");
    }

    /** @param {"configuration" | "membership"} reason */
    #updateDomainSource(reason) {
        const scale = this.#scaleManager.scale;
        if (!scale || scale.type === "null") {
            return;
        }
        const props = this.#getMergedScaleProps();
        this.#scaleManager.configureProperties(props);
        this.#domainInputs.request(reason);
        this.#domainRuntime.runtime.flushNow({ afterTransaction: true });
        if (this.#scaleManager.scale === scale && scale.props === props)
            this.#scaleManager.configureMapping(props);
    }

    /** @param {NumericDomain | ComplexDomain} domain */
    normalizeInterval(domain) {
        return this.#interactionController.normalizeInterval(domain);
    }

    /** @param {number[]} domain @param {import("./mappedNavigation.js").Interaction} [interaction] */
    navigateMapped(domain, interaction) {
        return this.#runtime.runInTransaction(() =>
            this.navigation.drive(domain, interaction)
        );
    }

    /** @returns {[number, number] | null} */
    getViewport() {
        const scale = this.getScale();
        if (!isCategoricalPositionScale(scale.type))
            throw new Error("Scale viewports require a band or point scale.");
        const interval = this.#domainState.viewport?.interval;
        return interval ? [interval[0], interval[1]] : null;
    }

    /** @param {[number, number] | null} viewport
     * @param {import("../types/scaleResolutionApi.js").ZoomToOptions} [options]
     */
    zoomToViewport(viewport, options) {
        return this.#interactionController.zoomToViewport(
            viewport === null ? null : { interval: viewport },
            options
        );
    }

    /**
     * @returns {ScaleWithProps}
     */
    get scale() {
        if (this.#scaleManager.scale) {
            return this.#scaleManager.scale;
        }
        throw new Error(
            "ScaleResolution.scale accessed before initialization. Call initializeScale()."
        );
    }

    /**
     * Returns the scale instance, creating it if needed.
     *
     * Use this from call sites that may run before explicit initialization.
     * Creating the scale resolves default domains and may require loaded
     * assemblies for locus scales. For side-effect-free type checks, use
     * `getResolvedScaleType()`.
     *
     * @returns {ScaleWithProps}
     */
    getScale() {
        if (this.#resolvingScaleProps > 0) {
            throw new Error(
                `Scale dependency cycle: channel "${this.channel}" cannot read its own scale while its domain is being resolved.`
            );
        }
        if (this.#scaleManager.initializingRange) {
            throw new Error(
                `Scale dependency cycle: channel "${this.channel}" reads its scale while its range is being initialized.`
            );
        }
        return this.#scaleManager.scale ?? this.initializeScale();
    }

    /**
     * Initializes the scale instance once resolution has stabilized.
     *
     * @returns {ScaleWithProps}
     */
    initializeScale() {
        if (this.#scaleManager.scale) {
            return this.#scaleManager.scale;
        }

        let props = this.#getMergedScaleProps();
        let configuredDomain;
        /** @type {import("../spec/channel.js").Scalar[]} */
        let initialDomain;
        if (props === null || props.type === "null") {
            props = { type: "null" };
        } else {
            if (hasGroupingGaps(props) && !["x", "y"].includes(this.channel)) {
                throw new Error(
                    "Grouping gaps require a positional index, locus, band, or point scale."
                );
            }

            this.#resolvingScaleProps += 1;
            try {
                configuredDomain = this.#bindConfiguredDomain();
                initialDomain =
                    this.#readConfiguredDomain(configuredDomain) ??
                    resolveDefaultDomain(
                        this.type,
                        (assembly) => this.#getLocusExtent(assembly),
                        undefined,
                        props.assembly
                    );
            } finally {
                this.#resolvingScaleProps -= 1;
            }
            props = this.#scaleManager.domainProps(
                props,
                initialDomain,
                this.isDomainDefinedExplicitly()
            );
        }

        const previousRuntime = this.#domainRuntime;
        try {
            const scale = this.#scaleManager.createScale(props, (domain) => {
                if (!this.#domainState) {
                    this.#domainRuntime = new DomainRuntime({
                        runtime: this.#resolutionView.paramRuntime,
                        manager: this.#scaleManager,
                        animator: this.#viewContext.animator,
                        domain,
                        resetDomain:
                            this.#scaleManager.normalizeDomain(initialDomain),
                        renderImmediately: () =>
                            this.#viewContext.renderImmediately(),
                        notifyDomain: () => this.#notifyListeners("domain"),
                        notifyViewport: () => this.#notifyListeners("viewport"),
                        publishZoom: () => this.publishZoom(),
                    });
                    this.#domainRuntime.onFrame = (finished) =>
                        this.navigation?.frame(finished);
                    this.#domainRuntime.onReady = () =>
                        this.navigation?.refresh();
                    this.#domainRuntime.syncSelection = () =>
                        this.syncLinkedSelectionFromDomain();
                } else {
                    this.#scaleManager.mirrorDomain(
                        this.#domainState.visibleDomain,
                        this.#domainState.gapDomain
                    );
                }
                return this.#domainRuntime.stateRef;
            });
            this.bindDomainInputs(configuredDomain);
            return scale;
        } catch (error) {
            this.#domainInputs?.dispose();
            this.#domainInputs = undefined;
            this.#scaleManager.resetScale();
            if (this.#domainRuntime !== previousRuntime) {
                this.#domainRuntime?.dispose();
            }
            this.#domainRuntime = previousRuntime;
            throw error;
        }
    }

    /** Final mapping producer, stable across configuration replacement. */
    getMappingRef() {
        if (!this.#scaleManager.initializingRange) this.getScale();
        return this.#scaleManager.mapping;
    }

    /** Observe completed mapping changes; disposal is owned by the consumer.
     * @param {() => void} listener
     * @returns {() => void}
     */
    observeMapping(listener) {
        return this.#runtime.effect([this.getMappingRef()], listener);
    }

    /** Assembly conversion depends on configuration, not range or navigation. */
    getConfigurationRef() {
        return (this.#configurationRef ??= this.#runtime.signal(
            "scale configuration",
            0
        ));
    }

    /** Internal stable dependency; independent of final range/mapping. */
    getDomainRef() {
        this.getDomain();
        return this.#domainRuntime.domain;
    }

    /** Full group bounds, independent of navigation and output range. */
    getFullExtentRef() {
        this.getScale();
        return (this.#fullExtentRef ??= this.#runtime.computed(
            "scale full extent",
            [this.#domainRuntime.stateRef, this.getConfigurationRef()],
            () => {
                const state = this.#domainRuntime.state;
                if (this.type === LOCUS) {
                    return { extent: this.#getLocusExtent(), ready: true };
                }
                if (
                    this.isDomainDefinedExplicitly() &&
                    !this.#getLinkedSelectionInfo()
                ) {
                    return {
                        extent: /** @type {readonly number[]} */ (
                            state.resetDomain
                        ),
                        ready: true,
                    };
                }
                // An inferred reference assumes full data; a viewport-derived
                // index domain would cover only its initial viewport.
                return {
                    extent: /** @type {readonly number[]} */ (
                        state.initialReference
                    ),
                    ready: state.phase === "ready",
                };
            },
            { equals: (a, b) => deepEqual(a, b) }
        ));
    }

    /** @returns {any[]} A fresh snapshot of the committed display. */
    getDomain() {
        if (this.#resolvingScaleProps > 0) {
            throw new Error(
                `Scale dependency cycle: channel "${this.channel}" cannot read its own domain while its domain is being resolved.`
            );
        }
        // The underlying scale getter returns a fresh array. Treat this as a
        // read-only snapshot rather than a mutable backing store.
        // Domain configuration precedes range binding. Reading that domain
        // from this scale's range expression is acyclic and must be allowed.
        if (!this.#scaleManager.scale) {
            this.initializeScale();
        }
        return Array.from(this.#domainState.visibleDomain);
    }

    /**
     * Extracts and unions the data domains of all participating views.
     *
     * @return { DomainArray }
     */
    getDataDomain() {
        if (this.#domainInputs) return this.#domainInputs.readData();
        const members = this.#getActiveMembers(this.#getDataMembers());
        const viewportMode = this.#getViewportDomainMode();
        return viewportMode
            ? resolveVisibleDataDomain(
                  members,
                  this.type,
                  getDomainAccessors,
                  (member) => this.#getViewportConstraints(member, viewportMode)
              )
            : resolveDataDomain(members, this.type, getDomainAccessors);
    }

    /**
     * @returns {NumericDomain | ComplexDomain}
     */
    getComplexDomain() {
        return this.toComplexDomain(this.getDomain());
    }

    /** @param {number[]} domain */
    toComplexDomain(domain) {
        if (this.type === LOCUS) {
            const [start, end] = domain;
            // Public locus endpoints are inclusive; convert each covered base
            // as a point, not as a half-open interval (including one-base views).
            return /** @type {import("../spec/scale.js").ComplexDomain} */ ([
                this.toComplex(Math.floor(start)),
                this.toComplex(Math.ceil(end) - 1),
            ]);
        }
        return /** @type {NumericDomain | ComplexDomain} */ (
            toComplexInterval(
                this.#getGenomeSource(),
                toExternalIndexLikeInterval(this.type, domain)
            )
        );
    }

    /**
     * Returns detached contigs for the assembly resolved by this locus scale.
     * @returns {import("../types/coordinates.js").CoordinateAssembly}
     */
    getAssembly() {
        if (this.type !== LOCUS)
            throw new Error("Assembly access requires a locus scale.");
        const genome = this.#scaleManager.getLocusGenome(
            this.getAssemblyRequirement().assembly
        );
        return {
            contigs: genome.chromosomes.map(({ name, size }) => ({
                name,
                size,
            })),
        };
    }

    /**
     * Returns metadata about a selection-linked domain, if present.
     */
    getLinkedSelectionDomainInfo() {
        const linkInfo = this.#getLinkedSelectionInfo();
        if (!linkInfo) {
            return;
        }

        const root = this.#resolutionView.getLayoutAncestors().at(-1);
        return {
            param: linkInfo.param,
            encoding: linkInfo.encoding,
            persist: !!root && hasPersistentIntervalSelection(root, linkInfo),
        };
    }

    /**
     * Return true if the scale is zoomable and the current domain differs from the initial domain.
     *
     * @returns true if zoomed
     */
    isZoomed() {
        return this.#interactionController.isZoomed();
    }

    /**
     * Returns true if zooming is supported and allowed in view spec.
     */
    isZoomable() {
        const props = this.#getMergedScaleProps();
        if (props === null || props.type === "null") {
            return false;
        }

        return supportsScaleNavigation(props.type) && !!props.zoom;
    }

    /**
     * Returns true when the scale has an explicitly configured bounded zoom
     * extent whose boundary ticks can be identified independently of the
     * current viewport domain.
     */
    hasConfiguredZoomExtent() {
        const zoom = this.#getMergedScaleProps().zoom;
        return (
            typeof zoom == "object" &&
            zoom.extent !== undefined &&
            zoom.extent !== "unbounded"
        );
    }

    /**
     * Pans (translates) and zooms using a specified scale factor.
     *
     * @param {number} scaleFactor
     * @param {number} scaleAnchor
     * @param {number} pan
     * @param {number} [axisLength] Actual occurrence extent in CSS pixels.
     * @returns {boolean} true if the scale was zoomed
     */
    zoom(scaleFactor, scaleAnchor, pan, axisLength) {
        return this.#interactionController.zoom(
            scaleFactor,
            scaleAnchor,
            pan,
            axisLength
        );
    }

    /**
     * Zooms to the given interval, optionally animating the transition.
     *
     * Locus intervals with explicit numeric or chromosome-relative endpoints
     * use a zero-based inclusive upper endpoint for compatibility. Convert
     * half-open coordinate/search intervals by subtracting one from the upper
     * position. Standardizing genomic interval APIs is tracked for v2.0 in
     * {@link https://github.com/genome-spy/genome-spy/issues/620 | #620}.
     *
     * @param {NumericDomain | ComplexDomain} domain
     * @param {import("../types/scaleResolutionApi.js").ZoomToOptions | boolean | number} [options]
     *      Zoom options. Passing the duration directly as a boolean or number is deprecated.
     */
    async zoomTo(domain, options = false) {
        return this.#interactionController.zoomTo(domain, options);
    }

    /**
     * Resets the current domain to the initial one
     *
     * @returns true if the domain was changed
     */
    resetZoom() {
        if (this.navigation) return this.navigation.reset();
        return this.#interactionController.resetZoom();
    }

    /**
     * Returns the zoom level with respect to the reference domain span (the original domain).
     *
     * In principle, this is highly specific to positional channels. However, zooming can
     * be generalized to other quantitative channels such as color, opacity, size, etc.
     */
    getZoomLevel() {
        if (!this.isZoomable()) {
            return 1.0;
        }
        return this.#interactionController.getZoomLevel();
    }

    /**
     * Returns a stable reactive reference to the current zoom level.
     * The producer is allocated only when an expression consumes it.
     *
     * @returns {import("../paramRuntime/types.js").ParamRef<number>}
     */
    getZoomLevelRef() {
        if (!this.#zoomLevelRef) {
            // TODO: Replace this revision bridge with a DomainRuntime zoom ref
            // if the complete zoom state becomes graph-native.
            this.#zoomRevisionRef = this.#runtime.signal(
                "zoom publication revision",
                0
            );
            this.#zoomLevelRef = this.#runtime.computed(
                "scale zoom level",
                [this.#zoomRevisionRef, this.getConfigurationRef()],
                () => this.getZoomLevel()
            );
        }
        return this.#zoomLevelRef;
    }

    /**
     * Returns the length of the axis in pixels. Chooses the smallest of the views.
     * They should all be the same, but some exotic configuration might break that assumption.
     *
     * This method is needed because positional channels have unit ranges and the
     * length of the axis is not directly available from the scale. Ideally, ranges would
     * be configured as pixels, but that is yet to be materialized.
     */
    getAxisLength() {
        if (this.channel !== "x" && this.channel !== "y") {
            throw new Error(
                "Axis length is only defined for x and y channels!"
            );
        }

        const lengths = Array.from(this.#members)
            .map(
                (m) =>
                    m.view.layoutCoords?.[
                        getPrimaryChannel(m.channel) === "x"
                            ? "width"
                            : "height"
                    ]
            )
            .filter((len) => len > 0);

        return lengths.length
            ? lengths.reduce((a, b) => Math.min(a, b), 10000)
            : 0;
    }

    /**
     * Inverts a value in range to a value on domain. Returns an object in
     * case of locus scale.
     *
     * @param {number} value
     */
    invertToComplex(value) {
        const scale = this.getScale();
        if ("invert" in scale) {
            const inverted = /** @type {number} */ (scale.invert(value));
            return this.toComplex(inverted);
        } else {
            throw new Error("The scale does not support inverting!");
        }
    }

    /**
     * @param {number} value
     */
    toComplex(value) {
        return toComplexValue(this.#getGenomeSource(), value);
    }

    /**
     * @param {number | ChromosomalLocus} complex
     * @returns {number}
     */
    fromComplex(complex) {
        return fromComplexValue(this.#getGenomeSource(), complex);
    }

    /**
     * @param {ScalarDomain | ComplexDomain} interval
     * @returns {number[]}
     */
    fromComplexInterval(interval) {
        if (this.type == LOCUS) {
            return locusFromComplexInterval(
                this.#getGenomeSource(this.getAssemblyRequirement().assembly),
                interval
            );
        }
        return /** @type {number[]} */ (interval);
    }
}

/**
 * Normalizes member-specific scale URLs so that inline `scale.assembly.url`
 * values resolve against the member view's base URL before scale props are
 * merged.
 *
 * @template {ChannelWithScale}[T=ChannelWithScale]
 * @param {ScaleResolutionMember<T>} member
 * @returns {ScaleResolutionMember<T>}
 */
function normalizeMember(member) {
    const scale = member.channelDef.scale;
    const assembly = scale?.assembly;
    if (!scale || !assembly || typeof assembly !== "object") {
        return member;
    }

    if (!("url" in assembly)) {
        return member;
    }

    const resolvedUrl = resolveUrl(member.view.getBaseUrl(), assembly.url);
    if (resolvedUrl === assembly.url) {
        return member;
    }

    return {
        ...member,
        channelDef: {
            ...member.channelDef,
            scale: {
                ...scale,
                assembly: {
                    ...assembly,
                    url: resolvedUrl,
                },
            },
        },
    };
}

/**
 * Authored-domain authority comes from a changed declaration, not range-only
 * recreation or a different data-derived candidate.
 * @param {import("../spec/scale.js").Scale | undefined} previous
 * @param {import("../spec/scale.js").Scale | undefined} next
 */
function domainConfigurationChanged(previous, next) {
    return [
        "domain",
        "domainMin",
        "domainMid",
        "domainMax",
        "domainRaw",
        "nice",
        "zero",
        "padding",
        "exponent",
        "constant",
        "assembly",
        "type",
    ].some((key) => {
        const property = /** @type {keyof import("../spec/scale.js").Scale} */ (
            key
        );
        const a = previous?.[property];
        const b = next?.[property];
        return !deepEqual(a, b);
    });
}
