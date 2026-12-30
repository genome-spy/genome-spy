/**
 * Shared helpers for creating a GenomeSpy runtime without DOM or WebGL.
 *
 * @typedef {import("../spec/root.js").RootSpec} RootSpec
 * @typedef {import("../types/viewContext.js").default} ViewContext
 */

import DataFlow from "../data/dataFlow.js";
import GenomeStore from "../genome/genomeStore.js";
import HeadlessTextMetricsProvider from "../fonts/headlessTextMetrics.js";
import Animator from "../utils/animator.js";
import { INTERNAL_DEFAULT_CONFIG } from "../config/defaultConfig.js";
import { resolveBaseConfig } from "../config/resolveConfig.js";
import { validateDefaultThemeColors } from "../config/defaultThemeColors.js";
import { createViewContext } from "./viewContextFactory.js";
import {
    ViewFactory,
    VIEW_ROOT_NAME,
    getTopLevelSpecView,
} from "../view/viewFactory.js";
import {
    configureViewHierarchy,
    finalizeViewConfiguration,
} from "./viewHierarchyConfig.js";
import { initializeViewGuides } from "../view/gridView/guideViewSync.js";
import { initializeColumnarViewData } from "../data/columnarViewBinding.js";

/**
 * @returns {GenomeStore}
 */
function createTestGenomeStore() {
    const genomeStore = new GenomeStore(".");
    genomeStore.initialize({
        name: "hg38",
    });
    return genomeStore;
}

/**
 * @returns {import("../utils/animator.js").default}
 */
function createHeadlessAnimator() {
    class HeadlessAnimator extends Animator {
        constructor() {
            super(() => undefined);
            this.transitionsEnabled = false;
        }

        requestRender() {
            //
        }

        /**
         * @param {(timestamp: number) => void} callback
         */
        requestTransition(callback) {
            callback(0);
        }

        /**
         * @param {import("../utils/transition.js").TransitionOptions} options
         */
        transition(options) {
            const to = typeof options.to === "number" ? options.to : 1;
            options.onUpdate(to);
            return Promise.resolve();
        }
    }

    return new HeadlessAnimator();
}

/**
 * @param {{
 *   viewFactoryOptions?: import("../view/viewFactory.js").ViewFactoryOptions,
 *   dataFlow?: DataFlow,
 *   genomeStore?: GenomeStore,
 *   textMetrics?: import("../fonts/textMetrics.js").TextMetricsProvider,
 *   animator?: import("../utils/animator.js").default,
 *   getSpecOrigin?: ViewContext["getSpecOrigin"],
 *   reportError?: ViewContext["reportError"],
 *   publicFieldPolicy?: ViewContext["publicFieldPolicy"],
 *   dataflowWorkerFactory?: ViewContext["dataflowWorkerFactory"],
 *   configs?: import("../types/embedApi.js").EmbedOptions["configs"],
 *   baseConfig?: ReturnType<typeof resolveBaseConfig>,
 *   getNamedDataFromProvider?: (name: string) => any[] | undefined,
 *   getCurrentHover?: () => any,
 *   updateTooltip?: <T>(datum: T, converter?: (datum: T) => Promise<any>) => void,
 *   requestLayoutReflow?: () => void,
 *   suspendHoverTracking?: () => void,
 *   resumeHoverTracking?: (event?: MouseEvent) => void,
 *   addKeyboardListener?: (
 *     type: "keydown" | "keyup",
 *     listener: (event: KeyboardEvent) => void
 *   ) => () => void,
 *   addBroadcastListener?: (
 *     type: import("../genomeSpy.js").BroadcastEventType,
 *     listener: (message: import("../view/view.js").BroadcastMessage) => void
 *   ) => void,
 *   removeBroadcastListener?: (
 *     type: import("../genomeSpy.js").BroadcastEventType,
 *     listener: (message: import("../view/view.js").BroadcastMessage) => void
 *   ) => void,
 *   highlightView?: (view: import("../view/view.js").default | null) => void,
 *   isViewConfiguredVisible?: (view: import("../view/view.js").default) => boolean,
 *   isViewSpec?: (spec: any) => boolean,
 * }} [options]
 * @returns {ViewContext}
 */
