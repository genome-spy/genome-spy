import LayoutMotion from "./view/layout/layoutMotion.js";
import { withPresentation } from "./view/layout/rectangle.js";
import { iterateViewDataDependencies } from "./data/dataReadiness.js";
import { initializeColumnarViewData } from "./data/columnarViewBinding.js";
import DataSource from "./data/sources/dataSource.js";
import {
    createContainerUi,
    createMessageBox,
} from "./genomeSpy/containerUi.js";
import { createDefaultThemeStyle } from "./genomeSpy/defaultThemeStyle.js";
import LoadingIndicatorManager from "./genomeSpy/loadingIndicatorManager.js";
import LoadingStatusRegistry from "./genomeSpy/loadingStatusRegistry.js";
import { createViewHighlighter } from "./genomeSpy/viewHighlight.js";
import KeyboardListenerManager from "./genomeSpy/keyboardListenerManager.js";
import EventListenerRegistry from "./genomeSpy/eventListenerRegistry.js";
import InputBindingManager from "./genomeSpy/inputBindingManager.js";
import { createScrollbarOscillationGuard } from "./genomeSpy/scrollbarOscillationGuard.js";

import { calculateCanvasSize } from "./view/viewUtils.js";
import { refreshVisibility } from "./genomeSpy/viewDataInit.js";
import UnitView from "./view/unitView.js";

import Animator from "./utils/animator.js";
import DataFlow from "./data/dataFlow.js";
import GenomeStore from "./genome/genomeStore.js";
import refseqGeneTooltipHandler from "./tooltip/refseqGeneTooltipHandler.js";
import dataTooltipHandler from "./tooltip/dataTooltipHandler.js";
import {
    getTopLevelSpecView,
    VIEW_ROOT_NAME,
    ViewFactory,
} from "./view/viewFactory.js";
import InteractionController from "./genomeSpy/interactionController.js";
import { createRenderingBackend } from "./rendering/renderingBackend.js";
import { renderingModules } from "./rendering/renderingModuleRegistry.js";
import {
    exportRasterUsingBackend,
    rasterizeSvgRunsUsingBackend,
} from "./rendering/rasterization.js";
import { createViewContext } from "./genomeSpy/viewContextFactory.js";
import { prepareViewHierarchy } from "./genomeSpy/headlessBootstrap.js";
import {
    resolveVisibilityOverrides,
    validateSelectorConstraints,
} from "./view/viewSelectors.js";
import { resolveEmbedParam } from "./paramRuntime/embedParamApi.js";
import { initializeViewGuides } from "./view/gridView/guideViewSync.js";
import { resolveRootGenomeConfig } from "./genome/rootGenomeConfig.js";
import {
    awaitSubtreeLazyReady,
    isEffectivelyVisible,
} from "./view/dataReadiness.js";
import { INTERNAL_DEFAULT_CONFIG } from "./config/defaultConfig.js";
import { mergeConfigScopes } from "./config/mergeConfig.js";
import { resolveBaseConfig } from "./config/resolveConfig.js";
import { DEFAULT_THEME_NAME, resolveThemeSelection } from "./config/themes.js";
import { warnOnce } from "./utils/warning.js";
import { formatErrorMessage, logError } from "./utils/errorPresentation.js";
import {
    createCanvasBackgroundReader,
    getExportBackground,
} from "./genomeSpy/canvasBackground.js";

/**
 * Events that are broadcasted to all views.
 * @typedef {"dataFlowBuilt" | "layout" | "layoutComputed" | "subtreeDataReady"} BroadcastEventType
 */

export default class GenomeSpy {
    /** @type {() => string | undefined} */
    #getCanvasBackground = () => undefined;

    /** @type {(() => void)[]} */
    #destructionCallbacks = [];
    /** @type {import("./rendering/renderingBackend.js").RenderingCoordinator} */
    #renderCoordinator;

    /** @type {import("./rendering/canvasLayout.js").SettledCanvasLayout | undefined} */
    #settledLayout;

    /** @type {import("./genomeSpy/interactionController.js").ResolveCellIndex | undefined} */
    #resolveCellIndex;

    /** @type {LoadingIndicatorManager} */
    #loadingIndicatorManager;
    /** @type {LoadingStatusRegistry} */
    #loadingStatusRegistry;
    /** @type {InputBindingManager} */
    #inputBindingManager;
    /** @type {InteractionController} */
    #interactionController;
    /** @type {import("./rendering/renderingBackend.js").RenderingBackend | undefined} */
    #renderingBackend;

