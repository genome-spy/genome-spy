import ColumnarReadout from "../data/columnarReadout.js";
import {
    areDataDependenciesReady,
    getLazyBranch,
    isLazyBranchReady,
    isLazySource,
    iterateViewDataDependencies,
} from "../data/dataReadiness.js";
import UrlSource from "../data/sources/urlSource.js";
import { isUnitSpec } from "./viewSpecGuards.js";

/**
 * @typedef {import("../view/view.js").default} View
 * @typedef {import("../data/sources/dataSource.js").default} DataSource
 * @typedef {import("../data/dataReadout.js").DataReadout} DataReadout
 * @typedef {import("../data/dataReadiness.js").LazyBranch} LazyBranch
 * @typedef {import("../data/dataReadiness.js").DataReadinessRequest} DataReadinessRequest
 * @typedef {import("../data/dataReadiness.js").ViewportDataSource} ViewportDataSource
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
        .filter((view) => isUnitSpec(view.spec) && shouldConsiderView(view));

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
 * Checks publication and domain coverage for outputs with lazy sources or worker inputs.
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
        if (isUnitSpec(view.spec) && shouldConsiderView(view)) views.push(view);
    });
    for (const view of views) {
        const readout = view.getDataReadout();
        if (!readout) continue;
        const branch = getLazyBranch(view, readout);
        if (branch) yield branch;
    }
}

/**
 * Waits for outputs with lazy sources or worker inputs to satisfy the readiness request.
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
            context.removeBroadcastListener("framePresented", checkReady);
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
                unregisters.add(readout.observeOutcome(checkReady));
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

        // A timed fade can hide a pending layer without another data event.
        context.addBroadcastListener("framePresented", checkReady);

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
