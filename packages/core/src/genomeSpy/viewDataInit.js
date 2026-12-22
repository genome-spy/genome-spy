import { initializeColumnarViewData } from "../data/columnarViewBinding.js";
import {
    getInitializationDependencies,
    getPendingInitialization,
    initializeBatch,
} from "./viewDataVisibility.js";

export {
    applyVisibilityUpdate,
    getInitializationDependencies,
    getPendingInitialization,
    initializeWithVisibility,
    refreshVisibility,
} from "./viewDataVisibility.js";

/** @typedef {import("../view/view.js").default} View */

/**
 * Initializes previously skipped visible views. Mutations can restrict
 * initialization to candidate views and required producers.
 *
 * @param {View} viewRoot
 * @param {Iterable<View>} [candidateViews]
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
