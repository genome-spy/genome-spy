// Use the same eager formats as the default browser entry. Core's generated
// lazy sources, including axisGenome, do not need viewport notifications.
import "./data/formats/registerBuiltInFormats.js";
import "./data/sources/lazy/registerCoreLazySources.js";
import { resolveCoreBaseConfig } from "./config/resolveConfig.js";
import { createRootGenomeStore } from "./genome/rootGenomeConfig.js";
import { createHeadlessEngine } from "./genomeSpy/headlessBootstrap.js";
import { createEmbedParamNamespace } from "./paramRuntime/embedParamApi.js";
import { inheritSpecOrigin } from "./utils/specOrigin.js";
import { logError } from "./utils/errorPresentation.js";
import { getTopLevelSpecView } from "./view/viewFactory.js";
import {
    createTopLevelDatasetApi,
    createViewMutationApi,
} from "./view/viewMutationApi.js";
import { getNamedScaleResolutions } from "./view/viewUtils.js";

export { getSpecErrorLocation } from "./utils/specError.js";

/**
 * Initialize a Core spec and its dataflow without a browser. Use dataLoading
 * to check individual URL sources after initialization and finalize to dispose.
 *
 * @param {import("./spec/root.js").RootSpec} spec
 * @param {import("./types/headless.js").HeadlessOptions} [options]
 * @returns {Promise<import("./types/headless.js").HeadlessResult>}
 */
export async function createHeadless(spec, options = {}) {
    const rootSpec = inheritSpecOrigin(spec, {
        ...spec,
        baseUrl: options.baseUrl ?? spec.baseUrl ?? "",
    });
    const { view, context } = await createHeadlessEngine(rootSpec, {
        contextOptions: {
            viewFactoryOptions: {
                allowImport: true,
                wrapRoot: true,
                generators: options.generators,
            },
            configs: options.configs,
            baseConfig: resolveCoreBaseConfig(rootSpec.theme),
            genomeStore: createRootGenomeStore(rootSpec),
            getNamedDataFromProvider: options.namedDataProvider,
            getSpecOrigin: options.getSpecOrigin,
            reportError: logError,
        },
    });

    let active = true;
    const isActive = () => active;
    const host = {
        viewRoot: view,
        pick: requireBrowserInput,
        subscribeMarkEvent: requireBrowserInput,
        subscribeHover: requireBrowserInput,
    };
    const loading = context.dataFlow.loadingStatusRegistry;
    const specView = getTopLevelSpecView(view);

    return {
        views: createViewMutationApi(host, isActive),
        datasets: createTopLevelDatasetApi(host, isActive),
        params: createEmbedParamNamespace(specView, {
            isActive,
            registerDisposer: (disposer) => specView.registerDisposer(disposer),
        }),
        dataLoading: {
            getSnapshot() {
                ensureActive();
                return loading.getSnapshot();
            },
            subscribe(listener) {
                ensureActive();
                return loading.subscribe(listener);
            },
        },
        getScaleResolutionByName(name) {
            ensureActive();
            return getNamedScaleResolutions(view).get(name);
        },
        async whenPropagated() {
            ensureActive();
            await specView.paramRuntime.whenPropagated();
        },
        finalize() {
            if (active) {
                active = false;
                loading.clear();
                context.animator.finalize();
                view.disposeSubtree();
            }
        },
    };

    function ensureActive() {
        if (!active) {
            throw new Error("Cannot use a finalized headless instance.");
        }
    }
}

/** @returns {never} */
function requireBrowserInput() {
    throw new Error("Mark input requires a GenomeSpy browser embed.");
}
