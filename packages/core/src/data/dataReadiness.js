/**
 * @typedef {import("./sources/dataSource.js").default} DataSource
 * @typedef {import("./dataReadout.js").DataReadout} DataReadout
 * @typedef {{readout: DataReadout, nodes: DataSource[]}} LazyBranch
 * @typedef {import("./sources/lazy/singleAxisLazySource.js").DataReadinessRequest} DataReadinessRequest
 * @typedef {DataSource & {
 *     isViewportReady: (request?: DataReadinessRequest) => boolean,
 *     ensureViewportData: (request?: DataReadinessRequest) => void
 * }} ViewportDataSource
 */

/** @param {import("../view/view.js").default} view */
export function* iterateViewDataDependencies(view) {
    if (view.context.columnarBinding)
        yield* view.context.columnarBinding.sourceDependencies(view);
}

/**
 * Initial publication and viewport coverage are distinct. Omitting a request
 * checks publication only.
 * @param {Iterable<DataSource>} nodes
 * @param {DataReadinessRequest} [request]
 */
export function areDataDependenciesReady(nodes, request) {
    for (const node of nodes) {
        if (!node.isDataReady()) {
            return false;
        }
        if (request && "isDataReadyForDomain" in node) {
            const source =
                /** @type {import("./sources/lazy/singleAxisLazySource.js").DataReadinessCheckable} */ (
                    node
                );
            if (!source.isDataReadyForDomain(request)) {
                return false;
            }
        }
    }
    return true;
}

/** @param {DataSource} node @returns {node is ViewportDataSource} */
export function isLazySource(node) {
    return "ensureViewportData" in node;
}

/**
 * Only lazy sources and deferred worker inputs can delay a lazy-data wait.
 * Include side inputs even when the primary source is eager.
 *
 * @param {import("../view/view.js").default} view
 * @param {DataReadout} readout
 * @returns {LazyBranch | undefined}
 */
export function getLazyBranch(view, readout) {
    const nodes = Array.from(iterateViewDataDependencies(view));
    if (
        nodes.some(isLazySource) ||
        ("hasDeferredInput" in readout && readout.hasDeferredInput)
    ) {
        return { readout, nodes };
    }
}

/**
 * @param {LazyBranch} branch
 * @param {DataReadinessRequest | undefined} readinessRequest
 */
export function isLazyBranchReady({ readout, nodes }, readinessRequest) {
    return (
        readout.isPublicationReady() &&
        nodes.every((node) => node.isDataReady()) &&
        nodes.every(
            (node) =>
                !isLazySource(node) || node.isViewportReady(readinessRequest)
        )
    );
}
