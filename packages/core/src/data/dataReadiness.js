/** @typedef {import("./flowNode.js").default} FlowNode */

/** @param {FlowNode} output @returns {Generator<FlowNode>} */
export function* iterateDataDependencies(output) {
    for (let node = output; node; node = node.parent) yield node;
}

/** @param {import("../view/view.js").default} view */
export function* iterateViewDataDependencies(view) {
    if (view.context.columnarBinding)
        yield* view.context.columnarBinding.sourceDependencies(view);
}

/**
 * Initial publication and current viewport coverage are distinct: omitting a
 * request checks publication only. Lazy sources retain their coverage policy.
 *
 * @param {FlowNode} output
 * @param {import("./sources/lazy/singleAxisLazySource.js").DataReadinessRequest} [request]
 */
export function isDataReady(output, request) {
    return areDataDependenciesReady(iterateDataDependencies(output), request);
}

/**
 * @param {Iterable<FlowNode>} nodes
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
