import ContainerView from "@genome-spy/core/view/containerView.js";
import { html } from "lit";
import { invertBandPosition } from "@genome-spy/core/scales/bandMapping.js";
import { invertScalePosition } from "@genome-spy/core/scales/scalePosition.js";
import {
    FlexDimensions,
    mapToPixelCoords,
} from "@genome-spy/core/view/layout/flexLayout.js";
import { MetadataView } from "./metadata/metadataView.js";
import MetadataIdentitySource from "./metadata/metadataIdentitySource.js";
import Padding from "@genome-spy/core/view/layout/padding.js";
import clamp from "@genome-spy/core/utils/clamp.js";
import createDataSource from "@genome-spy/core/data/sources/dataSourceFactory.js";
import { readDataSourceRows } from "@genome-spy/core/data/flowInit.js";
import { cloneWithSpecOrigin } from "@genome-spy/core/utils/specOrigin.js";
import UnitView from "@genome-spy/core/view/unitView.js";
import SampleGroupView from "./sampleGroupView.js";
import {
    getFlattenedGroupHierarchy,
    getNonemptyGroupPaths,
    SAMPLE_SLICE_NAME,
    sampleSlice,
    augmentAttributeAction,
    sampleSelector,
} from "./state/sampleSlice.js";
import { resetProvenanceHistory } from "../state/provenanceBaseline.js";
import { getActionInfo } from "./state/actionInfo.js";
import CompositeAttributeInfoSource from "./compositeAttributeInfoSource.js";
import { subscribeTo, withMicrotask } from "../state/subscribeTo.js";
import {
    LocationManager,
    getClosestSampleLocationAt,
    getSampleLocationAt,
} from "./locationManager.js";
import { contextMenu, DIVIDER } from "../utils/ui/contextMenu.js";
import {
    interactionToZoom,
    stopPanInertia,
} from "@genome-spy/core/view/zoom.js";
import { normalizeWheelScrollDelta } from "@genome-spy/core/utils/interactionEvent.js";
import { countPerformance } from "@genome-spy/core/debug/performanceProfiler.js";
import {
    propagateInteraction,
    propagateInteractionSurface,
} from "@genome-spy/core/view/interactionRouting.js";
import Rectangle from "@genome-spy/core/view/layout/rectangle.js";
import { faArrowsAltV, faXmark } from "@fortawesome/free-solid-svg-icons";
import GridChild, {
    createBackground,
    createBackgroundStroke,
} from "@genome-spy/core/view/gridView/gridChild.js";
import { getExternalAxisOverhang } from "@genome-spy/core/view/axisView.js";
import { isAggregateSamplesSpec } from "./specGuards.js";
import getViewAttributeInfo from "./viewAttributeInfoSource.js";
import { translateAxisCoords } from "@genome-spy/core/view/gridView/gridView.js";
import { arrangeLocalLegends } from "@genome-spy/core/view/gridView/legendLayout.js";
import { getLegendResolutionOwners } from "@genome-spy/core/view/gridView/legendCollection.js";
import { isInsideLegend } from "@genome-spy/core/view/gridView/gridChildLegends.js";
import Scrollbar from "@genome-spy/core/view/gridView/scrollbar.js";
import { SampleLabelView } from "./sampleLabelView.js";
import {
    awaitSubtreeLazyReady,
    buildReadinessRequest,
} from "@genome-spy/core/view/dataReadiness.js";
import {
    asSelectionConfig,
    isActiveIntervalSelection,
    isIntervalSelectionConfig,
} from "@genome-spy/core/selection/selection.js";
import { normalizeSampleViewSpec } from "./sampleViewSpecNormalizer.js";
import { viewSettingsSlice } from "../viewSettingsSlice.js";
import { getViewVisibilityKey } from "../viewSettingsUtils.js";
import { resolveViewRef } from "./viewRef.js";
import {
    buildIntervalAggregationMenu,
    buildPointQueryMenu,
    formatPointContextLabel,
    getContextMenuFieldInfos,
    getUnavailablePointQueryViews,
    resolveIntervalSelection,
} from "./contextMenuBuilder.js";
import { ReadyWaiterSet } from "../utils/readyGate.js";
import { resolveIntervalReference } from "./intervalReferenceResolver.js";
import {
    getParamSelector,
    resolveParamSelector,
    markViewAsChrome,
    visitNonChromeViews,
} from "@genome-spy/core/view/viewSelectors.js";
import { createClipOptions } from "@genome-spy/core/view/renderingContext/clipOptions.js";
import { isContinuous, isDiscrete } from "vega-scale";
import {
    MULTIPLE_POINT_SELECTION_PARAMS_REASON,
    resolveSelectionExpansionContext,
} from "../state/selectionExpansionContext.js";
import { createSelectionExpansionMenuItem } from "../state/selectionExpansionMenu.js";
import SampleChromeLayout from "./sampleChromeLayout.js";

/** @type {import("./types.js").AttributeIdentifierType} */
const VALUE_AT_LOCUS = "VALUE_AT_LOCUS";

/**
 * Implements faceting of multiple samples. The samples are displayed
 * as tracks and optional metadata.
 *
 */
export default class SampleView extends ContainerView {
    disposed = false;

    /** @type {<T>(operation: () => T) => T} App admission boundary; standalone test views execute directly. */
    runCohortOperation = (operation) => operation();

    /** @type {((metadataView: MetadataView) => void) | undefined} */
    onMetadataViewsChanged;

    /**
     * @typedef {import("./state/sampleState.js").Sample} Sample
     * @typedef {import("@genome-spy/core/view/layout/flexLayout.js").LocSize} LocSize
     * @typedef {import("@genome-spy/core/view/view.js").default} View
     * @typedef {import("@genome-spy/core/view/layerView.js").default} LayerView
     * @typedef {import("@genome-spy/core/view/concatView.js").default} ConcatView
     * @typedef {import("@genome-spy/core/genome/genome.js").ChromosomalLocus} ChromosomalLocus
     * @typedef {import("@genome-spy/core/data/sources/lazy/singleAxisLazySource.js").DataReadinessRequest} DataReadinessRequest
     */

    /** @type {Rectangle} */
    childCoords;

    /** @type {Rectangle} */
    sidebarCoords;

    /** @type {LocationManager} */
    locationManager;

    /** @type {number} */
    #preparedLayoutHeight = 0;

    #summaryHeight = 0;

    /** @type {SampleGridChild} */
    #gridChild;

    /** @type {View[]} Children owned before the grid wrapper can be constructed. */
    #initializingChildren = [];

    /** @type {import("@genome-spy/core/data/sources/dataSource.js").default | undefined} */
    #identitySource;

    /** @type {Promise<void> | undefined} */
    #identityLoad;

    /** @type {import("@genome-spy/core/paramRuntime/types.js").WritableParamRef<readonly import("@genome-spy/core/data/columnar/transforms/mergeFacets.js").MergeGroup[]> | undefined} */
    #summaryMembership;

    /** @type {ConcatView} */
    #sidebarView;

    /** @type {import("@genome-spy/core/scales/scaleResolution.js").default | undefined} */
    #rowScaleResolution;

    #rowScaleRevision = -1;

    /** @type {number} Recorded so that peek can be offset correctly */
    #lastMouseY = -1;

    #stickySummaries = false;

