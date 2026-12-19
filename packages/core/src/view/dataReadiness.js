import ColumnarReadout from "../data/columnarReadout.js";
import {
    areDataDependenciesReady,
    iterateViewDataDependencies,
} from "../data/dataReadiness.js";
import UrlSource from "../data/sources/urlSource.js";
import UnitView from "./unitView.js";

/**
 * @typedef {import("../view/view.js").default} View
 * @typedef {import("../data/sources/dataSource.js").default} DataSource
 * @typedef {import("../data/dataReadout.js").DataReadout} DataReadout
 * @typedef {{readout: DataReadout, nodes: DataSource[]}} LazyBranch
 * @typedef {import("../data/sources/lazy/singleAxisLazySource.js").DataReadinessRequest} DataReadinessRequest
 * @typedef {DataSource & {
 *     isViewportReady: (request?: DataReadinessRequest) => boolean,
 *     ensureViewportData: (request?: DataReadinessRequest) => void
 * }} ViewportDataSource
 */

/**
 * Builds a readiness request for the provided channels.
 *
 * @param {View} view
 * @param {import("../spec/channel.js").PrimaryPositionalChannel[]} channels
 * @returns {DataReadinessRequest | undefined}
 */
export function buildReadinessRequest(view, channels) {
    /** @type {DataReadinessRequest} */
    const request = {};

    for (const channel of channels) {
        const resolution = view.getScaleResolution(channel);
        if (!resolution) {
            continue;
        }
        request[channel] = Array.from(resolution.getDomain());
    }

    return Object.keys(request).length ? request : undefined;
}

/**
 * Checks whether all data sources under the subtree report readiness.
 *
 * @param {View} subtreeRoot
 * @param {DataReadinessRequest} readinessRequest
 * @param {(view: View) => boolean} [viewFilter]
 * @returns {boolean}
 */
export function isSubtreeReady(subtreeRoot, readinessRequest, viewFilter) {
    const shouldConsiderView =
        viewFilter ??
        ((/** @type {View} */ view) => view.isConfiguredVisible());

    const unitViews = subtreeRoot
        .getDescendants()
        .filter((view) => view instanceof UnitView && shouldConsiderView(view));

    if (unitViews.length === 0) {
        return subtreeRoot.isDataInitialized();
    }

    for (const view of unitViews) {
        if (
            !view.getDataReadout()?.isPublicationReady() ||
            !areDataDependenciesReady(
                iterateViewDataDependencies(view),
                readinessRequest
            )
        ) {
            return false;
        }
    }

    return true;
}

/**
 * Checks publication and domain coverage for outputs with lazy dependencies.
 *
 * @param {View} subtreeRoot
 * @param {DataReadinessRequest | undefined} readinessRequest
 * @param {(view: View) => boolean} [viewFilter]
 * @returns {boolean}
 */
export function isSubtreeLazyReady(subtreeRoot, readinessRequest, viewFilter) {
    return iterateLazyBranches(subtreeRoot, viewFilter).every((branch) =>
        isLazyBranchReady(branch, readinessRequest)
    );
}

/** @param {DataSource} node @returns {node is ViewportDataSource} */
function isLazySource(node) {
    return "ensureViewportData" in node;
}

/**
 * @param {View} subtreeRoot
 * @param {(view: View) => boolean} [viewFilter]
 * @returns {Generator<LazyBranch>}
 */
function* iterateLazyBranches(subtreeRoot, viewFilter) {
    const shouldConsiderView = viewFilter ?? isEffectivelyVisible;
    /** @type {View[]} */
    const views = [];
    subtreeRoot.visit((view) => {
        if (view instanceof UnitView && shouldConsiderView(view))
            views.push(view);
    });
    for (const view of views) {
        const readout = view.getDataReadout();
        if (!readout) continue;
        const nodes = Array.from(iterateViewDataDependencies(view));
        if (nodes.some(isLazySource)) {
            yield { readout, nodes };
        }
    }
}

/**
 * @param {LazyBranch} branch
 * @param {DataReadinessRequest | undefined} readinessRequest
 */
function isLazyBranchReady({ readout, nodes }, readinessRequest) {
    return (
        readout.isPublicationReady() &&
        nodes.every((node) => node.isDataReady()) &&
        nodes.every(
            (node) =>
                !isLazySource(node) || node.isViewportReady(readinessRequest)
        )
    );
}

/**
 * Waits for outputs with lazy dependencies to satisfy the readiness request.
 *
 * @param {import("../types/viewContext.js").default} context
 * @param {View} subtreeRoot
 * @param {DataReadinessRequest | undefined} readinessRequest
 * @param {AbortSignal} [signal]
 * @param {(view: View) => boolean} [viewFilter]
 * @returns {Promise<void>}
 */
