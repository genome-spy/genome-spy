import { initializeColumnarViewData } from "../data/columnarViewBinding.js";
import { collectSubtreeViews } from "../view/flowBuilder.js";

/** @typedef {import("../view/view.js").default} View */

/** @type {WeakMap<View, Promise<void>>} */
const pendingInitializations = new WeakMap();

/** @param {View} view */
export function getPendingInitialization(view) {
    return pendingInitializations.get(view);
}

/** @param {Iterable<View>} views */
function prepareViewData(views) {
    const preparations = Array.from(views, (view) => view.prepareData()).filter(
        Boolean
    );
    if (preparations.length) return Promise.all(preparations);
}

/**
 * Track visibility changes during loading and activate newly required views
 * through the same initializer used by live mutations.
 * @param {View} viewRoot
 * @param {() => Promise<void>} initialize
 */
export async function initializeWithVisibility(viewRoot, initialize) {
    // During initial loading a parameter can change after we selected the sources.
    const context = viewRoot.context;
    let changed = false;
    context.requestVisibilityRefresh = () => {
        changed = true;
    };
    viewRoot.registerDisposer(() => {
        context.requestVisibilityRefresh = undefined;
    });

    const preparation = prepareViewData(
        getInitializationDependencies(viewRoot).required
    );
    if (preparation) await preparation;
    await initialize();
    while (changed && context.requestVisibilityRefresh) {
        changed = false;
        await refreshVisibility(viewRoot);
    }

    if (context.requestVisibilityRefresh) {
        context.requestVisibilityRefresh = (affected) => {
            if (affected) {
                changed = false;
                return refreshVisibility(viewRoot, affected);
            }
            if (changed) return;
            changed = true;
            queueMicrotask(() => {
                if (changed && context.requestVisibilityRefresh) {
                    changed = false;
                    void refreshVisibility(viewRoot).catch(context.reportError);
                }
            });
        };
    }
}

/**
 * Also awaits branches a previous refresh has wired but is still loading.
 * @param {View} root
 * @param {View} target
 * @param {() => void} write
 */
export async function applyVisibilityUpdate(root, target, write) {
    const { required: before } = getInitializationDependencies(root);
    write();
    const subtree = new Set(target.getDescendants());
    const { required: affected } = getInitializationDependencies(
        root,
        (view) => subtree.has(view) || !before.has(view)
    );
    await (root.context.requestVisibilityRefresh?.(affected) ||
        refreshVisibility(root, affected));
    await root.context.columnarBinding?.recheckRejectedViews(
        affected.difference(before)
    );
}

/**
 * A hide takes effect while an earlier first-show load may still be pending.
 * @param {View} root
 * @param {ReadonlySet<View>} [affected]
 */
export async function refreshVisibility(root, affected) {
    const context = root.context;
    root.visit((view) => {
        if (!view.isVisible()) {
            view.facetCoords.clear();
            view.layoutCoords = undefined;
        }
        for (const scale of Object.values(view.resolutions.scale))
            scale.refreshVisibility();
    });
    context.highlightView(null);
    if (context.layoutMotion) context.layoutMotion.requested = true;
    context.requestLayoutReflow();

    const { required } = getInitializationDependencies(root);
    const visible = (/** @type {View} */ view) => required.has(view);
    const reflowAfterLoading = () => {
        if (!context.requestVisibilityRefresh) return;
        context.requestLayoutReflow();
    };
    if (affected) {
        // Include existing inputs so the affected views can attach to them.
        initializeBatch(
            root,
            (view) =>
                visible(view) &&
                (affected.has(view) ||
                    view.getDataInitializationState() !== "none")
        );
        void initializeBatch(root, visible)
            ?.then(reflowAfterLoading)
            .catch(context.reportError);
        const pending = affected.values().map(getPendingInitialization);
        await Promise.all(new Set(pending));
    } else {
        await initializeBatch(root, visible);
    }
    reflowAfterLoading();
}

/**
 * Initializes previously skipped visible views. Mutations can restrict
 * initialization to candidate views and required producers.
 *
 * @param {import("../view/view.js").default} viewRoot
 * @param {Iterable<import("../view/view.js").default>} [candidateViews]
 */
export async function initializeVisibleViewData(viewRoot, candidateViews) {
    if (!viewRoot.context.columnarBinding) {
        await initializeColumnarViewData(viewRoot.getLayoutAncestors().at(-1));
        return;
    }
    const { required, producerPaths } = getInitializationDependencies(viewRoot);
    const visible = (/** @type {View} */ view) => required.has(view);
    const candidates =
        candidateViews && new Set([...candidateViews, ...producerPaths]);
    initializeBatch(viewRoot, visible, candidates);
    const pending = required
        .values()
        .filter((view) => !candidates || candidates.has(view))
        .map(getPendingInitialization);
    await Promise.all(new Set(pending));
}

/**
 * @param {View} viewRoot
 * @param {(view: View) => boolean} visibilityPredicate
 * @param {ReadonlySet<View>} [candidates]
 */
function initializeBatch(viewRoot, visibilityPredicate, candidates) {
    const views = collectSubtreeViews(viewRoot, visibilityPredicate);
    const viewsToInitialize = new Set(
        views
            .values()
            .filter(
                (view) =>
                    (!candidates || candidates.has(view)) &&
                    !pendingInitializations.has(view) &&
                    view.getDataInitializationState() === "none"
            )
    );

    if (!viewsToInitialize.size) return;

    const completion = load().finally(() => {
        for (const view of viewsToInitialize)
            pendingInitializations.delete(view);
    });
    for (const view of viewsToInitialize)
        pendingInitializations.set(view, completion);
    return completion;

    async function load() {
        const preparation = prepareViewData(viewsToInitialize);
        if (preparation) await preparation;
        return viewRoot.context.columnarBinding.initializeViews(
            viewRoot,
            viewsToInitialize
        );
    }
}

/**
 * Visible consumers keep their output producers active, including hidden trees.
 * Include traversal/data ancestry without initializing unrelated hidden siblings.
 * @param {View} root
 * @param {(view: View) => boolean} [selected]
 */
export function getInitializationDependencies(root, selected) {
    // A mutation may start this traversal below a hidden layout ancestor.
    const visible =
        root.layoutParent && !root.layoutParent.isVisible()
            ? []
            : collectSubtreeViews(root, (view) => view.isConfiguredVisible());
    const required = new Set(selected ? visible.filter(selected) : visible);
    const producerPaths = new Set();
    /** @param {import("../view/view.js").default | undefined} view */
    const include = (view) => {
        if (!view || producerPaths.has(view)) return;
        producerPaths.add(view);
        required.add(view);
        include(view.layoutParent);
        include(view.dataParent);
    };
    for (const view of root.getDescendants()) {
        if ("mapNavigation" in view.spec && view.spec.mapNavigation)
            include(view);
    }
    for (const view of required) {
        for (const output of view.paramRuntime.outputs)
            include(output.producerView);
    }
    return { required, producerPaths };
}