    /** @type {ReadyWaiterSet<import("@genome-spy/core/view/view.js").default>} */
    #subtreeDataReadyWaiters = new ReadyWaiterSet(
        "Subtree data readiness was aborted."
    );

    /** @type {(param: any) => void} */
    #sampleHeightParam;

    /** @type {(value: string[]) => void} */
    #visibleSamplesParam;

    /** @type {string[]} */
    #lastVisibleSamples = [];

    /** @type {(value: Record<string, any>) => void} */
    #visibleSampleMetadataParam;

    /** @type {(value: number) => void} */
    #scrollbarOpacitySetter;

    /** @type {import("@genome-spy/core/types/rendering.js").RenderingOptions[]} */
    #sampleRenderOptions = [];

    /** @type {import("./sampleViewTypes.js").SampleLocation[] | undefined} */
    #sampleRenderLocationSource;

    #sampleRenderHeight = 0;

    #sampleRenderTopologyRevision = -1;

    #selectionExpansionMultiParamWarningShown = false;

    // A close-up transition invalidates any pending wheel zoom replay.
    #wheelChartOwner = {};

    /**
     *
     * @param {import("@genome-spy/app/spec/sampleView.js").SampleSpec} spec
     * @param {import("@genome-spy/core/types/viewContext.js").default} context
     * @param {ContainerView} layoutParent
     * @param {import("@genome-spy/core/view/view.js").default} dataParent
     * @param {string} name
     * @param {import("../state/provenance.js").default} provenance
     * @param {import("../state/intentExecutor.js").default<any>} intentExecutor
     */
    constructor(
        spec,
        context,
        layoutParent,
        dataParent,
        name,
        provenance,
        intentExecutor,
        /** @type {import("../charts/plotDialog.js").PlotBookmarkContext | undefined} */ plotBookmarkContext = undefined
    ) {
        const normalized = normalizeSampleViewSpec(spec);
        super(spec, context, layoutParent, dataParent, name);

        this.provenance = provenance;
        /** @type {import("../charts/plotDialog.js").PlotBookmarkContext | undefined} */
        this.plotBookmarkContext = plotBookmarkContext;

        for (const warning of normalized.warnings) {
            console.warn(warning);
        }

        this.spec = normalized.spec;
        this.#stickySummaries = spec.stickySummaries ?? true;

        try {
            this.#initViewHelpers();
            this.#setupBroadcastHandlers();
            this.#setupInteractionHandlers();
            this.#initAttributeInfo();
            this.#setupActionAugmenter(intentExecutor);
            this.#setupStoreSubscriptions();
            this.#visibleSamplesParam = this.paramRuntime.allocateSetter(
                "visibleSamples",
                []
            );
            this.#visibleSampleMetadataParam = this.paramRuntime.allocateSetter(
                "visibleSampleMetadata",
                createVisibleSampleMetadataProxy(this.sampleHierarchy, [])
            );

            this.getSamples = () => sampleSelector(this.sampleHierarchy);

            if (this.spec.samples.identity) {
                this.#configureSampleIdentity();
            } else {
                // TODO: schedule: extractSamplesFromData()
            }
        } catch (error) {
            this.disposed = true;
            super.dispose();
            throw error;
        }
    }

    /**
     * Initialize attribute info wiring and provenance action info source
     */
    #initAttributeInfo() {
        const slice = sampleSlice;
        this.compositeAttributeInfoSource.addAttributeInfoSource(
            VALUE_AT_LOCUS,
            (attributeIdentifier) =>
                getViewAttributeInfo(this, attributeIdentifier)
        );

        const getAttributeInfo = (
            /** @type {import("./types.js").AttributeIdentifier} */ attribute
        ) => this.compositeAttributeInfoSource.getAttributeInfo(attribute);

        // Register an action-info source so provenance UI can show readable titles
        this.registerDisposer(
            this.provenance.addActionInfoSource(
                (
                    /** @type {import("@reduxjs/toolkit").PayloadAction<any>} */ action
                ) => getActionInfo(action, getAttributeInfo)
            )
        );

        // Expose slice actions to the view
        this.actions = slice.actions;
    }

    /**
     * Setup broadcast handlers for lifecycle events
     */
    #setupBroadcastHandlers() {
        this._addBroadcastHandler("subtreeDataReady", (message) => {
            if (!message.payload || !("subtreeRoot" in message.payload)) {
                return;
            }
            const subtreeRoot = message.payload.subtreeRoot;
            if (!this.#gridChild?.view) {
                return;
            }
            this.#resolveSubtreeReadyWaiters(subtreeRoot);
            if (
                subtreeRoot === this.#gridChild.view ||
                this.#gridChild.view.getDataAncestors().includes(subtreeRoot)
            ) {
                // Extract samples only from the main data subtree, not metadata/sidebar.
                // TODO: Add a test that asserts subtreeDataReady from metadata does not
                // trigger sample extraction.
                // TODO: This assumes the main data subtree is fully loaded for all
                // child views; if visibility gating changes, revisit this logic.
                this.#extractSamplesFromData();
            }
        });
        this._addBroadcastHandler("layout", () => {
            this.locationManager.resetLocations();
        });
    }

    /**
     * Resolves any waiters whose subtree is covered by the ready message.
     *
     * @param {import("@genome-spy/core/view/view.js").default} subtreeRoot
     */
    #resolveSubtreeReadyWaiters(subtreeRoot) {
        this.#subtreeDataReadyWaiters.resolveMatching(subtreeRoot);
    }

    /**
     * Waits for a subtree data-ready broadcast for the given view.
     *
     * @param {import("@genome-spy/core/view/view.js").default} subtreeRoot
     * @param {AbortSignal} [signal]
     * @param {DataReadinessRequest} [readinessRequest]
     * @returns {Promise<void>}
     */
    #awaitSubtreeDataReady(subtreeRoot, signal, readinessRequest) {
        if (readinessRequest) {
            return awaitSubtreeLazyReady(
                this.context,
                subtreeRoot,
                readinessRequest,
                signal
            );
        }
        const ancestors = subtreeRoot.getDataAncestors();
        return this.#subtreeDataReadyWaiters.wait(
            (readyRoot) =>
                readyRoot === subtreeRoot || ancestors.includes(readyRoot),
            signal
        );
    }

    /**
     * Resolves a view for a view-backed attribute specifier.
     *
     * @param {import("./sampleViewTypes.js").ViewAttributeSpecifier} specifier
     * @returns {import("@genome-spy/core/view/view.js").default}
     */
    #resolveViewForSpecifier(specifier) {
        return resolveViewRef(this, specifier.view);
    }

    /**
     * Ensures the view is visible so dataflow wiring is active.
     *
     * @param {import("@genome-spy/core/view/view.js").default} view
     */
    #ensureViewVisible(view) {
        const ancestors = view.getLayoutAncestors();
        const hidden = ancestors.find(
            (ancestor) =>
                ancestor.visibilityIsExpression && !ancestor.isVisibleInSpec()
        );
        if (hidden)
            throw new Error(
                `Cannot reveal "${view.name}" because "${hidden.name}" is hidden by its visibility expression.`
            );

        for (const ancestor of ancestors) {
            if (ancestor.visibilityIsExpression) continue;
            const selectorKey = getViewVisibilityKey(ancestor);
            if (!selectorKey) {
                continue;
            }
            this.provenance.store.dispatch(
                viewSettingsSlice.actions.setVisibility({
                    key: selectorKey,
                    visibility: true,
                })
            );
        }
    }

    /**
     * Resolves the x-domain to zoom to for a view-backed attribute.
     *
     * @param {import("./sampleViewTypes.js").ViewAttributeSpecifier | import("./sampleViewTypes.js").IntervalCarrier} specifier
     * @returns {import("@genome-spy/core/spec/scale.js").NumericDomain | import("@genome-spy/core/spec/scale.js").ComplexDomain}
     */
    #resolveViewAttributeDomain(specifier) {
        /** @type {[any, any]} */
        let domain;
        const domainAtActionTime =
            "domainAtActionTime" in specifier
                ? specifier.domainAtActionTime
                : undefined;
        if (domainAtActionTime) {
            domain = /** @type {[any, any]} */ (domainAtActionTime);
        } else {
            if ("interval" in specifier) {
                domain = /** @type {[any, any]} */ (
                    resolveIntervalReference(this, specifier.interval)
                );
            } else if ("locus" in specifier) {
                domain = [specifier.locus, specifier.locus];
            } else {
                throw new Error("Unsupported view attribute specifier.");
            }
        }

        if (
            typeof domain[0] === "string" ||
            typeof domain[1] === "string" ||
            typeof domain[0] === "boolean" ||
            typeof domain[1] === "boolean"
        ) {
            throw new Error(
                "Cannot zoom x scale using a non-numeric or non-locus domain."
            );
        }

        return /** @type {import("@genome-spy/core/spec/scale.js").NumericDomain | import("@genome-spy/core/spec/scale.js").ComplexDomain} */ (
            domain
        );
    }

    /**
     * Waits for the view subtree to satisfy the current x-domain readiness after
     * an action. Uses lazy-source readiness checks so it does not depend on
     * subtreeDataReady broadcasts.
     *
     * @param {import("./sampleViewTypes.js").ViewAttributeSpecifier} specifier
     * @param {import("./types.js").AttributeEnsureContext} [context]
     * @returns {Promise<void>}
     */
    async awaitViewAttributeProcessed(specifier, context = {}) {
        const view = this.#resolveViewForSpecifier(specifier);

        await this.#awaitSubtreeDataReady(
            view,
            context.signal,
            buildReadinessRequest(view, ["x"])
        );
    }

    /**
     * Waits until metadata updates have applied data and domains.
     *
     * @param {AbortSignal} [signal]
     * @returns {Promise<void>}
     */
    awaitMetadataReady(signal) {
        return (
            this.metadataView?.awaitMetadataReady(signal) ?? Promise.resolve()
        );
    }

    /**
     * Ensures that a view-backed attribute is available for access.
     *
     * @param {import("./sampleViewTypes.js").ViewAttributeSpecifier} specifier
     * @param {import("./types.js").AttributeEnsureContext} [context]
     * @returns {Promise<void>}
     */
    async ensureViewAttributeAvailability(specifier, context = {}) {
        const view = this.#resolveViewForSpecifier(specifier);
        const resolution = view.getScaleResolution("x");
        if (!resolution) {
            throw new Error(
                `No x scale resolution found for view: ${view.name}`
            );
        }

        const { type } = resolution.getScale();
        if (isContinuous(type) && !isDiscrete(type)) {
            const domain = this.#resolveViewAttributeDomain(specifier);
            await resolution.zoomTo(domain);
        }

        // A visibility expression may depend on the action's target viewport.
        this.#ensureViewVisible(view);

        // Let the queued visibility refresh attach newly visible collectors.
        await Promise.resolve();

        // Assumes the main sample subtree shares the x-scale resolution; if
        // that changes, switch to per-view readiness requests.
        await this.#awaitSubtreeDataReady(
            view,
            context.signal,
            buildReadinessRequest(view, ["x"])
        );
    }

    /**
     * Setup interaction and keyboard handlers
     */
    #setupInteractionHandlers() {
        const context = this.context;
        this.addInteractionListener("mousemove", (event) => {
            this.#lastMouseY = event.point.y - this.childCoords.presented().y;
        });

        this.addInteractionListener("mouseleave", () => {
            this.#lastMouseY = -1;
        });

        this.addInteractionListener(
            "wheel",
            (event) => {
                const wheelEvent = event.wheelEvent;
                if (this.locationManager.isCloseup() && !wheelEvent.ctrlKey) {
                    this.#scrollSamples(
                        normalizeWheelScrollDelta(
                            wheelEvent,
                            this.childCoords.height
                        )
                    );

                    // Preserve horizontal navigation and authored wheel observers.
                    // A vertical scroll consumes the entire delta vector.
                    event.setWheelDeltas(
                        Math.abs(wheelEvent.deltaX) >
                            Math.abs(wheelEvent.deltaY)
                            ? wheelEvent.deltaX
                            : 0,
                        0
                    );
                }
            },
            true
        );

        // Keyboard handlers
        this.registerDisposer(
            context.addKeyboardListener(
                "keydown",
                (/** @type {KeyboardEvent} */ event) => {
                    if (event.code == "KeyE" && !event.repeat) {
                        this.#openCloseup();
                    }
                }
            )
        );
        this.registerDisposer(
            context.addKeyboardListener(
                "keyup",
                (/** @type {KeyboardEvent} */ event) => {
                    if (event.code == "KeyE") {
                        this.#togglePeek(false);
                    }
                }
            )
        );
    }

    /** @param {number} delta */
    #scrollSamples(delta) {
        stopPanInertia(this.context.animator);
        this.locationManager.setScrollOffset(
            this.locationManager.getScrollOffset() + delta
        );

        this.#gridChild.scrollbars.vertical?.setViewportOffset(
            this.locationManager.getScrollOffset(),
            { notify: false, syncSmoother: true }
        );

        this.context.animator.requestRender();
    }

    /** Initialize view helper instances (attribute source, coords, location manager) */
    #initViewHelpers() {
        this.compositeAttributeInfoSource = new CompositeAttributeInfoSource();
        this.childCoords = Rectangle.ZERO;
        this.sidebarCoords = Rectangle.ZERO;

        this.locationManager = new LocationManager({
            getSampleHierarchy: () => this.sampleHierarchy,
            getHeight: () =>
                this.#preparedLayoutHeight || this.childCoords.height,
            getSummaryHeight: () => this.#summaryHeight,
            onLocationUpdate: ({ sampleHeight }) => {
                this.#sampleHeightParam?.(sampleHeight);
                this.#syncRowScale();
            },
            viewContext: this.context,
            isStickySummaries: () => this.#stickySummaries,
            sampleLayout: this.spec.sampleLayout,
        });
        this.registerDisposer(() => this.locationManager.dispose());
    }

    /**
     * Wire intent executor and related DI (action augmenters).
     * @param {import("../state/intentExecutor.js").default<any>} intentExecutor
     */
    #setupActionAugmenter(intentExecutor) {
        this.intentExecutor = intentExecutor;

        // Attach an augmenter that enriches actions with attribute info when applicable
        /**
         * Augments attribute-related actions with accessed values so reducers can
         * stay pure and provenance remains based on serializable intent actions.
         * @param {import("@reduxjs/toolkit").PayloadAction<any>} action
         */
        const augmenter = (action) => {
            const getAttributeInfo =
                this.compositeAttributeInfoSource.getAttributeInfo.bind(
                    this.compositeAttributeInfoSource
                );
            return augmentAttributeAction(
                action,
                this.sampleHierarchy,
                getAttributeInfo
            );
        };
        intentExecutor.addActionAugmenter(augmenter);
        this.registerDisposer(() =>
            intentExecutor.removeActionAugmenter(augmenter)
        );
    }

    /**
     * Setup subscriptions for provenance-driven updates.
     */
    #setupStoreSubscriptions() {
        this.registerDisposer(
            subscribeTo(
                this.provenance.store,
                () => this.sampleHierarchy.rootGroup,
                withMicrotask(() => {
                    if (this.disposed) return;
                    this.locationManager.reset();
                    this.#summaryMembership?.set(this.#getSummaryGroups());
                    this.sampleGroupView?.updateGroups();
                    this.#updateVisibleSamplesParam();
                    this.#updateVisibleSampleMetadataParam();
                    this.context.requestLayoutReflow();
                })
            )
        );
        this.registerDisposer(
            subscribeTo(
                this.provenance.store,
                () => this.sampleHierarchy.sampleMetadata,
                withMicrotask(() => {
                    if (!this.disposed)
                        this.#updateVisibleSampleMetadataParam();
                })
            )
        );
    }

    async initializeChildren() {
        const childSpec = this.context.getSpecOrigin
            ? cloneWithSpecOrigin(this.spec.spec)
            : structuredClone(this.spec.spec);
        childSpec.params ??= [];
        childSpec.params.push({
            name: "height",
            value: 0,
        });

        const summaryViews = /** @type {ConcatView} */ (
            await this.context.createOrImportView(
                {
                    configurableVisibility: false,
                    resolve: {
                        axis: { x: "shared" },
                        scale: { x: "shared" },
                    },
                    spacing: 0, // Let the children use padding to configure spacing
                    vconcat: [],
                },
                this,
                this,
                "sampleSummaries"
            )
        );
        this.#initializingChildren.push(summaryViews);
        summaryViews.setLegendFilter((legend) => isInsideLegend(legend));

        const sampleFacetsView = await this.context.createOrImportView(
            childSpec,
            this,
            this,
            "sample-facets",
            undefined,
            { inheritEncoding: true }
        );
        this.#initializingChildren.push(sampleFacetsView);

        this.#gridChild = new SampleGridChild(
            sampleFacetsView,
            this,
            0,
            summaryViews,
            this.spec.view
        );
        this.#initializingChildren.length = 0;

        this.#sampleHeightParam = (value) => {
            this.#gridChild.view.paramRuntime.setValue("height", value);
        };
        this.#updateVisibleSamplesParam();

        /**
         * Container for group markers and metadata.
         * @type {ConcatView}
         */
        this.#sidebarView = /** @type {ConcatView} */ (
            await this.context.createOrImportView(
                {
                    name: "sample-sidebar",
                    title: "Sidebar",
                    configurableVisibility: true,
                    params: [
                        { name: "_sampleRowIds", value: [] },
                        { name: "_sampleRowCuts", value: [] },
                        { name: "_sampleRowGap", value: 0 },
                        { name: "_sampleRowPadding", value: 0 },
                        { name: "_sampleRowStep", value: 0 },
                        { name: "_sampleRowSummaryHeight", value: 0 },
                        { name: "_sampleRowAnchor", value: 1 },
                    ],
                    scales: {
                        y: {
                            type: "band",
                            domain: { expr: "_sampleRowIds" },
                            gapPositions: { expr: "_sampleRowCuts" },
                            gapWidth: { expr: "_sampleRowGap" },
                            paddingInner: { expr: "_sampleRowPadding" },
                            // Half the inner padding on each edge preserves the row step.
                            paddingOuter: { expr: "_sampleRowPadding / 2" },
                            reverse: true,
                        },
                    },
                    resolve: {
                        scale: { default: "independent", y: "shared" },
                        axis: { default: "independent" },
                    },
                    encoding: {
                        y: null,
                    },
                    hconcat: [],
                    spacing: 8,
                    padding: { right: 8 },
                },
                this,
                this,
                "sample-sidebar"
            )
        );
        markViewAsChrome(this.#sidebarView, { skipSubtree: true });

        this.sampleGroupView = new SampleGroupView(this, this.#sidebarView);
        this.#sidebarView.appendChild(this.sampleGroupView);
        this.sampleLabelView = new SampleLabelView(this, this.#sidebarView);
        this.#sidebarView.appendChild(this.sampleLabelView);
        this.metadataView = new MetadataView(this, this.#sidebarView);
        this.#sidebarView.appendChild(this.metadataView);

        /** @type {import("@genome-spy/core/view/view.js").InteractionListener} */
        const stopSidebarZoomInteraction = (event) => {
            if (event.type === "mousedown" && event.mouseEvent.button !== 0) {
                return;
            }

            event.stopPropagation();
        };
        this.#sidebarView.addInteractionListener(
            "wheel",
            stopSidebarZoomInteraction,
            true
        );
        this.#sidebarView.addInteractionListener(
            "mousedown",
            stopSidebarZoomInteraction,
            true
        );
        this.#sidebarView.addInteractionListener(
            "touchgesture",
            stopSidebarZoomInteraction,
            true
        );

        this.#gridChild.scrollbars.vertical = new Scrollbar(
            this.#gridChild,
            "vertical",
            {
                onViewportOffsetChange: (offset) => {
                    this.locationManager.setScrollOffset(offset);
                    this.context.animator.requestRender();
                },
            }
        );
        this.#scrollbarOpacitySetter = (value) => {
            this.#gridChild.scrollbars.vertical.paramRuntime.setValue(
                "scrollbarOpacity",
                value
            );
        };

        await this.#createSummaryViews();
        await this.sampleGroupView.initializeChildren();
        await this.metadataView.initializeChildren();

        this.#gridChild.view.addInteractionListener(
            "contextmenu",
            this.#handleContextMenu.bind(this)
        );
    }

    /**
     * Creates guides for the repeated sample pane after all resolutions are ready.
     *
     * @returns {Promise<void>}
     * @override
     */
    syncGuideViews() {
        return this.#gridChild.syncGuideViews();
    }

    /**
     * @returns {Padding}
     * @override
     */
    getOverhang() {
        const sidebarWidth = this.#getSidebarWidth().px ?? 0;
        const locations = this.locationManager.getLocations();
        const chromeOverhang = this.#gridChild.sampleChromeLayout
            .getHorizontalReserve(locations)
            .add(new Padding(0, 0, 0, sidebarWidth));

        const alignedOverhangs = this.#getAlignedOverhangs();
        return chromeOverhang
            .add(alignedOverhangs.sampleOverhang.getHorizontal())
            .add(alignedOverhangs.sharedVerticalOverhang);
    }

    /**
     * Informs SampleView about the content slot size before GridView queries
     * overhang. The repeated y-axis threshold depends on fitted sample height,
     * so relying on the previous render's child coordinates would make y-axis
     * overhang stale after resize.
     *
     * @param {number} width
     * @param {number} height
     * @returns {boolean} `true` when size-dependent chrome or legend layout changed.
     */
    prepareLayoutSize(width, height) {
        const previousLocations = this.locationManager.getLocations();
        const chrome = this.#gridChild.sampleChromeLayout;
        const previousLeft = chrome.getLeftReserve(previousLocations);
        const previousRight = chrome.getRightReserve(previousLocations);

        this.#preparedLayoutHeight = height;
        this.#summaryHeight = this.#gridChild.summaryViews.getSize().height.px;

        const nextLocations = this.locationManager.getLocations();
        const chromeChanged =
            previousLeft !== chrome.getLeftReserve(nextLocations) ||
            previousRight !== chrome.getRightReserve(nextLocations);
        const legendLayoutChanged = this.#gridChild.prepareLegendLayoutSize(
            width,
            height
        );
        return chromeChanged || legendLayoutChanged;
    }

    /**
     * @returns {import("@genome-spy/core/view/layout/flexLayout.js").SizeDef}
     */
    #getSidebarWidth() {
        return this.#sidebarView.isConfiguredVisible()
            ? this.#sidebarView
                  .getSize()
                  .addPadding(this.#sidebarView.getPadding()).width
            : { px: 0 };
    }

    /**
     * SampleView aligns sidebar rows with repeated sample rows. Vertical title
     * and axis overhang from either side reserve one shared band instead of
     * shrinking the sidebar and sample pane independently.
     *
     * @returns {{
     *     sampleOverhang: Padding,
     *     sidebarVerticalOverhang: Padding,
     *     sharedVerticalOverhang: Padding,
     * }}
     */
    #getAlignedOverhangs() {
        const sampleOverhang = this.#gridChild.getOverhangWithoutYAxes();
        const sidebarVerticalOverhang = this.#sidebarView.isConfiguredVisible()
            ? this.#sidebarView.getOverhang().getVertical()
            : Padding.zero();
        const sharedVerticalOverhang = sampleOverhang
            .getVertical()
            .union(sidebarVerticalOverhang);

        return {
            sampleOverhang,
            sidebarVerticalOverhang,
            sharedVerticalOverhang,
        };
    }

    /**
     * Returns the configured size, if present. Otherwise a computed or default
     * height is returned.
     *
     * @returns {import("@genome-spy/core/view/layout/flexLayout.js").FlexDimensions}
     * @override
     */
    getSize() {
        const { view } = this.#gridChild;
        const { width } = view
            .getSize()
            .addPadding(view.getOverhang())
            .addPadding(view.getPadding());
        return new FlexDimensions(width, super.getSize().height);
    }

    /**
     * @returns {IterableIterator<View>}
     */
    *[Symbol.iterator]() {
        if (this.#sidebarView) yield this.#sidebarView;
        if (this.#gridChild) {
            yield* this.#gridChild.getChildren();
        } else {
            yield* this.#initializingChildren;
        }
    }

    #extractSamplesFromData() {
        if (this.spec.samples.identity || this.getSamples()) {
            return; // NOP
        }

        /** @type {Set<Sample["id"]>} */
        const ids = new Set();
        let hasSampleChannel = false;
        visitNonChromeViews(this.#gridChild.view, (view) => {
            if (!(view instanceof UnitView) || !view.mark.encoding.sample) {
                return;
            }
            hasSampleChannel = true;
            if (
                !view.isVisible() ||
                !view.isDataInitialized() ||
                view.isDomainInert()
            ) {
                return;
            }

            const accessor = view.getDataAccessor("sample");
            if (!accessor) return;
            for (const id of view
                .getDataReadout()
                .getDomain("nominal", accessor)) {
                ids.add(id);
            }
        });
        if (!hasSampleChannel) {
            throw new Error(
                "No explicit sample data nor sample channels found!"
            );
        }

        const samples = Array.from(ids, (id, indexNumber) => ({
            id,
            displayName: id,
            indexNumber,
        }));
        this.provenance.store.dispatch(this.actions.setSamples({ samples }));
        resetProvenanceHistory(this.provenance.store, SAMPLE_SLICE_NAME);
    }

    #configureSampleIdentity() {
        const identity = this.spec.samples.identity;
        const dataIdentity = typeof identity === "object" && "data" in identity;
        const source = dataIdentity
            ? createDataSource(identity.data, this)
            : new MetadataIdentitySource(
                  identity === "metadata" ? {} : identity,
                  this
              );
        this.#identitySource = source;
        this.registerDisposer(() => source.dispose());
    }

    /** @override */
    prepareData() {
        if (this.#identitySource) return this.ensureSampleIdentity();
    }

    /** Loads the fixed sample universe before any dependent loader or metadata action. */
    async ensureSampleIdentity() {
        if (!this.#identitySource || this.sampleHierarchy.sampleData) return;
        await (this.#identityLoad ??= this.#loadSampleIdentity());
    }

    async #loadSampleIdentity() {
        const identity = this.spec.samples.identity;
        const dataIdentity = typeof identity === "object" && "data" in identity;
        const idField = dataIdentity ? (identity.idField ?? "sample") : "id";
        const displayNameField = dataIdentity
            ? identity.displayNameField
            : "displayName";

        const rows = await readDataSourceRows(this.#identitySource);
        if (this.disposed)
            throw new DOMException(
                "The sample view was disposed.",
                "AbortError"
            );
        const samples = rows.map((datum, indexNumber) => {
            const id = String(datum[idField]);
            return {
                id,
                displayName: String(
                    (displayNameField ? datum[displayNameField] : undefined) ??
                        id
                ),
                indexNumber,
            };
        });
        this.provenance.store.dispatch(this.actions.setSamples({ samples }));
        resetProvenanceHistory(this.provenance.store, SAMPLE_SLICE_NAME);
    }

    /**
     * @returns {import("./state/sampleState.js").SampleHierarchy}
     */
    get sampleHierarchy() {
        return this.provenance.getPresentState()[SAMPLE_SLICE_NAME];
    }

    get leafSamples() {
        // TODO: Memoize using createSelector or something
        const sampleGroups =
            /** @type {import("./state/sampleState.js").SampleGroup[]} */ (
                getFlattenedGroupHierarchy(this.sampleHierarchy).map((path) =>
                    path.at(-1)
                )
            );

        return sampleGroups.map((sampleGroup) => sampleGroup.samples).flat();
    }

    /**
     * Publishes visible membership in identity order so row sorting does not
     * invalidate parameterized data sources.
     */
    #updateVisibleSamplesParam() {
        const sampleData = this.sampleHierarchy.sampleData;
        if (!this.#visibleSamplesParam || !sampleData) {
            return;
        }

        const visibleSamples = new Set(this.leafSamples);
        const samples = sampleData.ids.filter((id) => visibleSamples.has(id));
        if (arraysEqual(samples, this.#lastVisibleSamples)) {
            return;
        }

        this.#lastVisibleSamples = samples;
        this.#visibleSamplesParam(samples);
    }

    #updateVisibleSampleMetadataParam() {
        if (!this.#visibleSampleMetadataParam) {
            return;
        }

        this.#visibleSampleMetadataParam(
            createVisibleSampleMetadataProxy(
                this.sampleHierarchy,
                this.leafSamples
            )
        );
    }

    /**
     * @param {number} pos
     */
    getSampleAt(pos) {
        const match = getSampleLocationAt(
            pos,
            this.locationManager.getLocations().samples
        );
        if (match) {
            return this.sampleHierarchy.sampleData.entities[match.key];
        }
    }

    /** Publish one row camera through Core's categorical viewport. */
    #syncRowScale() {
        if (!this.#rowScaleResolution) return;
        const frame = this.locationManager.getBandLayout();
        if (!frame || frame.revision === this.#rowScaleRevision) return;
        this.#rowScaleRevision = frame.revision;

        const height = this.#preparedLayoutHeight || this.childCoords.height;
        const padding = frame.step > 0 ? (2 * frame.inset) / frame.step : 0;
        const runtime = this.#sidebarView.paramRuntime;
        runtime.runInTransaction(() => {
            runtime.setValue("_sampleRowIds", frame.sampleIds);
            runtime.setValue("_sampleRowCuts", frame.cuts);
            runtime.setValue("_sampleRowGap", frame.gap);
            runtime.setValue("_sampleRowPadding", padding);
            runtime.setValue("_sampleRowStep", frame.step);
            runtime.setValue("_sampleRowSummaryHeight", frame.summaryHeight);
            runtime.setValue("_sampleRowAnchor", 1 - frame.origin / height);
        });
        runtime.flushNow({ afterTransaction: true });

        if (frame.step > 0) {
            const scale =
                /** @type {import("@genome-spy/core/scales/scaleBand.js").CategoricalGapScale} */ (
                    this.#rowScaleResolution.getScale()
                );
            // Invert the pane edges in the full row geometry, including gap fractions.
            const first = invertBandPosition(
                frame.cutRanks,
                -frame.origin,
                frame.step,
                frame.gap
            );
            const last = invertBandPosition(
                frame.cutRanks,
                height - frame.origin,
                frame.step,
                frame.gap
            );
            scale.viewport({
                interval: [first.value, last.value],
                gapRanks: [first.rank, last.rank],
            });
        }
    }

    /**
     * @param {import("./sampleViewTypes.js").SampleLocation[]} sampleLocations
     * @param {number} viewHeight
     * @returns {import("@genome-spy/core/types/rendering.js").RenderingOptions[]}
     */
    #getSampleRenderOptions(sampleLocations, viewHeight) {
        const placementSource = this.locationManager.getPlacementSource();
        const placementTopologyRevision =
            placementSource.getSnapshot().topology.revision;
        if (
            this.#sampleRenderLocationSource === sampleLocations &&
            this.#sampleRenderHeight === viewHeight &&
            this.#sampleRenderTopologyRevision === placementTopologyRevision
        ) {
            return this.#sampleRenderOptions;
        }

        // Keep the arranged occurrences through gaps and collapsed rows.
        // Renderers test visibility from the live placement geometry.
        const pixelToUnit = 1 / viewHeight;
        this.#sampleRenderOptions = sampleLocations.map((sampleLocation) => ({
            sampleFacetRenderingOptions: {
                locSize: sampleLocation.locSize,
                pixelToUnit,
            },
            placement: {
                source: placementSource,
                index: this.locationManager.getPlacementIndex(
                    sampleLocation.key
                ),
                topologyRevision: placementTopologyRevision,
            },
            facetId: [sampleLocation.key],
        }));
        this.#sampleRenderLocationSource = sampleLocations;
        this.#sampleRenderHeight = viewHeight;
        this.#sampleRenderTopologyRevision = placementTopologyRevision;

        return this.#sampleRenderOptions;
    }

    /**
     * @type {import("@genome-spy/core/types/rendering.js").ArrangeMethod}
     */
    #arrangeChild(context, coords, options = {}) {
        const gridChild = this.#gridChild;
        const plotOptions = options;

        const arrangeLocationIndependentDecorations = () => {
            arrangeLocalLegends(
                gridChild.legends,
                gridChild.axes,
                coords,
                context,
                plotOptions,
                (_zindex, _order, render) => render(),
                0
            );

            gridChild.arrangeTitle(context, coords, plotOptions);
        };

        // Background and grid rendering --------

        const backgroundRects =
            gridChild.groupBackground || Object.values(gridChild.axes).length
                ? this.locationManager.getGroupBackgroundRects(this.childCoords)
                : [];

        for (const { coords, clipRect } of backgroundRects) {
            gridChild.groupBackground?.arrange(context, coords, options);

            for (const gridLine of Object.values(gridChild.gridLines)) {
                gridLine.arrange(context, coords, { ...options, clipRect });
            }
        }

        // Sample rendering --------

        // Adjust clipRect if we have a sticky summary
        const clipRect = this.locationManager.clipBySummary(coords);
        const clip = createClipOptions(clipRect, true, true);

        const locations = this.locationManager.getLocations();
        if (!locations) {
            arrangeLocationIndependentDecorations();
            return;
        }

        const sampleOptions = this.#getSampleRenderOptions(
            locations.samples,
            coords.height
        );
        if (!sampleOptions.length) {
            gridChild.view.visit((view) => {
                view.facetCoords.clear();
            });
            gridChild.background?.facetCoords.clear();
            gridChild.backgroundStroke?.facetCoords.clear();
        }
        countPerformance("sampleArrangementRows", sampleOptions.length);

        const passThroughOptions = { ...options };
        delete passThroughOptions.facetId;
        delete passThroughOptions.firstFacet;
        delete passThroughOptions.sampleFacetRenderingOptions;
        delete passThroughOptions.clipRect;
        delete passThroughOptions.clip;
        const hasPassThroughOptions =
            Object.keys(passThroughOptions).length > 0;

        // Rendering contexts can batch the repeated hierarchy by logical mark,
        // as the buffered WebGL renderer already does for draw requests.
        context.beginSampleFacetBatch();
        try {
            // Render the view for each sample, pass location and facet id as options
            for (const [index, opt] of sampleOptions.entries()) {
                opt.firstFacet = index === 0;
                if (hasPassThroughOptions) {
                    Object.assign(opt, passThroughOptions);
                }
                opt.clip = clip;

                gridChild.background?.arrange(context, coords, opt);
                gridChild.view.arrange(context, coords, opt);
                gridChild.backgroundStroke?.arrange(context, coords, opt);
            }
        } finally {
            context.endSampleFacetBatch();
        }

        // Background stroke and axis rendering --------

        for (const { coords } of backgroundRects) {
            gridChild.groupBackgroundStroke?.arrange(context, coords, options);
        }

        for (const [orient, axisView] of Object.entries(gridChild.axes)) {
            if (orient === "left" || orient === "right") {
                continue;
            }

            axisView.arrange(
                context,
                translateAxisCoords(coords, orient, axisView)
            );
        }
        gridChild.sampleChromeLayout.arrangeVerticalAxes(
            context,
            coords,
            locations,
            {
                ...options,
                clip,
            }
        );

        // Summary rendering --------

        const summaryViews = gridChild.summaryViews;
        const summaryOverhang = summaryViews.getOverhang().getHorizontal();

        options = {
            ...options,
            clip: createClipOptions(coords.expand(summaryOverhang), true, true),
        };

        const summaryHeight = this.#summaryHeight;

        for (const [i, summaryLocation] of locations.summaries.entries()) {
            const { locSize } = summaryLocation;
            const offset = Rectangle.fromPresentation((bounds) => {
                const y = locSize.location;
                bounds.y = this.#stickySummaries
                    ? y + clamp(-y, 0, locSize.size - summaryHeight)
                    : y;
            });
            const summaryCoords = coords
                .translateBy(offset)
                .modify({ height: summaryHeight })
                .expand(summaryOverhang);

            summaryViews.arrange(context, summaryCoords, {
                ...options,
                facetId: [i],
                firstFacet: i == 0,
            });
        }

        arrangeLocationIndependentDecorations();

        gridChild.selectionRect?.view.arrange(context, coords, options);
    }

    /**
     * @type {import("@genome-spy/core/types/rendering.js").ArrangeMethod}
     */
    arrange(context, coords, options = {}) {
        if (!this.isConfiguredVisible()) {
            return;
        }
        this.#summaryHeight = this.#gridChild.summaryViews.getSize().height.px;
        super.arrange(context, coords, options);

        if (!this.layoutParent) {
            // Usually padding is applied by GridView, but if this is the root view, we need to apply it here
            coords = coords.shrink(this.getPadding());
        }

        const alignedOverhangs = this.#getAlignedOverhangs();
        coords = coords.shrink(
            alignedOverhangs.sampleOverhang
                .getHorizontal()
                .add(alignedOverhangs.sharedVerticalOverhang)
        );
        // TODO: Should also consider the overhang of the summaries.

        context.pushView(this, coords);

        const cols = mapToPixelCoords(
            [this.#getSidebarWidth(), { grow: 1 }],
            coords.width
            //{ spacing: SPACING }
        );

        /** @param {LocSize} location */
        const toColumnCoords = (location) =>
            coords
                .translate(location.location, 0)
                .modify({ width: location.size });

        this.sidebarCoords = toColumnCoords(cols[0]);
        const samplePaneCoords = toColumnCoords(cols[1]);
        this.childCoords = samplePaneCoords;
        const locations = this.locationManager.getLocations();
        this.childCoords = this.#gridChild.sampleChromeLayout.getPlotCoords(
            samplePaneCoords,
            locations
        );

        this.#rowScaleResolution = this.#sidebarView.getScaleResolution("y");
        this.#syncRowScale();
        this.#sidebarView.arrange(
            context,
            this.sidebarCoords.expand(alignedOverhangs.sidebarVerticalOverhang),
            options
        );

        this.#arrangeChild(context, this.childCoords, options);

        const vScrollbar = this.#gridChild.scrollbars.vertical;
        if (vScrollbar) {
            vScrollbar.arrange(context, coords, options);
        }

        context.popView(this);
    }

    preservePresentation = () => this.locationManager.preserveScrollOffset();

    preparePresentation = () => {
        this.locationManager.getPlacementSource();

        // TODO: Consider letting LocationManager own stable scrollbar rectangles.
        // Might reduce wiring here, but accessors still need per-frame inputs
        // (peek state, scroll offset, sticky summary inset, viewport changes).

        const vScrollbar = this.#gridChild?.scrollbars.vertical;
        if (!vScrollbar || !this.childCoords.isDefined()) {
            return;
        }

        const summaryHeight = this.#stickySummaries ? this.#summaryHeight : 0;
        const { viewportCoords, contentCoords, effectiveScrollOffset } =
            this.locationManager.getScrollbarLayout(
                this.childCoords,
                summaryHeight
            );

        vScrollbar.updateScrollbar(viewportCoords, contentCoords);
        vScrollbar.setViewportOffset(effectiveScrollOffset, {
            notify: false,
            syncSmoother: true,
        });
        this.#scrollbarOpacitySetter(this.locationManager.getPeekState());
    };

    /** @returns {boolean} */
    usesSampleFacetRendering() {
        return true;
    }

    /**
     * @param {number} [mouseY]
     * @param {string} [sampleId]
     *
     * @returns {import("../utils/ui/contextMenu.js").MenuItem}
     */
    makePeekMenuItem(
        mouseY = this.#lastMouseY,
        sampleId = this.#getPeekFocusSampleAt(mouseY)?.id
    ) {
        return {
            ...(!this.locationManager.isCloseup()
                ? {
                      label: "Open closeup",
                      callback: () => this.#openCloseup(mouseY, sampleId),
                      icon: faArrowsAltV,
                  }
                : {
                      label: "Close closeup",
                      callback: () => this.#togglePeek(false),
                      icon: faXmark,
                  }),

            shortcut: "E",
        };
    }

    /**
     * @param {import("@genome-spy/core/utils/interaction.js").default} event
     */
    findSampleForMouseEvent(event) {
        return this.getSampleAt(event.point.y - this.childCoords.presented().y);
    }

    /**
     * @param {number} pos
     */
    #getPeekFocusSampleAt(pos) {
        if (!Number.isFinite(pos) || pos < 0 || pos > this.childCoords.height) {
            return undefined;
        }

        const sampleLocations = this.locationManager.getLocations().samples;
        const match = getClosestSampleLocationAt(pos, sampleLocations);

        return match
            ? this.sampleHierarchy.sampleData.entities[match.key]
            : undefined;
    }

    #openCloseup(
        mouseY = this.#lastMouseY,
        sampleId = this.#getPeekFocusSampleAt(mouseY)?.id
    ) {
        this.#togglePeek(undefined, mouseY, sampleId);
    }

    /**
     * @param {boolean} [open]
     * @param {number} [mouseY]
     * @param {string} [sampleId]
     */
    #togglePeek(open, mouseY, sampleId) {
        this.#wheelChartOwner = {};

        // Peek changes sample height every frame. Let legends redraw live scale
        // ranges, but postpone layout-packing data updates until it settles.
        const releaseLegendLayoutDataUpdates =
            this.#suspendLocalLegendLayoutDataUpdates();

        void Promise.resolve(
            this.locationManager.togglePeek(open, mouseY, sampleId)
        ).finally(releaseLegendLayoutDataUpdates);
    }

    /**
     * @returns {() => void}
     */
    #suspendLocalLegendLayoutDataUpdates() {
        if (!this.#gridChild) {
            return () => undefined;
        }

        const releases = Object.values(this.#gridChild.legends).flatMap(
            (region) =>
                Array.from(region, (legendView) =>
                    legendView.suspendLayoutDataUpdates()
                )
        );

        return () => {
            for (const release of releases) {
                release();
            }
        };
    }

    /**
     * Finds an active interval selection in the layout ancestor chain.
     * @returns {{ selection: import("@genome-spy/core/types/selectionTypes.js").IntervalSelection, view: View, paramName: string, bookmarkable: boolean }}
     */
    #getActiveIntervalSelection() {
        const ancestors = this.#gridChild.view.getLayoutAncestors();

        for (const view of ancestors) {
            for (const [name, param] of view.paramRuntime.paramConfigs) {
                if (!("select" in param)) {
                    continue;
                }

                const select = asSelectionConfig(param.select);
                if (!isIntervalSelectionConfig(select)) {
                    continue;
                }

                if (!select.encodings?.includes("x")) {
                    continue;
                }

                const selection = view.paramRuntime.getValue(name);
                if (selection && isActiveIntervalSelection(selection)) {
                    return {
                        selection,
                        view,
                        paramName: name,
                        bookmarkable: param.persist !== false,
                    };
                }
            }
        }
    }

    /**
     * @param {import("@genome-spy/core/view/view.js").default} view
     * @param {import("@genome-spy/core/utils/interaction.js").default} event
     * @returns {Partial<Record<"x" | "y", number>>}
     */
    #getSelectionPoint(view, event) {
        const normalized = this.childCoords
            .presented()
            .normalizePoint(event.point.x, event.point.y);

        /** @type {Partial<Record<"x" | "y", number>>} */
        const point = {};

        /** @type {import("@genome-spy/core/spec/channel.js").PrimaryPositionalChannel[]} */
        const channels = ["x", "y"];

        for (const channel of channels) {
            const resolution = view.getScaleResolution(
                /** @type {import("@genome-spy/core/spec/channel.js").ChannelWithScale} */ (
                    channel
                )
            );
            const scale = resolution?.getScale();
            if (!scale || !("invert" in scale)) {
                continue;
            }

            const normalizedValue =
                channel === "x" ? normalized.x : normalized.y;
            const value = invertScalePosition(
                scale,
                normalizedValue,
                channel === "x"
                    ? this.childCoords.width
                    : this.childCoords.height
            );
            point[channel] = /** @type {number} */ (value);
        }

        return point;
    }

    /**
     * @param {import("@genome-spy/core/utils/interaction.js").default} event
     */
    #handleContextMenu(event) {
        // TODO: Allow for registering listeners
        const mouseEvent = /** @type {MouseEvent} */ (event.uiEvent);
        const layoutRoot = this.getLayoutAncestors().at(-1);

        const plotCoords = this.childCoords.presented();
        const sample = this.findSampleForMouseEvent(event);
        const view = this.#gridChild.view;

        const resolution = view.getScaleResolution("x");
        const hasPointContext = resolution && "invert" in resolution.getScale();
        const complexX = hasPointContext
            ? resolution.invertToComplex(
                  plotCoords.normalizePoint(event.point.x, event.point.y).x
              )
            : undefined;
        const selectionInfo = this.#getActiveIntervalSelection();
        const selectionPoint = selectionInfo
            ? this.#getSelectionPoint(selectionInfo.view, event)
            : undefined;
        const {
            selectionInterval,
            selectionIntervalComplex,
            selectionIntervalLabel,
        } = resolveIntervalSelection(selectionInfo, selectionPoint);
        /** @type {import("./sampleViewTypes.js").SelectionIntervalSource | undefined} */
        let selectionIntervalSource;
        if (selectionInfo && selectionInfo.bookmarkable) {
            try {
                const selector = getParamSelector(
                    selectionInfo.view,
                    selectionInfo.paramName
                );
                // Validate that selector resolution is unambiguous in this tree.
                resolveParamSelector(this, selector);
                selectionIntervalSource = {
                    type: "selection",
                    selector,
                };
            } catch {
                selectionIntervalSource = undefined;
            }
        }

        const uniqueFieldInfos =
            selectionInterval || hasPointContext
                ? getContextMenuFieldInfos(
                      view,
                      layoutRoot,
                      !!selectionInterval
                  )
                : [];
        const unavailablePointQueryViews =
            !selectionInterval && hasPointContext
                ? getUnavailablePointQueryViews(view, layoutRoot)
                : [];

        /** @type {import("../utils/ui/contextMenu.js").MenuItem[]} */
        const items = [
            this.makePeekMenuItem(event.point.y - plotCoords.y, sample?.id),
        ];
        if (selectionIntervalLabel || hasPointContext) {
            items.push(
                DIVIDER,
                {
                    label: selectionIntervalLabel
                        ? `Interval: ${selectionIntervalLabel}`
                        : formatPointContextLabel(view, resolution, complexX),
                    type: "header",
                },
                DIVIDER
            );
        }

        const selectionExpansionResolution = resolveSelectionExpansionContext(
            this,
            this.context.getCurrentHover()
        );
        /** @type {import("../state/selectionExpansionContext.js").SelectionExpansionContext | undefined} */
        let selectionExpansionContext;
        if (
            selectionExpansionResolution.status === "disabled" &&
            selectionExpansionResolution.reason ===
                MULTIPLE_POINT_SELECTION_PARAMS_REASON
        ) {
            if (!this.#selectionExpansionMultiParamWarningShown) {
                console.warn(
                    "Selection expansion is disabled because multiple multi-point selection parameters are configured in the same UnitView."
                );
                this.#selectionExpansionMultiParamWarningShown = true;
            }
        } else if (selectionExpansionResolution.status === "available") {
            selectionExpansionContext = selectionExpansionResolution.context;
        }

        /** @type {import("./types.js").AttributeIdentifierType} */
        const attributeType = VALUE_AT_LOCUS;

        const attributeMenuBase = {
            sample,
            sampleHierarchy: this.sampleHierarchy,
            attributeInfoSource: this.compositeAttributeInfoSource,
            attributeType,
            sampleView: this,
        };
        let previousContextTitle = "";
        let selectionExpansionItemInserted = false;

        /**
         * @param {UnitView} unitView
         * @returns {string}
         */
        const getUnitViewContextTitle = (unitView) =>
            unitView.getTitleText() ??
            unitView.spec.name ??
            unitView.explicitName ??
            unitView.name ??
            "View";

        for (const [i, fieldInfo] of uniqueFieldInfos.entries()) {
            const contextTitle = getUnitViewContextTitle(fieldInfo.view);
            if (contextTitle != previousContextTitle) {
                if (i > 0) {
                    items.push({ type: "divider" });
                }
                items.push({
                    label: contextTitle,
                    type: "header",
                });
                previousContextTitle = contextTitle;
            }

            if (selectionInterval) {
                items.push({
                    label: fieldInfo.field,
                    submenu: buildIntervalAggregationMenu({
                        fieldInfo,
                        aggregationFieldInfos: uniqueFieldInfos.filter(
                            (candidate) => candidate.view === fieldInfo.view
                        ),
                        selectionIntervalComplex,
                        selectionIntervalSource,
                        ...attributeMenuBase,
                    }),
                });
                continue;
            }

            items.push({
                label: fieldInfo.field,
                submenu: buildPointQueryMenu({
                    fieldInfo,
                    complexX,
                    ...attributeMenuBase,
                }),
            });

            const nextFieldInfo = uniqueFieldInfos[i + 1];
            if (
                selectionExpansionContext &&
                !selectionExpansionItemInserted &&
                fieldInfo.view === selectionExpansionContext.hoveredView &&
                (!nextFieldInfo || nextFieldInfo.view !== fieldInfo.view)
            ) {
                items.push(
                    createSelectionExpansionMenuItem(
                        selectionExpansionContext,
                        (action) =>
                            this.runCohortOperation(() =>
                                this.intentExecutor.dispatch(action)
                            )
                    )
                );
                selectionExpansionItemInserted = true;
            }
        }

        if (selectionExpansionContext && !selectionExpansionItemInserted) {
            if (items.at(-1)?.type !== "divider") {
                items.push(DIVIDER);
            }

            items.push({
                label: getUnitViewContextTitle(
                    selectionExpansionContext.hoveredView
                ),
                type: "header",
            });
            items.push(
                createSelectionExpansionMenuItem(
                    selectionExpansionContext,
                    (action) =>
                        this.runCohortOperation(() =>
                            this.intentExecutor.dispatch(action)
                        )
                )
            );
        }

        for (const unavailableView of unavailablePointQueryViews) {
            if (items.at(-1)?.type !== "divider") {
                items.push(DIVIDER);
            }

            items.push({
                label: getUnitViewContextTitle(unavailableView),
                type: "header",
            });
            items.push({
                label: html`Actions unavailable.<br />
                    Add a unique explicit "name" to this view.`,
            });
        }

        contextMenu({ items }, mouseEvent);
    }

    /**
     * Returns keyboard-zoom anchor for the zoomable sample pane.
     *
     * @param {{x: number, y: number}} point
     * @returns {number | undefined}
     */
    getKeyboardZoomAnchorX(point) {
        if (this.childCoords.presented().containsPoint(point.x, point.y)) {
            return this.childCoords.presented().normalizePoint(point.x, point.y)
                .x;
        }
    }

    /**
     * @returns {import("@genome-spy/core/view/layout/rectangle.js").default}
     */
    #getMainPaneZoomCoords() {
        const pane = this.childCoords.snapshot();
        let minY = pane.y;
        let maxY = pane.y2;

        for (const axisView of Object.values(this.#gridChild.axes)) {
            const axisCoords = axisView.coords;
            if (!axisCoords) {
                continue;
            }

            if (
                axisView.axisProps.orient === "top" ||
                axisView.axisProps.orient === "bottom"
            ) {
                minY = Math.min(minY, axisCoords.y);
                maxY = Math.max(maxY, axisCoords.y2);
            }
        }

        return pane.modify({
            y: minY,
            height: maxY - minY,
        });
    }

    /**
     * @param {import("@genome-spy/core/utils/interaction.js").default} event
     */
    propagateInteraction(event) {
        propagateInteraction(this, event, () => {
            for (const region of Object.values(this.#gridChild.legends)) {
                if (
                    region.isActive() &&
                    region.coords.containsPoint(event.point.x, event.point.y)
                ) {
                    region.propagateInteraction(event);
                    return;
                }
            }

            const mainPaneZoomCoords = this.#getMainPaneZoomCoords();
            const mainVisible = this.#gridChild.view.isConfiguredVisible();
            const inMainPane =
                mainVisible &&
                this.childCoords
                    .presented()
                    .containsPoint(event.point.x, event.point.y);
            const inMainPaneZoomSurface =
                mainVisible &&
                mainPaneZoomCoords.containsPoint(event.point.x, event.point.y);
            const inSidebar = this.sidebarCoords
                .presented()
                .containsPoint(event.point.x, event.point.y);

            if (
                "activeEvent" in event.uiEvent &&
                inMainPaneZoomSurface &&
                this.#gridChild.view.getScaleResolution("x")?.isZoomable()
            ) {
                event.uiEvent.panAvailable = true;
            }

            if (event.type === "wheelclaimprobe") {
                const wheelEvent = event.wheelEvent;
                const resolution = this.#gridChild.view.getScaleResolution("x");
                const supportsZoom =
                    inMainPaneZoomSurface && resolution?.isZoomable();
                const vertical =
                    Math.abs(wheelEvent.deltaY) >= Math.abs(wheelEvent.deltaX);

                if (event.wheelIntent === "scroll" && inMainPane) {
                    // Give a nested Core viewport the first chance to scroll.
                    this.#gridChild.view.propagateInteraction(event);
                    if (event.wheelClaimed) {
                        return;
                    }
                }

                if (
                    event.wheelIntent !== "chart" &&
                    !wheelEvent.ctrlKey &&
                    this.locationManager.isCloseup() &&
                    (inMainPaneZoomSurface || inSidebar) &&
                    (vertical || !supportsZoom)
                ) {
                    const delta = normalizeWheelScrollDelta(
                        wheelEvent,
                        this.childCoords.height
                    );
                    if (delta !== 0 && event.wheelIntent === "default") {
                        // Keep the normal capture/bubble route, without zoom inertia.
                        event.claimWheel(this, { smooth: false });
                    } else if (this.locationManager.canScroll(delta)) {
                        event.claimWheel(this, {
                            scroll: () => this.#scrollSamples(delta),
                        });
                    }
                    return;
                }

                if (event.wheelIntent === "scroll") {
                    return;
                }

                if (inMainPane) {
                    this.#gridChild.view.propagateInteraction(event);
                    if (event.wheelClaimed) {
                        // Pending chart input must not survive a peek transition.
                        event.claimWheel(this.#wheelChartOwner, {
                            smooth: event.wheelSmooth,
                        });
                        return;
                    }
                }

                if (supportsZoom) {
                    event.claimWheel(this.#wheelChartOwner);
                }
                return;
            }

            for (const scrollbar of Object.values(this.#gridChild.scrollbars)) {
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

            if (inMainPane) {
                propagateInteractionSurface(
                    event,
                    () => true,
                    () => this.#gridChild.view.propagateInteraction(event),
                    () =>
                        interactionToZoom(
                            event,
                            mainPaneZoomCoords,
                            (zoomEvent) =>
                                this.#handleZoom(
                                    mainPaneZoomCoords,
                                    this.#gridChild.view,
                                    zoomEvent
                                ),
                            this.context.getCurrentHover(),
                            this.context.animator
                        )
                );
            } else if (inMainPaneZoomSurface) {
                interactionToZoom(
                    event,
                    mainPaneZoomCoords,
                    (zoomEvent) =>
                        this.#handleZoom(
                            mainPaneZoomCoords,
                            this.#gridChild.view,
                            zoomEvent
                        ),
                    this.context.getCurrentHover(),
                    this.context.animator
                );
            }

            if (event.stopped) {
                return;
            }

            propagateInteractionSurface(
                event,
                () => inSidebar,
                () => this.#sidebarView.propagateInteraction(event)
            );
        });
    }

    /**
     *
     * @param {import("@genome-spy/core/view/layout/rectangle.js").default} coords Coordinates
     * @param {View} view
     * @param {import("@genome-spy/core/view/zoom.js").ZoomEvent} zoomEvent
     * @returns {boolean} `true` when the pane supports zooming
     */
    #handleZoom(coords, view, zoomEvent) {
        const resolution = this.#gridChild.view.getScaleResolution("x");
        if (!resolution || !resolution.isZoomable()) {
            return false;
        }

        const p = coords.normalizePoint(zoomEvent.x, zoomEvent.y);
        const tp = coords.normalizePoint(
            zoomEvent.x + zoomEvent.xDelta,
            zoomEvent.y + zoomEvent.yDelta
        );

        const changed = resolution.zoom(
            2 ** zoomEvent.zDelta,
            p.x,
            tp.x - p.x,
            coords.width
        );

        if (changed) {
            this.context.animator.requestRender();
        }

        return true;
    }

    #getSummaryGroups() {
        return getNonemptyGroupPaths(this.sampleHierarchy).map((path, i) => ({
            key: [i],
            members:
                /** @type {import("./state/sampleState.js").SampleGroup} */ (
                    path.at(-1)
                ).samples.map((id) => [id]),
        }));
    }

    #getSummaryMembership() {
        return (this.#summaryMembership ??= this.paramRuntime.signal(
            "sample group membership",
            this.#getSummaryGroups()
        ));
    }

    async #createSummaryViews() {
        /** @type {View[]} */
        const summaryViews = [];

        for (const view of this.#gridChild.view.getDescendants()) {
            const spec = view.spec;
            if (!isAggregateSamplesSpec(spec)) {
                continue;
            }
            for (const aggSpec of spec.aggregateSamples) {
                aggSpec.transform = [
                    { type: "mergeFacets" },
                    ...(aggSpec.transform ?? []),
                ];

                aggSpec.encoding = {
                    ...(aggSpec.encoding ?? {}),
                    sample: null,
                };

                const summaryView = /** @type { UnitView | LayerView } */ (
                    await this.context.createOrImportView(
                        aggSpec,
                        this.#gridChild.summaryViews,
                        view,
                        "summaryView",
                        undefined,
                        {
                            axisLabelClipPolicy: { y: "anchor" },
                            inheritEncoding: true,
                            facetMerge: {
                                groupby: view.getFacetFields(),
                                membership: () => this.#getSummaryMembership(),
                            },
                        }
                    )
                );

                /**
                 * @param {View} [whoIsAsking]
                 */
                summaryView.getFacetFields = (whoIsAsking) => undefined;

                summaryViews.push(summaryView);
            }
        }

        this.#gridChild.summaryViews.setChildren(summaryViews);
    }

    /**
     * @param {string} channel
     * @param {import("@genome-spy/core/spec/view.js").ResolutionTarget} resolutionType
     * @returns {import("@genome-spy/core/spec/view.js").ResolutionBehavior}
     */
    getDefaultResolution(channel, resolutionType) {
        if (resolutionType == "axis") {
            return "independent";
        }

        switch (channel) {
            case "x":
                return "shared";
            default:
                return "independent";
        }
    }

    /**
     * SampleView draws axes and view backgrounds through its internal grid child
     * so that they align with repeated samples and the sidebar.
     *
     * @returns {import("@genome-spy/core/view/view.js").ParentGridChromePolicy}
     */
    getParentGridChromePolicy() {
        return {
            axes: false,
            background: false,
        };
    }

    /**
     * @param {import("@reduxjs/toolkit").PayloadAction<import("./state/payloadTypes.js").PayloadWithAttribute>} action
     */
    dispatchAttributeAction(action) {
        if (this.disposed) throw new Error("SampleView has been disposed.");
        this.runCohortOperation(() => this.intentExecutor.dispatch(action));
    }

    /**
     * @override
     */
    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        super.dispose();
    }
}