export function awaitSubtreeLazyReady(
    context,
    subtreeRoot,
    readinessRequest,
    signal,
    viewFilter
) {
    const shouldConsiderView = viewFilter ?? isEffectivelyVisible;

    return new Promise((resolve, reject) => {
        let settled = false;
        /** @type {Set<() => void>} */
        const unregisters = new Set();
        /** @type {Set<DataReadout>} */
        const observedReadouts = new Set();

        /** @type {(message: import("./view.js").BroadcastMessage) => void} */
        const broadcastListener = () => {
            attachReadouts();
            checkReady();
        };

        const cleanup = () => {
            for (const unregister of unregisters) {
                unregister();
            }
            unregisters.clear();
            context.removeBroadcastListener(
                "subtreeDataReady",
                broadcastListener
            );
            if (signal) {
                signal.removeEventListener("abort", abortHandler);
            }
        };

        const checkReady = () => {
            if (settled) return true;
            try {
                const branches = Array.from(
                    iterateLazyBranches(subtreeRoot, shouldConsiderView)
                );
                if (!areSubtreeSourcesSettled(context, branches)) return false;
                for (const { readout } of branches) {
                    if (readout instanceof ColumnarReadout && readout.failure)
                        throw readout.failure.error;
                }
                if (
                    !branches.every((branch) =>
                        isLazyBranchReady(branch, readinessRequest)
                    )
                )
                    return false;

                settled = true;
                cleanup();
                resolve();
            } catch (error) {
                settled = true;
                cleanup();
                reject(error);
            }
            return true;
        };

        const attachReadouts = () => {
            /** @param {DataReadout} readout */
            const observe = (readout) => {
                if (observedReadouts.has(readout)) return;
                observedReadouts.add(readout);
                unregisters.add(
                    readout instanceof ColumnarReadout
                        ? readout.observeOutcome(checkReady)
                        : readout.observe(checkReady)
                );
            };
            for (const { readout } of iterateLazyBranches(
                subtreeRoot,
                shouldConsiderView
            )) {
                observe(readout);
            }
        };

        const abortHandler = () => {
            settled = true;
            cleanup();
            reject(new Error("Lazy subtree readiness was aborted."));
        };

        context.addBroadcastListener("subtreeDataReady", broadcastListener);

        if (signal) {
            if (signal.aborted) {
                abortHandler();
                return;
            }
            signal.addEventListener("abort", abortHandler, { once: true });
        }

        try {
            attachReadouts();
            unregisters.add(
                context.dataFlow.loadingStatusRegistry.subscribe(checkReady, {
                    outcomesOnly: true,
                })
            );
            // Observation must not retry an already failed source.
            if (checkReady()) return;
            requestUnavailableLazyData(
                subtreeRoot,
                readinessRequest,
                shouldConsiderView
            );
            checkReady();
        } catch (error) {
            settled = true;
            cleanup();
            reject(error);
        }
    });
}

/**
 * Collector notifications can precede transaction-end processing. Check every
 * relevant source, including eager inputs, so loading cannot mask a failure.
 *
 * @param {import("../types/viewContext.js").default} context
 * @param {LazyBranch[]} branches
 */
function areSubtreeSourcesSettled(context, branches) {
    let loading = false;
    for (const source of branches.values().flatMap(({ nodes }) => nodes)) {
        const entry = context.dataFlow.loadingStatusRegistry.getSource(source);
        // A diagnostic attributed to a URL can describe just one of its
        // downstream endpoints. Inspect each observed publication separately.
        if (entry?.status === "error") {
            if (
                source instanceof UrlSource &&
                source.hasDownstreamProcessingError
            )
                continue;
            throw new Error(
                `Data loading failed at "${entry.viewPath}": ${entry.message ?? entry.sourceId}`
            );
        }
        loading ||= entry?.status === "loading";
    }
    return !loading;
}

/**
 * @param {View} subtreeRoot
 * @param {(view: View) => boolean} [viewFilter]
 * @returns {Set<ViewportDataSource>}
 */
function collectLazyDataSources(subtreeRoot, viewFilter) {
    /** @type {Set<ViewportDataSource>} */
    const dataSources = new Set();
    for (const { nodes } of iterateLazyBranches(subtreeRoot, viewFilter)) {
        for (const node of nodes) {
            if (isLazySource(node)) {
                dataSources.add(node);
            }
        }
    }
    return dataSources;
}

/**
 * Returns whether a view contributes visible pixels to the current render.
 *
 * @param {View} view
 * @returns {boolean}
 */
export function isEffectivelyVisible(view) {
    return view.isVisible() && view.getEffectiveOpacity() > 0;
}

/**
 * @param {View} subtreeRoot
 * @param {DataReadinessRequest | undefined} readinessRequest
 * @param {(view: View) => boolean} viewFilter
 */
function requestUnavailableLazyData(subtreeRoot, readinessRequest, viewFilter) {
    for (const dataSource of collectLazyDataSources(subtreeRoot, viewFilter)) {
        dataSource.ensureViewportData(readinessRequest);
    }
}
