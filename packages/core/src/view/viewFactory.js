import { cloneWithSpecOrigin, inheritSpecOrigin } from "../utils/specOrigin.js";
// eslint-disable-next-line no-unused-vars
import View from "./view.js";

import RotatedView from "./rotatedView.js";
import UnitView from "./unitView.js";
import LayerView from "./layerView.js";
import ConcatView from "./concatView.js";
import FacetView from "./facetView.js";
import SurroundView from "./surroundView.js";
import { isArray, isObject } from "vega-util";
import { loadExternalViewSpec } from "./viewUtils.js";
import ContainerView from "./containerView.js";
import ViewError from "./viewError.js";
import { isSelectionParameter } from "../paramRuntime/paramUtils.js";
import { asSelectionConfig } from "../selection/selection.js";
import { resolveImportedSpecConfig } from "../config/resolveConfig.js";
import { getDefaultThemeColorsParams } from "../config/defaultThemeColors.js";
import {
    markViewAsNonAddressable,
    registerImportInstance,
} from "./viewSelectors.js";
import { normalizeMultiscaleSpec } from "./multiscale.js";
import { getOutputDeclarations } from "./transformOutputDeclarations.js";
import { prepareLazyDataSource } from "../data/sources/lazy/lazyDataSourceRegistry.js";
import {
    getResolvedTriangleDirection,
    getTriangleDirection,
    normalizeTriangleProjection,
} from "./triangleProjection.js";
import { isInChromeSubtree } from "./viewChrome.js";
import {
    isConcatSpec,
    isFacetSpec,
    isHConcatSpec,
    isImportSpec,
    isLayerSpec,
    isMultiscaleSpec,
    isUnitSpec,
    isVConcatSpec,
    isSurroundSpec,
} from "./viewSpecGuards.js";

export const VIEW_ROOT_NAME = "viewRoot";

/** @type {WeakMap<View, View>} */
const topLevelSpecViews = new WeakMap();

/**
 * Returns the view created from the top-level input specification, bypassing
 * any implicit layout wrapper.
 *
 * @param {View} viewRoot
 */
export function getTopLevelSpecView(viewRoot) {
    return topLevelSpecViews.get(viewRoot) ?? viewRoot;
}

/**
 * @typedef {object} ViewFactoryOptions
 * @property {boolean} [allowImport] allows imports from urls
 * @property {boolean} [wrapRoot]
 * @property {import("../types/embedApi.js").EmbedOptions["generators"]} [generators]
 *
 * @typedef {import("../types/viewContext.js").CreateViewOptions} CreateViewOptions
 */

/**
 *
 */
export class ViewFactory {
    /**
     * @typedef {import("../types/viewContext.js").default} ViewContext
     * @typedef {import("../spec/view.js").UnitSpec} UnitSpec
     * @typedef {import("../spec/view.js").ViewSpec} ViewSpec
     * @typedef {import("../spec/view.js").LayerSpec} LayerSpec
     * @typedef {import("../spec/view.js").MultiscaleSpec} MultiscaleSpec
     * @typedef {import("../spec/view.js").VConcatSpec} VConcatSpec
     * @typedef {import("../spec/view.js").ConcatSpec} ConcatSpec
     *
     * @typedef {(spec: ViewSpec) => boolean} SpecGuard
     * @typedef {(spec: ViewSpec, context: ViewContext, layoutParent?: import("./containerView.js").default, dataParent?: import("./view.js").default, defaultName?: string, options?: CreateViewOptions) => View} Factory
     */

    /** @type {Map<SpecGuard, Factory>} */
    #types = new Map();

    #generators;