/**
 * Extends GridChild with group background and stroke
 */
class SampleGridChild extends GridChild {
    /**
     * @param {View} view
     * @param {SampleView} layoutParent
     * @param {number} serial
     * @param {ConcatView} summaryViews
     * @param {import("@genome-spy/core/spec/view.js").ViewBackground} [viewBackgroundSpec]
     */
    constructor(view, layoutParent, serial, summaryViews, viewBackgroundSpec) {
        super(view, layoutParent, serial);

        /** @type {UnitView} */
        this.groupBackground = undefined;
        /** @type {UnitView} */
        this.groupBackgroundStroke = undefined;

        /** @type {SampleChromeLayout} */
        this.sampleChromeLayout = new SampleChromeLayout({
            sampleYAxis: layoutParent.spec.sampleYAxis,
            getActiveAxisCandidate: (orient) =>
                this.getActiveAxisCandidate(orient),
            getPeekState: () => layoutParent.locationManager.getPeekState(),
            getOverviewSampleHeight: () =>
                layoutParent.locationManager.getOverviewSampleHeight(),
        });

        const backgroundSpec = createBackground(viewBackgroundSpec);
        if (backgroundSpec) {
            this.groupBackground = new UnitView(
                backgroundSpec,
                layoutParent.context,
                layoutParent,
                view,
                "sample-group-background-" + serial,
                { chrome: true }
            );
        }

        const backgroundStrokeSpec = createBackgroundStroke(viewBackgroundSpec);
        if (backgroundStrokeSpec) {
            this.groupBackgroundStroke = new UnitView(
                backgroundStrokeSpec,
                layoutParent.context,
                layoutParent,
                view,
                "sample-group-background-stroke-" + serial,
                { chrome: true }
            );
        }

        this.summaryViews = summaryViews;
    }

