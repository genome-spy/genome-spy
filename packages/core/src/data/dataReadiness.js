/** @typedef {import("./sources/dataSource.js").default} DataSource */

/** @param {import("../view/view.js").default} view */
export function* iterateViewDataDependencies(view) {
    if (view.context.columnarBinding)
        yield* view.context.columnarBinding.sourceDependencies(view);
}

/**
 * Initial publication and viewport coverage are distinct. Omitting a request
 * checks publication only.
 * @param {Iterable<DataSource>} nodes
 * @param {import("./sources/lazy/singleAxisLazySource.js").DataReadinessRequest} [request]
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