    /** @type {View | undefined} */
    #disposedViewRoot;

    #backendDisposed = false;

    #destroyed = false;
    #launchPending = false;

    /** @type {number | undefined} */
    #renderedPublicationRevision;

    #layoutReflowRequested = false;

    /** @type {LayoutMotion} */
    #layoutMotion;

    /** @type {unknown} */
    #launchRuntimeError;
    /** @type {Set<unknown>} */
    #reportedErrors = new Set();

    #keyboardListenerManager = new KeyboardListenerManager();
    /** @type {EventListenerRegistry<object>} */
    #eventListeners = new EventListenerRegistry();
    /** @type {EventListenerRegistry<import("./view/view.js").BroadcastMessage>} */
    #extraBroadcastListeners = new EventListenerRegistry();

    /**
     * @typedef {import("./view/view.js").default} View
     * @typedef {import("./spec/view.js").ViewSpec} ViewSpec
     * @typedef {import("./spec/root.js").RootSpec} RootSpec
     * @typedef {import("./spec/root.js").RootConfig} RootConfig
     */

    /**
     *
     * @param {HTMLElement} container
     * @param {RootSpec} spec
     * @param {import("./types/embedApi.js").EmbedOptions} [options]
     */
    constructor(container, spec, options = {}) {
        if (
            options.wheelBehavior !== undefined &&
            options.wheelBehavior !== "default" &&
            options.wheelBehavior !== "cooperative"
        ) {
            throw new Error("Invalid wheelBehavior: " + options.wheelBehavior);
        }

        this.container = container;
        this.options = options;

        options.inputBindingContainer ??= "default";

        /** Root level configuration object */
        this.spec = spec;

        this.viewFactory = new ViewFactory();

        /** @type {(function(string):object[])[]} */
        this.namedDataProviders = [];

        this.animator = new Animator(
            (timestamp) => this.renderAll(timestamp),
            (error) => this.#reportRuntimeError(error)
        );

        this.#layoutMotion = new LayoutMotion(this.animator);

        /** @type {GenomeStore} */
        this.genomeStore = undefined;

        /**
         * View visibility is checked using a predicate that can be overridden
         * for more dynamic visibility management.
         *
         * @type {(view: View) => boolean}
         */
        this.viewVisibilityPredicate = (view) => view.isVisibleInSpec();

        /** @type {Record<string, import("./tooltip/tooltipHandler.js").TooltipHandler>}> */
        this.tooltipHandlers = {
            default: dataTooltipHandler,
            refseqgene: refseqGeneTooltipHandler,
            ...(options.tooltipHandlers ?? {}),
        };

        /** @type {View} */
        this.viewRoot = undefined;

        this.#inputBindingManager = new InputBindingManager(container, options);

        this.dpr = window.devicePixelRatio;
    }