    /**
     * SampleView repeats one child view for many sample rows. Its vertical axes
     * are selected by visibility-aware candidate arbitration instead of the
     * single-axis-per-orient map used by ordinary GridView rendering.
     *
     * @returns {boolean}
     */
    allowDuplicateAxes() {
        return true;
    }

    /**
     * SampleView owns the left side with its sidebar, so child legends cannot
     * use the outside-left legend region. Inside-left corner regions are still
     * valid because they are placed over the plot area.
     */
    async syncGuideViews() {
        const summaryLegendOwners = getLegendResolutionOwners(
            this.summaryViews
        );
        const summaryLegendOwnerSet = new Set(summaryLegendOwners);

        await super.syncGuideViews({
            legendOwners: [
                ...getLegendResolutionOwners(this.view),
                ...summaryLegendOwners,
            ],
            legendFilter: (legend, owner) =>
                !summaryLegendOwnerSet.has(owner) || !isInsideLegend(legend),
        });

        if (this.legends.left) {
            throw new Error(
                "SampleView child legends do not support left orientation because the sidebar owns the left side."
            );
        }
    }

    /**
     * SampleView scrolls repeated rows vertically outside the regular GridView
     * viewport mechanism. Its y-axis labels should be culled by their anchor
     * point against the SampleView clip, while other axes keep the default
     * GridView behavior.
     *
     * @param {import("@genome-spy/core/spec/channel.js").PrimaryPositionalChannel} channel
     * @param {View} view
     * @returns {import("@genome-spy/core/view/axisView.js").AxisLabelClipPolicy}
     */
    getAxisLabelClipPolicy(channel, view) {
        return channel === "y"
            ? "anchor"
            : super.getAxisLabelClipPolicy(channel, view);
    }