    /**
     * @param {ViewFactoryOptions} [options]
     */
    constructor(options = {}) {
        const { generators, ...settings } = options;
        this.#generators = new Map(Object.entries(generators ?? {}));
        this.options = {
            allowImport: true,
            wrapRoot: true,
            ...settings,
        };

        const makeDefaultFactory =
            (
                /** @type {new (
                 *   spec: ViewSpec,
                 *   context: ViewContext,
                 *   layoutParent?: import("./containerView.js").default,
                 *   dataParent?: import("./view.js").default,
                 *   defaultName?: string,
                 *   options?: CreateViewOptions
                 * ) => View} */
                ViewClass
            ) =>
            /** @type {Factory} */
            (spec, context, layoutParent, dataParent, defaultName, options) =>
                /** @type {View} */ (
                    new ViewClass(
                        spec,
                        context,
                        layoutParent,
                        dataParent,
                        defaultName,
                        options
                    )
                );

        this.addViewType(isLayerSpec, makeDefaultFactory(LayerView));
        this.addViewType(
            isMultiscaleSpec,
            /** @type {Factory} */ (
                (
                    spec,
                    context,
                    layoutParent,
                    dataParent,
                    defaultName,
                    options
                ) =>
                    /** @type {View} */ (
                        new LayerView(
                            normalizeMultiscaleSpec(
                                /** @type {import("../spec/view.js").MultiscaleSpec} */ (
                                    spec
                                )
                            ),
                            context,
                            layoutParent,
                            dataParent,
                            defaultName,
                            options
                        )
                    )
            )
        );
        this.addViewType(isUnitSpec, makeDefaultFactory(UnitView));
        this.addViewType(isVConcatSpec, makeDefaultFactory(ConcatView));
        this.addViewType(isHConcatSpec, makeDefaultFactory(ConcatView));
        this.addViewType(isConcatSpec, makeDefaultFactory(ConcatView));
        this.addViewType(isFacetSpec, makeDefaultFactory(FacetView));
        this.addViewType(isSurroundSpec, makeDefaultFactory(SurroundView));
    }

    /**
     * @param {SpecGuard} specGuard
     * @param {Factory} factory
     */
    addViewType(specGuard, factory) {
        this.#types.set(specGuard, factory);
    }

    /**
     * @param {ViewSpec} spec
     * @param {ViewContext} context
     * @param {import("./containerView.js").default} [layoutParent]
     * @param {import("./view.js").default} [dataParent]
     * @param {string} [defaultName]
     * @param {CreateViewOptions} [options]
     */
    createView(spec, context, layoutParent, dataParent, defaultName, options) {
        if (
            !options?.chrome &&
            (!layoutParent || !isInChromeSubtree(layoutParent))
        ) {
            spec = normalizeTriangleProjection(
                spec,
                dataParent,
                options?.inheritEncoding
            );
            const direction = getTriangleDirection(spec);
            if (
                direction ||
                (direction === null && getResolvedTriangleDirection(dataParent))
            ) {
                options = {
                    ...options,
                    resolutionBoundaryChannels: [
                        ...(options?.resolutionBoundaryChannels ?? []),
                        "y",
                    ],
                };
            }
        }
        for (const [guard, factory] of this.#types) {
            if (guard(spec)) {
                return factory(
                    spec,
                    context,
                    layoutParent,
                    dataParent,
                    defaultName,
                    options
                );
            }
        }

        if (isSampleSpec(spec)) {
            throw new Error(
                "SampleView is not supported by the @genome-spy/core package. Use @genome-spy/app instead!"
            );
        }

        throw new Error(
            "Invalid spec, cannot figure out the view type from the properties: " +
                JSON.stringify([...Object.keys(spec)])
        );
    }

    /**
     *
     * @param {ViewSpec} spec
     * @returns {spec is ViewSpec}
     */
    isViewSpec(spec) {
        const matches = [...this.#types.keys()].filter((guard) => guard(spec));

        if (matches.length > 1) {
            throw new Error("Ambiguous spec. Cannot create a view!");
        }

        return matches.length == 1;
    }

    /**
     * @param {import("../spec/view.js").GeneratorImport} source
     * @param {import("../spec/view.js").ImportSpec} spec
     * @param {View} parent
     */
    #generateView(source, spec, parent) {
        if (!parent) {
            throw new Error("Generator imports require a parent view.");
        }

        const { generator, args = {} } = source;
        const generate = this.#generators.get(generator);
        if (!generate) {
            throw new ViewError(
                `Unknown view generator "${generator}".`,
                parent
            ).withSpecLocation(spec, ["import", "generator"]);
        }
        try {
            if (!isObject(args) || isArray(args)) {
                throw new Error("Expected an object for args.");
            }
            const result = generate(structuredClone(args));
            if (result instanceof Promise) {
                // A mistaken async callback can still reject after we report
                // the contract error to the caller.
                void result.catch(() => {});
                throw new Error("Generators must be synchronous.");
            }
            if (!isObject(result) || !this.isViewSpec(result)) {
                throw new Error("Expected a view specification.");
            }
            // Import overrides mutate the root. A generator may reuse
            // declarations across instances.
            return structuredClone(result);
        } catch (error) {
            const message =
                error instanceof Error ? error.message : String(error);
            throw new ViewError(
                `View generator "${generator}": ${message}`,
                parent
            ).withSpecLocation(spec, ["import"]);
        }
    }