    get #canvasWrapper() {
        return /** @type {HTMLElement} */ (
            this.container.querySelector(".canvas-wrapper")
        );
    }

    get #surface() {
        return this.#renderingBackend.surface;
    }

    #initializeParameterBindings() {
        this.#inputBindingManager.initialize(this.viewRoot);
    }

    /**
     *
     * @param {(name: string) => any[]} provider
     * @deprecated Declare datasets in the specification and update them through
     * EmbedResult.datasets or their owning view handles.
     */
    registerNamedDataProvider(provider) {
        warnOnce(
            "The `namedDataProvider` embed option is deprecated. Declare named datasets explicitly and update them through `api.datasets` or the owning `ViewHandle.datasets`."
        );
        this.namedDataProviders.unshift(provider);
    }

    /**
     * @param {string} name
     */
    getNamedDataFromProvider(name) {
        for (const provider of this.namedDataProviders) {
            const data = provider(name);
            if (data) {
                return data;
            }
        }
    }

    /**
     *
     * @param {string} name
     * @param {any[]} data
     * @deprecated Use EmbedResult.datasets for top-level declarations or
     * ViewHandle.datasets for nested declarations.
     */
    updateNamedData(name, data) {
        warnOnce(
            "`updateNamedData()` is deprecated. Update an explicitly declared dataset through `api.datasets` or its owning `ViewHandle.datasets`."
        );

        // TODO: Remove this global name lookup with the deprecated provider
        // chain after consumers migrate to owner-scoped updates. This will
        // eliminate global ambiguity and leave binding identity as the only
        // named-data update and sharing contract.
        const namedSource =
            this.viewRoot.context.dataFlow.findNamedDataSource(name);
        if (!namedSource) {
            throw new Error("No such named data source: " + name);
        }

        namedSource.dataSource.updateDynamicData(data);

        this.animator.requestRender();
    }

    /**
     * Returns a handle for a named parameter.
     *
     * @param {string} name
     */
    getParam(name) {
        return resolveEmbedParam(this.viewRoot, name);
    }

    /**
     * @param {string} type
     * @param {(event: object) => void} listener
     */
    addEventListener(type, listener) {
        this.#eventListeners.add(type, listener);
    }

    /**
     * @param {string} type
     * @param {(event: object) => void} listener
     */
    removeEventListener(type, listener) {
        this.#eventListeners.remove(type, listener);
    }

    /**
     * Broadcast a message to all views
     
     * @param {BroadcastEventType} type
     * @param {any} [payload]
     */
    broadcast(type, payload) {
        const message = { type, payload };
        this.viewRoot.visit((view) => view.handleBroadcast(message));
        this.#extraBroadcastListeners.emit(type, message);
    }

    // Installed once the view's DPR parameter and render coordinator exist.
    #onCanvasResize = () => {};

    #setupDpr() {
        this.dpr = this.#surface.getDevicePixelRatio();

        const dprSetter = this.viewRoot.paramRuntime.allocateSetter(
            "devicePixelRatio",
            this.dpr
        );

        const resizeLayout = () => {
            this.#surface.invalidateSize();
            this.dpr = this.#surface.getDevicePixelRatio();
            dprSetter(this.dpr);
            this.computeLayout();
        };

        const resizeCallback = () => {
            try {
                resizeLayout();
                // Render immediately, without RAF
                this.renderAll();
            } catch (error) {
                this.#reportRuntimeError(error);
            }
        };

        this.#onCanvasResize = resizeCallback;

        const resizeObserver = new ResizeObserver(() => {
            if (!this.viewRoot.getSize().isGrowing()) {
                return;
            }

            if (this.viewRoot.hasAspectRatioPlots()) {
                // A width change can resize the observed container vertically.
                // Apply the layout before the next frame, outside observer delivery.
                this.animator.requestTransition(resizeLayout);
            } else {
                resizeCallback();
            }
        });
        resizeObserver.observe(this.container);
        this.#destructionCallbacks.push(() => resizeObserver.disconnect());

        /** @type {() => void} */
        let remove = null;

        const updatePixelRatio = () => {
            if (remove != null) {
                remove();
                resizeCallback();
            }
            const media = matchMedia(
                `(resolution: ${window.devicePixelRatio}dppx)`
            );
            media.addEventListener("change", updatePixelRatio);
            remove = () => {
                media.removeEventListener("change", updatePixelRatio);
            };
        };
        updatePixelRatio();
        this.#destructionCallbacks.push(() => remove());
    }

    async #prepareContainer() {
        const { canvasWrapper, loadingIndicatorsElement, tooltip } =
            createContainerUi(this.container);
        /** @type {ReturnType<typeof createScrollbarOscillationGuard> | undefined} */
        let scrollbarGuard;
        this.#destructionCallbacks.push(() => scrollbarGuard?.finalize());

        const renderingBackend = await createRenderingBackend({
            renderer: this.options.renderer ?? "auto",
            container: canvasWrapper,
            sizeSource: () => {
                const root = this.viewRoot;
                const size = root
                    ? calculateCanvasSize(root)
                    : { width: undefined, height: undefined };
                const coords = root?.layoutCoords;
                if (
                    coords &&
                    size.width === undefined &&
                    Number.isFinite(size.height) &&
                    root.hasAspectRatioPlots()
                ) {
                    scrollbarGuard ??=
                        createScrollbarOscillationGuard(canvasWrapper);
                    scrollbarGuard.update(coords.width, size.height);
                } else if (scrollbarGuard) {
                    scrollbarGuard.finalize();
                    scrollbarGuard = undefined;
                }
                return size;
            },
            powerPreference: this.options.powerPreference ?? "default",
            // Buffered drawing and picking commands capture DPR during layout.
            // A backing-store resize must rebuild them before repainting.
            onCanvasResize: () => this.#onCanvasResize(),
            onRenderInvalidated: () => this.animator.requestRender(),
            onError: (error) => this.#reportRuntimeError(error),
            ...(this.options.fontCatalog === undefined
                ? {}
                : { fontCatalog: this.options.fontCatalog }),
        });

        if (this.#destroyed) {
            renderingBackend.surface.finalize();
            throw new Error("GenomeSpy was destroyed during launch.");
        }
        this.#renderingBackend = renderingBackend;

        canvasWrapper.appendChild(loadingIndicatorsElement);

        this.tooltip = tooltip;
        this.#loadingStatusRegistry = new LoadingStatusRegistry();
        this.#loadingIndicatorManager = new LoadingIndicatorManager(
            loadingIndicatorsElement,
            this.#loadingStatusRegistry,
            () => this.viewRoot
        );
    }

    /**
     * Unregisters all listeners, removes all created dom elements, removes all css classes from the container
     */
    destroy() {
        // TODO: There's a memory leak somewhere

        if (this.#destroyed) {
            return;
        }
        this.#destroyed = true;
        this.#interactionController?.invalidatePendingPicks();
        this.animator.finalize();

        const canvasWrapper = this.#canvasWrapper;

        this.container.classList.remove("genome-spy");
        canvasWrapper?.classList.remove("loading");

        this.#keyboardListenerManager.removeAll();

        this.#destructionCallbacks.forEach((callback) => callback());

        this.#loadingStatusRegistry?.clear();

        this.#disposeInitializedResources();

        this.#inputBindingManager.remove();

        this.#loadingIndicatorManager?.destroy();

        while (this.container.firstChild) {
            this.container.firstChild.remove();
        }
    }

    #disposeInitializedResources() {
        this.#resolveCellIndex = undefined;
        this.#settledLayout = undefined;
        if (this.viewRoot && this.#disposedViewRoot !== this.viewRoot) {
            this.viewRoot.disposeSubtree();
            this.#disposedViewRoot = this.viewRoot;
        }
        if (this.#renderingBackend && !this.#backendDisposed) {
            this.#renderingBackend.surface.finalize();
            this.#backendDisposed = true;
        }
    }

    async #prepareViewsAndData() {
        await this.#initializeGenomeStore();
        const context = this.#createViewContext();
        await this.#initializeViewHierarchy(context);
        await initializeColumnarViewData(this.viewRoot, (flow) =>
            this.broadcast("dataFlowBuilt", flow)
        );
        this.#finalizeViewInitialization(context);
    }

    async #initializeGenomeStore() {
        this.genomeStore = new GenomeStore(this.spec.baseUrl);

        const { genomesByName, defaultAssembly, deprecationWarning } =
            resolveRootGenomeConfig(this.spec);
        this.genomeStore.configureGenomes(genomesByName, defaultAssembly);

        if (deprecationWarning) {
            console.warn(deprecationWarning);
        }
    }

    #createViewContext() {
        const dataFlow = new DataFlow();
        dataFlow.loadingStatusRegistry = this.#loadingStatusRegistry;
        const baseConfig = resolveBaseConfig({
            defaultConfig: INTERNAL_DEFAULT_CONFIG,
            builtInTheme: resolveThemeSelection(DEFAULT_THEME_NAME),
            theme: mergeConfigScopes([
                this.options.theme,
                resolveThemeSelection(this.spec.theme),
            ]),
        });

        return createViewContext({
            dataFlow,
            layoutMotion:
                this.options.layoutTransitions === false
                    ? undefined
                    : this.#layoutMotion,
            getMarkRenderingDebugState:
                this.#renderingBackend.getMarkRenderingDebugState,
            animator: this.animator,
            genomeStore: this.genomeStore,
            textMetrics: this.#renderingBackend.textMetrics,
            reportError: this.#reportRuntimeError.bind(this),
            waitForDataProcessingPaint: (signal) =>
                this.#loadingIndicatorManager.waitForProcessingPaint(signal),
            getSpecOrigin: this.options.getSpecOrigin,
            updateTooltip: this.updateTooltip.bind(this),
            getNamedDataFromProvider: this.getNamedDataFromProvider.bind(this),
            getCurrentHover: () =>
                this.#interactionController.getCurrentHover(),
            suspendHoverTracking: () =>
                this.#interactionController?.suspendHoverTracking(),
            resumeHoverTracking: (event) =>
                this.#interactionController?.resumeHoverTracking(event),
            addKeyboardListener: (type, listener) =>
                this.#keyboardListenerManager.add(type, (event) => {
                    if (this.#shouldDispatchKeyboardEvent(type, event)) {
                        listener(event);
                    }
                }),
            addBroadcastListener: (type, listener) =>
                this.#extraBroadcastListeners.add(type, listener),
            removeBroadcastListener: (type, listener) =>
                this.#extraBroadcastListeners.remove(type, listener),
            renderImmediately: this.renderAll.bind(this),
            invalidatePresentation: () => {
                this.#renderCoordinator?.invalidatePicking?.();
                this.#interactionController?.invalidatePendingPicks();
            },
            isViewConfiguredVisible: this.viewVisibilityPredicate,
            isViewSpec: (spec) => this.viewFactory.isViewSpec(spec),
            getBaseConfig: () => baseConfig,
            createOrImportViewWithContext: (
                ctx,
                spec,
                layoutParent,
                dataParent,
                defaultName,
                validator,
                options
            ) =>
                this.viewFactory.createOrImportView(
                    spec,
                    ctx,
                    layoutParent,
                    dataParent,
                    defaultName,
                    validator,
                    options
                ),
            highlightView: createViewHighlighter(this.container),
        });
    }

    /**
     * Scopes keydown events to the active embed (focused container or hovered container).
     * Keyup is always dispatched so key-state machines can reliably release keys.
     *
     * @param {"keydown" | "keyup"} type
     * @param {KeyboardEvent} event
     */
    #shouldDispatchKeyboardEvent(type, event) {
        if (type === "keyup") {
            return true;
        }

        const activeElement = document.activeElement;
        if (activeElement && activeElement !== document.body) {
            return this.container.contains(activeElement);
        } else {
            return this.container.matches(":hover");
        }
    }

    /** @internal Applies saved choices to the constructed startup hierarchy. */
    initializeViewVisibility() {
        if (!this.options.initialVisibilityOverrides?.length) return;
        for (const [view, visible] of resolveVisibilityOverrides(
            this.viewRoot,
            this.options.initialVisibilityOverrides
        )) {
            view.visibilityOverride = visible;
        }
    }

    /**
     * @param {import("./types/viewContext.js").default} context
     */
    async #initializeViewHierarchy(context) {
        /** @type {ViewSpec & RootConfig} */
        const rootSpec = this.spec;

        // Create the view hierarchy.
        // This also resolves scales and axes.
        this.viewRoot = await context.createOrImportView(
            rootSpec,
            null,
            null,
            VIEW_ROOT_NAME
        );

        this.initializeViewVisibility();

        // Reminder: assemblies must be ensured after view creation (imports and
        // inheritance resolved), but before any code path that may touch scales
        // (e.g. step-based sizes, dynamic opacity, encoder initialization).
        await initializeViewGuides(this.viewRoot);

        this.#initializeParameterBindings();

        prepareViewHierarchy(this.viewRoot);
        createDefaultThemeStyle(
            this.container,
            getTopLevelSpecView(this.viewRoot)
        );
        this.#getCanvasBackground = createCanvasBackgroundReader(
            this.spec,
            getTopLevelSpecView(this.viewRoot)
        );
        this.#logSelectorConstraintWarnings();

        // We should now have a complete view hierarchy. Let's update the canvas size
        // and ensure that the loading message is visible.
        this.#surface.invalidateSize();
        this.#renderCoordinator =
            this.#renderingBackend.createRenderCoordinator({
                viewRoot: this.viewRoot,
                getBackground: this.#getCanvasBackground,
                broadcast: this.broadcast.bind(this),
                onLayoutComputed: (pass) => {
                    this.#settledLayout = pass;
                    if (this.#layoutMotion.active)
                        this.#interactionController?.clearPicking();
                    this.#resolveCellIndex =
                        this.#renderingBackend.createCellIndexResolver?.(
                            pass.layoutResult
                        );
                    this.#loadingIndicatorManager.updateLayout();
                },
            });

        // Allow early layout requests from view subscriptions created during initialization.
        // Layout will be recomputed anyway once launch completes.
        context.requestLayoutReflow = this.requestLayoutReflow.bind(this);

        this.#setupDpr();
    }

    #logSelectorConstraintWarnings() {
        const issues = validateSelectorConstraints(this.viewRoot);
        if (!issues.length) {
            return;
        }

        for (const issue of issues) {
            console.warn("Selector constraints warning:", issue.message);
        }
    }

    /**
     * @param {import("./types/viewContext.js").default} context
     */
    #finalizeViewInitialization(context) {
        // Allow layout computation (in case a custom context overrode the early assignment).
        context.requestLayoutReflow = this.requestLayoutReflow.bind(this);

        this.#surface.invalidateSize();

        this.#interactionController = new InteractionController({
            wheelBehavior: this.options.wheelBehavior,
            viewRoot: this.viewRoot,
            canvas: this.#surface.canvas,
            tooltip: this.tooltip,
            animator: this.animator,
            emitEvent: this.#eventListeners.emit.bind(this.#eventListeners),
            tooltipHandlers: this.tooltipHandlers,
            renderPickingFramebuffer: this.#renderingBackend.readPickingId
                ? this.renderPickingFramebuffer.bind(this)
                : undefined,
            readPickingId: this.#renderingBackend.readPickingId,
            resolveCellIndex: (...args) => this.#resolveCellIndex?.(...args),
            reportError: this.#reportRuntimeError.bind(this),
            canPick: () =>
                !this.#layoutMotion.active &&
                Boolean(this.viewRoot?.hasRendered()) &&
                this.#renderedPublicationRevision ===
                    this.viewRoot.context.columnarBinding?.publicationRevision,
        });
    }

    /**
     * TODO: Come up with a sensible name. And maybe this should be called at the end of the constructor.
     * @returns {Promise<boolean>} true if the launch was successful
     */
    async launch() {
        this.#launchPending = true;
        this.#launchRuntimeError = undefined;
        try {
            await this.#prepareContainer();
            this.#throwIfLaunchFailed();

            await this.#prepareViewsAndData();
            this.#throwIfLaunchFailed();

            this.#destructionCallbacks.push(
                this.#interactionController.registerInteractionEvents()
            );

            this.computeLayout();
            this.animator.requestRender();

            return true;
        } catch (reason) {
            this.#reportError(this.#launchRuntimeError ?? reason);

            return false;
        } finally {
            this.#launchPending = false;
            this.#canvasWrapper?.classList.remove("loading");
            if (this.#destroyed) {
                this.#disposeInitializedResources();
            }
        }
    }

    /** @param {unknown} error */
    #reportRuntimeError(error) {
        if (this.#destroyed) {
            return;
        }
        if (this.#launchPending && !this.#launchRuntimeError) {
            this.#launchRuntimeError = error;
        }
        this.#reportError(error);
    }

    #throwIfLaunchFailed() {
        if (this.#destroyed) {
            throw new Error("GenomeSpy was destroyed during launch.");
        }
        if (this.#launchRuntimeError) {
            throw this.#launchRuntimeError;
        }
    }

    /** @param {unknown} reason */
    #reportError(reason) {
        if (this.#destroyed || this.#reportedErrors.has(reason)) {
            return;
        }
        this.#reportedErrors.add(reason);
        const message = formatErrorMessage(reason);
        logError(reason);
        let handled;
        try {
            handled = this.options.onError?.(reason, this.container);
        } catch (reportingError) {
            console.error(reportingError);
        }
        if (!handled) {
            createMessageBox(this.container, message);
        }
    }

    async initializeVisibleViewData() {
        if (!this.viewRoot) {
            return;
        }

        await refreshVisibility(this.viewRoot);
        if (this.viewRoot?.context.requestVisibilityRefresh)
            this.computeLayout();
    }

    /**
     * Waits until lazy sources under the root view have loaded data for the
     * current visible positional domain.
     *
     * @param {AbortSignal} [signal]
     */
    async awaitVisibleLazyData(signal) {
        if (!this.viewRoot) {
            return;
        }

        await awaitSubtreeLazyReady(
            this.viewRoot.context,
            this.viewRoot,
            undefined,
            signal,
            (view) =>
                isEffectivelyVisible(view) && hasRemoteLazyDataSource(view)
        );
    }

    /**
     * This method should be called in a mouseMove handler. If not called, the
     * tooltip will be hidden.
     *
     * @param {T} datum
     * @param {function(T):Promise<string | HTMLElement | import("lit").TemplateResult>} [converter]
     * @template T
     */
    updateTooltip(datum, converter) {
        this.#interactionController.updateTooltip(datum, converter);
    }

    /**
     * Subscribes to native canvas input before Core routes the event.
     *
     * @param {string} type
     * @param {(event: import("./types/interactionApi.d.ts").NativeInteractionEvent) => void} listener
     * @returns {() => void}
     */
    subscribeNativeEvent(type, listener) {
        return this.#interactionController.subscribeNativeEvent(type, listener);
    }

    /**
     * @param {import("./view/view.js").default} view
     * @param {string} type
     * @param {(event: import("./types/interactionApi.d.ts").MarkInteractionEvent) => void | Promise<void>} listener
     * @returns {() => void}
     */
    subscribeMarkEvent(view, type, listener) {
        return this.#interactionController.subscribeMarkEvent(
            view,
            type,
            listener
        );
    }

    /**
     * @param {import("./view/view.js").default} view
     * @param {(hit: import("./types/interactionApi.d.ts").InternalMarkHit | undefined) => void} listener
     * @returns {() => void}
     */
    subscribeHover(view, listener) {
        return this.#interactionController.subscribeHover(view, listener);
    }

    /**
     * @param {{ x: number, y: number }} point
     * @param {import("./view/view.js").default} [scopeView]
     */
    pick(point, scopeView) {
        return this.#interactionController.pick(point, scopeView);
    }

    /**
     * Returns a PNG data URL of the current canvas.
     *
     * @param {number} [logicalWidth] defaults to canvas width
     * @param {number} [logicalHeight] defaults to canvas height
     * @param {number} [devicePixelRatio] defaults to window.devicePixelRatio
     * @param {string | null} [clearColor] null for transparent
     * @returns A PNG data Url
     * @deprecated Use exportRaster instead.
     */
    exportCanvas(
        logicalWidth,
        logicalHeight,
        devicePixelRatio,
        clearColor = "white"
    ) {
        const { contentHeight } = this.#prepareExport();
        return this.#renderingBackend.exportCanvas({
            viewRoot: this.viewRoot,
            logicalWidth,
            logicalHeight: logicalHeight ?? contentHeight,
            devicePixelRatio,
            clearColor,
            beginExportLayout: this.#beginExportLayout,
        });
    }

    /**
     * Exports the current visualization as a raster image Blob.
     *
     * @param {import("./types/embedApi.js").RasterExportOptions} [options]
     * @returns {Promise<import("./types/embedApi.js").RasterExportResult>}
     */
    async exportRaster(options = {}) {
        const { contentHeight } = this.#prepareExport();
        const background = getExportBackground(
            this.#getCanvasBackground(),
            options
        );

        const blob = await exportRasterUsingBackend(this.#renderingBackend, {
            viewRoot: this.viewRoot,
            logicalWidth: options.logicalWidth,
            logicalHeight: options.logicalHeight ?? contentHeight,
            pixelRatio: options.pixelRatio,
            clearColor: background,
            mimeType: options.mimeType,
            beginExportLayout: this.#beginExportLayout,
        });
        return { blob };
    }

    /**
     * Exports the current visualization as an SVG Blob and any warnings caused
     * by unsupported properties.
     *
     * Vector-representable marks and decorations are emitted as editable
     * elements arranged in the view hierarchy. Text uses the configured font
     * followed by system-font fallbacks.
     *
     * @param {import("./types/embedApi.js").SvgExportOptions} [options]
     * @returns {Promise<import("./types/embedApi.js").SvgExportResult>}
     */
    async exportSvg(options = {}) {
        const { width, height, contentHeight } = this.#prepareExport();
        const logicalWidth = options.logicalWidth ?? width;
        const logicalHeight = options.logicalHeight ?? contentHeight ?? height;
        const background = getExportBackground(
            this.#getCanvasBackground(),
            options
        );

        const { createSvgExport } = await loadSvgRenderer();
        const { svg, warnings, rasterized } = await createSvgExport({
            viewRoot: this.viewRoot,
            rasterizeSvgRuns: (rasterOptions) =>
                rasterizeSvgRunsUsingBackend(
                    this.#renderingBackend,
                    rasterOptions
                ),
            logicalWidth,
            logicalHeight,
            background,
            rasterization: options.rasterization,
            beginExportLayout: this.#beginExportLayout,
        });
        return {
            blob: new Blob([new XMLSerializer().serializeToString(svg)], {
                type: "image/svg+xml",
            }),
            warnings,
            rasterized,
        };
    }

    /**
     * Counts visible mark instances using the SVG export traversal without
     * emitting SVG elements or requiring WebGL rasterization.
     *
     * @param {import("./types/embedApi.js").SvgExportAnalysisOptions} [options]
     * @returns {Promise<import("./types/embedApi.js").SvgExportAnalysis>}
     */
    async analyzeSvgExport(options = {}) {
        const { width, height, contentHeight } = this.#prepareExport();
        const logicalWidth = options.logicalWidth ?? width;
        const logicalHeight = options.logicalHeight ?? contentHeight ?? height;
        const svgModule = await loadSvgRenderer();
        return svgModule.analyzeSvgExport({
            viewRoot: this.viewRoot,
            logicalWidth,
            logicalHeight,
            beginExportLayout: this.#beginExportLayout,
        });
    }

    /** @type {import("./rendering/renderingBackend.js").BeginExportLayout} */
    #beginExportLayout = (request) => {
        this.#prepareExport();
        const settled = this.#settledLayout;
        if (
            settled &&
            !this.#layoutMotion.active &&
            settled.canvasSize.width === request.logicalWidth &&
            settled.canvasSize.height === request.logicalHeight &&
            (!request.acceptLayout ||
                request.acceptLayout(settled.layoutResult))
        ) {
            return { layoutResult: settled.layoutResult };
        }

        /** @type {(() => void)[]} */
        const restorations = [];
        this.viewRoot.visit((view) => {
            if (view.preservePresentation) {
                restorations.push(view.preservePresentation());
            }
        });
        return {
            restore: () => {
                for (const restore of restorations) restore();
                this.computeLayout();
                this.renderAll();
            },
        };
    };

    #prepareExport() {
        this.viewRoot.paramRuntime.flushNow();
        if (this.#layoutReflowRequested) this.computeLayout();
        return (
            this.#settledLayout?.canvasSize ??
            this.#surface.getLogicalCanvasSize()
        );
    }

    getLogicalCanvasSize() {
        const { width, height } = this.#surface.getLogicalCanvasSize();
        return { width, height };
    }

    getRenderedBounds() {
        return withPresentation(() => {
            /** @type {{ width: number | undefined, height: number | undefined }} */
            const bounds = {
                width: undefined,
                height: undefined,
            };

            this.viewRoot.visit((view) => {
                for (const placement of view.facetCoords.values()) {
                    const coords = placement.presented();
                    bounds.width = Math.max(bounds.width ?? 0, coords.x2);
                    bounds.height = Math.max(bounds.height ?? 0, coords.y2);
                }
            });

            return bounds;
        });
    }

    computeLayout() {
        this.#settledLayout = undefined;
        this.#layoutReflowRequested = false;
        this.#renderedPublicationRevision = undefined;
        this.#canvasWrapper.style.flexGrow =
            this.viewRoot.getSize().height.grow > 0 ? "1" : "0";
        this.#renderCoordinator.computeLayout();
    }

    /**
     * Recomputes layout and schedules the buffered render commands to be drawn.
     */
    requestLayoutReflow() {
        this.#layoutReflowRequested = true;
        this.animator.requestRender();
    }

    /** @param {number} [timestamp] */
    renderAll(timestamp) {
        // Resize and animation callbacks can run while startup awaits fonts.
        // Launch schedules a fresh frame after preparation has completed.
        if (this.#launchPending) {
            return;
        }

        // Animation callbacks can change step-sized views during this frame.
        // Apply their latest geometry before drawing with the new scale domains.
        if (this.#layoutReflowRequested) {
            this.computeLayout();
        }
        if (this.#layoutMotion.advance(timestamp)) this.computeLayout();

        this.#interactionController?.invalidatePendingPicks();
        // Capture the publication used to draw this frame before any observer
        // can schedule another update.
        const revision =
            this.viewRoot.context.columnarBinding?.publicationRevision;
        this.#renderCoordinator.renderAll();
        this.#layoutMotion.painted(this.#settledLayout);
        this.#renderedPublicationRevision = revision;
    }

    renderPickingFramebuffer() {
        if (!this.#layoutMotion.active)
            this.#renderCoordinator.renderPickingFramebuffer?.();
    }

    /** @returns {HTMLCanvasElement | undefined} */
    createPickingBufferVisualization() {
        if (this.#layoutMotion.active) return;
        return this.#renderCoordinator.createPickingBufferVisualization?.();
    }

    getSearchableViews() {
        /** @type {UnitView[]} */
        const views = [];
        this.viewRoot.visit((view) => {
            if (
                view instanceof UnitView &&
                view.getSearchAccessors().length > 0
            ) {
                views.push(view);
            }
        });
        return views;
    }

    getNamedScaleResolutions() {
        /** @type {Map<string, import("./scales/scaleResolution.js").default>} */
        const resolutions = new Map();
        this.viewRoot.visit((view) => {
            for (const resolution of Object.values(view.resolutions.scale)) {
                if (resolution.name) {
                    resolutions.set(resolution.name, resolution);
                }
            }
        });
        return resolutions;
    }
}

async function loadSvgRenderer() {
    const loader = renderingModules.svgRenderer;
    if (!loader) {
        throw new Error(
            'SVG export is not registered. Import "@genome-spy/core/rendering/svg.js" when using "@genome-spy/core/minimal".'
        );
    }
    return loader();
}

/**
 * @param {View} view
 */
function hasRemoteLazyDataSource(view) {
    return iterateViewDataDependencies(view).some(
        (node) => node instanceof DataSource && node.isRemoteLazy
    );
}