    /**
     * SampleView owns repeated y-axis lanes so that they can be placed between
     * the sidebar and repeated plot. The wrapped GridChild still owns x-axis
     * overhang and any non-axis overhang from the child view.
     *
     * @returns {Padding}
     */
    getOverhangWithoutYAxes() {
        const axisOverhang = (
            /** @type {import("@genome-spy/core/spec/axis.js").AxisOrient} */ orient
        ) => getExternalAxisOverhang(this.axes[orient]);

        const verticalAxisOverhang = new Padding(
            0,
            axisOverhang("right"),
            0,
            axisOverhang("left")
        );

        return this.getOverhang().subtract(verticalAxisOverhang);
    }

    *getChildren() {
        if (this.groupBackground) {
            yield this.groupBackground;
        }
        if (this.groupBackgroundStroke) {
            yield this.groupBackgroundStroke;
        }
        yield this.summaryViews;

        yield* super.getChildren();
    }
}

/**
 * @param {string[]} a
 * @param {string[]} b
 */
function arraysEqual(a, b) {
    return a.length == b.length && a.every((value, i) => value == b[i]);
}

/**
 * Creates a lazy object for expressions such as
 * `visibleSampleMetadata["Clinical/patientId"]` and
 * `visibleSampleMetadata.Clinical.patientId`.
 *
 * @param {import("./state/sampleState.js").SampleHierarchy} sampleHierarchy
 * @param {string[]} visibleSamples
 * @param {string} [prefix]
 * @param {Map<string, any>} [cache]
 * @returns {Record<string, any>}
 */