    /**
     * Creates a view from a spec, or imports it from an external source.
     * Also initializes child views.
     *
     * @param {ViewSpec | import("../spec/view.js").ImportSpec} spec
     * @param {ViewContext} context
     * @param {import("./containerView.js").default} [layoutParent]
     * @param {import("./view.js").default} [dataParent]
     * @param {string} [defaultName]
     * @param {(spec: ViewSpec) => void} [validator]
     * @param {CreateViewOptions} [options]
     */
    async createOrImportView(
        spec,
        context,
        layoutParent,
        dataParent,
        defaultName,
        validator,
        options
    ) {
        /** @type {ViewSpec} */
        let viewSpec;
        let rotate = false;
        const importScopeName = isImportSpec(spec)
            ? (spec.name ?? null)
            : undefined;

        if (isImportSpec(spec)) {
            /** @type {ViewSpec} */
            let importedSpec;

            if ("url" in spec.import) {
                if (this.options.allowImport) {
                    importedSpec = await loadExternalViewSpec(
                        spec,
                        dataParent.getBaseUrl(),
                        context
                    );
                } else {
                    throw new ViewError(
                        "Importing views is not allowed!",
                        layoutParent
                    );
                }
            } else if ("template" in spec.import) {
                importedSpec = findTemplate(spec.import.template, dataParent);
            } else if ("generator" in spec.import) {
                importedSpec = this.#generateView(
                    spec.import,
                    spec,
                    dataParent
                );
            } else {
                throw new Error("Invalid import: " + JSON.stringify(spec));
            }

            importedSpec.config = resolveImportedSpecConfig(
                spec,
                importedSpec,
                context
            );
            rotate = spec.transpose === true;
            if (rotate) {
                if (getResolvedTriangleDirection(dataParent)) {
                    throw new ViewError(
                        "Cannot transpose under an inherited triangle projection.",
                        dataParent
                    ).withSpecLocation(spec, ["transpose"]);
                }
                if (
                    !layoutParent ||
                    layoutParent instanceof LayerView ||
                    layoutParent
                        .getLayoutAncestors()
                        .some((parent) => parent instanceof RotatedView) ||
                    (!isLayerSpec(importedSpec) && !isUnitSpec(importedSpec)) ||
                    importedSpec.width != null ||
                    importedSpec.viewportWidth != null ||
                    importedSpec.viewportHeight != null ||
                    importedSpec.scales?.x ||
                    getTriangleDirection(importedSpec)
                ) {
                    throw new ViewError(
                        "Transposition requires a flexible Cartesian unit or layered track in its own plot sharing the host y scale.",
                        dataParent
                    ).withSpecLocation(spec, ["transpose"]);
                }
                const local = importedSpec;
                importedSpec = inheritSpecOrigin(local, {
                    layer: [local],
                    zindex: local.zindex,
                    visible:
                        typeof local.visible === "boolean"
                            ? local.visible
                            : undefined,
                });
                // A visibility expression may refer to local parameters.
                if (spec.visible != null || typeof local.visible === "boolean")
                    delete local.visible;
                applyParamsToImportedSpec(importedSpec, spec, local);
            } else {
                applyParamsToImportedSpec(importedSpec, spec);
            }
            validator?.(importedSpec);
            viewSpec = importedSpec;
        } else {
            viewSpec = spec;
        }

        if (!dataParent) {
            viewSpec = inheritSpecOrigin(viewSpec, {
                ...viewSpec,
                params: getDefaultThemeColorsParams(viewSpec.params),
            });
        }

        // A view with an interval selection always needs a parent.
        const hasIntervalSelection = (/** @type {ViewSpec} */ spec) =>
            spec?.params?.some(
                (param) =>
                    isSelectionParameter(param) &&
                    asSelectionConfig(param.select).type == "interval"
            );

        const isGridSpec =
            isVConcatSpec(viewSpec) ||
            isHConcatSpec(viewSpec) ||
            isConcatSpec(viewSpec) ||
            isSurroundSpec(viewSpec);

        // A non-grid root needs a grid parent to host layout chrome such as
        // axes and legends. A titled grid root also needs a parent because
        // titles are rendered by GridChild instances.
        const isImplicitRoot =
            !dataParent &&
            this.options.wrapRoot &&
            defaultName === VIEW_ROOT_NAME &&
            (!isGridSpec ||
                viewSpec.title !== undefined ||
                hasIntervalSelection(viewSpec));

        if (isImplicitRoot) {
            const wrappedChild = inheritSpecOrigin(viewSpec, { ...viewSpec });
            delete (/** @type {any} */ (wrappedChild).theme);
            viewSpec = {
                name: "implicitRoot",
                vconcat: [wrappedChild],
            };
        }

        if (dataParent?.options.deferredScaleRegistrations) {
            options = {
                deferredScaleRegistrations:
                    dataParent.options.deferredScaleRegistrations,
                ...options,
            };
        }

