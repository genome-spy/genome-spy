/**
 * @typedef {import("../types/viewContext.js").default} ViewContext
 */

/**
 * Creates a ViewContext from a partial input. Omitted fields default to
 * "fail-fast" placeholders that throw when called. This lets tests supply only
 * what they need while keeping production usage explicit.
 *
 * @param {Partial<ViewContext> & {
 *   configs?: import("../types/embedApi.js").EmbedOptions["configs"],
 *   createOrImportViewWithContext?: (context: ViewContext, spec: import("../spec/view.js").ViewSpec | import("../spec/view.js").ImportSpec, layoutParent?: import("../view/containerView.js").default, dataParent?: import("../view/view.js").default, defaultName?: string, validator?: (spec: import("../spec/view.js").ViewSpec) => void, options?: import("../types/viewContext.js").CreateViewOptions) => Promise<import("../view/view.js").default>
 * }} options
 * @returns {ViewContext}
 */
export function createViewContext(options) {
    /** @param {string} name */
    const missing = (name) => {
        throw new Error("ViewContext." + name + " is not configured.");
    };

    const namedConfigs = new Map(Object.entries(options.configs ?? {}));
    for (const [name, config] of namedConfigs) {
        if (!config || typeof config !== "object" || Array.isArray(config)) {
            throw new Error(`Expected one configuration object for "${name}".`);
        }
    }

    /** @type {Partial<ViewContext>} */
    const context = {
        namedConfigs,
        dataFlow: options.dataFlow ?? missing("dataFlow"),
        getMarkRenderingDebugState: options.getMarkRenderingDebugState,
        layoutMotion: options.layoutMotion,
        animator: options.animator ?? missing("animator"),
        genomeStore: options.genomeStore,
        textMetrics: options.textMetrics ?? missing("textMetrics"),
        reportError: options.reportError,
        dataflowWorkerFactory: options.dataflowWorkerFactory,
        publicFieldPolicy: options.publicFieldPolicy ?? "named",
        invalidatePresentation: options.invalidatePresentation,
        waitForDataProcessingPaint: options.waitForDataProcessingPaint,
        getSpecOrigin: options.getSpecOrigin,
        createOrImportView: async function (
            spec,
            layoutParent,
            dataParent,
            defaultName,
            validator,
            createOptions
        ) {
            const create = options.createOrImportViewWithContext;
            if (!create) {
                return Promise.reject(
                    new Error(
                        "ViewContext.createOrImportView is not configured."
                    )
                );
            }

            // Needs the fully wired context for recursive view creation.
            return create(
                /** @type {ViewContext} */ (context),
                spec,
                layoutParent,
                dataParent,
                defaultName,
                validator,
                createOptions
            );
        },
    };

    /** @type {(keyof ViewContext)[]} */
    const methodNames = [
        "requestLayoutReflow",
        "renderImmediately",
        "updateTooltip",
        "getNamedDataFromProvider",
        "getCurrentHover",
        "suspendHoverTracking",
        "resumeHoverTracking",
        "addKeyboardListener",
        "addBroadcastListener",
        "removeBroadcastListener",
        "highlightView",
        "isViewConfiguredVisible",
        "isViewSpec",
        "getBaseConfig",
    ];

    /** @type {Partial<ViewContext>} */
    const optionValues = options;
    const contextAny = /** @type {any} */ (context);

    for (const name of methodNames) {
        contextAny[name] = optionValues[name] ?? (() => missing(name));
    }

    return /** @type {ViewContext} */ (context);
}