function createVisibleSampleMetadataProxy(
    sampleHierarchy,
    visibleSamples,
    prefix = "",
    cache = new Map()
) {
    const attributes = sampleHierarchy.sampleMetadata.attributeNames;
    const entities = sampleHierarchy.sampleMetadata.entities;

    const hasAttributePrefix = (/** @type {string} */ path) =>
        attributes.some((attribute) => attribute.startsWith(path + "/"));

    const collectValues = (/** @type {string} */ attribute) => {
        if (cache.has(attribute)) {
            return cache.get(attribute);
        }

        const values = [];
        for (const sampleId of visibleSamples) {
            const value = entities[sampleId]?.[attribute];
            if (value !== undefined && value !== null && value !== "") {
                values.push(value);
            }
        }

        cache.set(attribute, values);
        return values;
    };

    return new Proxy(
        {},
        {
            get(_target, prop) {
                if (typeof prop !== "string") {
                    return undefined;
                }

                const path = prefix ? prefix + "/" + prop : prop;
                if (attributes.includes(path)) {
                    return collectValues(path);
                } else if (hasAttributePrefix(path)) {
                    return createVisibleSampleMetadataProxy(
                        sampleHierarchy,
                        visibleSamples,
                        path,
                        cache
                    );
                } else {
                    return EMPTY_VISIBLE_SAMPLE_METADATA_VALUES;
                }
            },
        }
    );
}

const EMPTY_VISIBLE_SAMPLE_METADATA_VALUES = new Proxy([], {
    get(target, prop, receiver) {
        if (prop in target || typeof prop !== "string") {
            return Reflect.get(target, prop, receiver);
        }

        return EMPTY_VISIBLE_SAMPLE_METADATA_VALUES;
    },
});