        const view = rotate
            ? new RotatedView(
                  /** @type {LayerSpec} */ (viewSpec),
                  context,
                  layoutParent,
                  dataParent,
                  defaultName,
                  options
              )
            : this.createView(
                  viewSpec,
                  context,
                  layoutParent,
                  dataParent,
                  defaultName,
                  options
              );

        try {
            validatePlotAspectRatio(view);

            const data = view.spec.data;
            if (data && "lazy" in data) {
                const preparation = prepareLazyDataSource(data.lazy);
                if (preparation) await preparation;
            }

            // Reserve local dataset names before constructing descendants.
            for (const { transform } of getOutputDeclarations(
                view.spec.transform ?? []
            )) {
                if (transform.type === "publish") {
                    view.namedDataScope.declareDerived(transform);
                }
            }
            if (importScopeName !== undefined) {
                registerImportInstance(view, importScopeName);
            }

            if (isImplicitRoot) {
                markViewAsNonAddressable(view);
            }

            if (view instanceof ContainerView) {
                await view.initializeChildren();
            }

            if (isImplicitRoot) {
                const implicitRoot = /** @type {ConcatView} */ (view);
                topLevelSpecViews.set(view, implicitRoot.children[0]);
            }

            return view;
        } catch (error) {
            view.disposeSubtree({ checkDependencies: false });
            throw error;
        } finally {
            delete view.options.deferredScaleRegistrations;
        }
    }
}

/** @param {View} view */
function validatePlotAspectRatio(view) {
    const { spec, layoutParent, aspectRatio } = view;
    if (aspectRatio === undefined) {
        return;
    }

    const fail = (/** @type {string} */ message) => {
        throw new ViewError(message, view).withSpecLocation(spec, [
            "aspectRatio",
        ]);
    };

    if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) {
        fail("aspectRatio must be a positive, finite number.");
    }
    if (!(view instanceof UnitView || view instanceof LayerView)) {
        fail("Set aspectRatio on a unit, layer, or multiscale plot.");
    }
    if (spec.width == null || spec.height !== undefined) {
        fail("aspectRatio requires an explicit width and an omitted height.");
    }
    if (
        spec.viewportWidth != null ||
        !layoutParent
            ?.getLayoutAncestors()
            .every(
                (view) =>
                    view instanceof ConcatView &&
                    view.spec.viewportWidth == null
            )
    ) {
        fail(
            "aspectRatio requires a plot nested only in concatenations, without viewportWidth on the plot or its ancestors."
        );
    }
}

/**
 * @param {string} name
 * @param {View} view Start searching from this view, then search within its parent, etc.
 */
function findTemplate(name, view) {
    const template = view.spec?.templates?.[name];
    if (template) {
        // Ensure that the template is not altered
        return cloneWithSpecOrigin(template);
    }

    if (view.dataParent) {
        return findTemplate(name, view.dataParent);
    } else {
        throw new Error(
            `Cannot find template "${name}" in current view or its ancestors!`
        );
    }
}

/**
 * @param {ViewSpec} importedSpec
 * @param {import("../spec/view.js").ImportSpec} importSpec
 * @param {ViewSpec} [local] Original track inside a rotation boundary.
 */
function applyParamsToImportedSpec(
    importedSpec,
    importSpec,
    local = importedSpec
) {
    if (importSpec.name != null) {
        importedSpec.name = importSpec.name;
    }

    if (importSpec.visible != null) {
        importedSpec.visible = importSpec.visible;
    }

    if (importSpec.zindex != null) {
        importedSpec.zindex = importSpec.zindex;
    }

    const params = isArray(importSpec.params)
        ? importSpec.params
        : isObject(importSpec.params)
          ? Object.entries(importSpec.params).map(([name, value]) => ({
                name,
                value,
            }))
          : [];

    if (!params.length) {
        return;
    }

    // Existing parameters belong to the imported scope. New controls use
    // displayed coordinates on the outer plot.
    for (const param of params) {
        const index =
            local.params?.findIndex((p) => p.name === param.name) ?? -1;
        if (index >= 0) local.params[index] = param;
        else (importedSpec.params ??= []).push(param);
    }
}

export {
    isConcatSpec,
    isFacetSpec,
    isHConcatSpec,
    isImportSpec,
    isLayerSpec,
    isUnitSpec,
    isVConcatSpec,
} from "./viewSpecGuards.js";

/**
 *
 * @param {object} spec
 */
function isSampleSpec(spec) {
    return (
        "samples" in spec &&
        isObject(spec.samples) &&
        "spec" in spec &&
        isObject(spec.spec)
    );
}