export function createHeadlessViewContext(options = {}) {
    const viewFactory = new ViewFactory({
        allowImport: false,
        wrapRoot: false,
        ...options.viewFactoryOptions,
    });

    const dataFlow = options.dataFlow ?? new DataFlow();
    const genomeStore = options.genomeStore ?? createTestGenomeStore();
    const baseConfig =
        options.baseConfig ??
        resolveBaseConfig({
            defaultConfig: INTERNAL_DEFAULT_CONFIG,
        });

    return createViewContext({
        dataFlow,
        genomeStore,
        textMetrics: options.textMetrics ?? new HeadlessTextMetricsProvider(),
        animator: options.animator ?? createHeadlessAnimator(),
        requestLayoutReflow: options.requestLayoutReflow ?? (() => undefined),
        renderImmediately: () => undefined,
        getSpecOrigin: options.getSpecOrigin,
        reportError: options.reportError,
        dataflowWorkerFactory: options.dataflowWorkerFactory,
        publicFieldPolicy: options.publicFieldPolicy,
        updateTooltip: options.updateTooltip ?? (() => undefined),
        getNamedDataFromProvider:
            options.getNamedDataFromProvider ?? (() => undefined),
        getCurrentHover: options.getCurrentHover ?? (() => undefined),
        suspendHoverTracking: options.suspendHoverTracking ?? (() => undefined),
        resumeHoverTracking: options.resumeHoverTracking ?? (() => undefined),
        addKeyboardListener:
            options.addKeyboardListener ?? (() => () => undefined),
        addBroadcastListener: options.addBroadcastListener ?? (() => undefined),
        removeBroadcastListener:
            options.removeBroadcastListener ?? (() => undefined),
        highlightView: options.highlightView ?? (() => undefined),
        isViewConfiguredVisible:
            options.isViewConfiguredVisible ??
            ((view) => view.isVisibleInSpec()),
        isViewSpec:
            options.isViewSpec ?? viewFactory.isViewSpec.bind(viewFactory),
        configs: options.configs,
        getBaseConfig: () => baseConfig,
        createOrImportViewWithContext: (
            context,
            spec,
            layoutParent,
            dataParent,
            defaultName,
            validator,
            createOptions
        ) =>
            viewFactory.createOrImportView(
                spec,
                context,
                layoutParent,
                dataParent,
                defaultName,
                validator,
                createOptions
            ),
    });
}

/**
 * Shared view-hierarchy preparation that does not require a browser shell.
 *
 * @param {import("../view/view.js").default} viewRoot
 */
export function prepareViewHierarchy(viewRoot) {
    configureViewHierarchy(viewRoot);
    finalizeViewConfiguration(viewRoot);

    const root = getTopLevelSpecView(viewRoot);
    const palette = root.paramRuntime.createExpression("defaultThemeColors");
    root.paramRuntime.computed("theme colors", palette.dependencies, () =>
        validateDefaultThemeColors(palette())
    );
}

/**
 * Creates a real view hierarchy and initializes its dataflow without touching
 * browser-only subsystems such as WebGL or DOM event wiring.
 *
 * @param {RootSpec} spec
 * @param {{
 *   context?: ViewContext,
 *   contextOptions?: Parameters<typeof createHeadlessViewContext>[0],
 *   onViewHierarchyCreated?: (view: import("../view/view.js").default) => void,
 *   onDataFlowBuilt?: (dataFlow: DataFlow) => void,
 * }} [options]
 * @returns {Promise<{ view: import("../view/view.js").default, context: ViewContext }>}
 */
export async function createHeadlessEngine(spec, options = {}) {
    const context =
        options.context ?? createHeadlessViewContext(options.contextOptions);
    if (context.columnarBinding || context.dataFlow.dataSources.length) {
        throw new Error("The headless context already owns a dataflow.");
    }

    const view = await context.createOrImportView(
        /** @type {import("../spec/view.js").ViewSpec} */ (spec),
        null,
        null,
        VIEW_ROOT_NAME
    );

    try {
        options.onViewHierarchyCreated?.(view);
        await initializeViewGuides(view);
        prepareViewHierarchy(view);
    } catch (error) {
        view.disposeSubtree({ checkDependencies: false });
        throw error;
    }

    await initializeColumnarViewData(view, options.onDataFlowBuilt);

    return { view, context };
}

/**
 * Creates a resolved view hierarchy without initializing dataflow or loading
 * assemblies ahead of time.
 *
 * @param {RootSpec} spec
 * @param {{
 *   context?: ViewContext,
 *   contextOptions?: Parameters<typeof createHeadlessViewContext>[0],
 *   viewFactoryOptions?: import("../view/viewFactory.js").ViewFactoryOptions,
 * }} [options]
 * @returns {Promise<{ view: import("../view/view.js").default, context: ViewContext }>}
 */
export async function createHeadlessViewHierarchy(spec, options = {}) {
    const context =
        options.context ??
        createHeadlessViewContext({
            ...options.contextOptions,
            viewFactoryOptions: options.viewFactoryOptions,
        });

    const view = await context.createOrImportView(
        /** @type {import("../spec/view.js").ViewSpec} */ (spec),
        null,
        null,
        VIEW_ROOT_NAME
    );

    return { view, context };
}
