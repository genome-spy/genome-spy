import { getEncoderAccessors } from "../encoder/encoder.js";
import { isScaleAccessor } from "../encoder/accessor.js";
import UnitView from "../view/unitView.js";
import { buildDataFlow, collectSubtreeViews } from "../view/flowBuilder.js";
import { optimizeDataFlow } from "./flowOptimizer.js";
import DataSource from "./sources/dataSource.js";
import FlowNode from "./flowNode.js";
import { VISIT_SKIP } from "../view/view.js";

/** @type {WeakMap<import("./sources/dataSource.js").default, Promise<void>>} */
const inFlightLoads = new WeakMap();
/** @type {WeakMap<import("./sources/dataSource.js").default, Promise<void>>} */
const queuedReloads = new WeakMap();

/**
 * Deduplicate concurrent loads for shared sources without changing propagation.
 *
 * Data sources still propagate rows immediately during `load()`/`loadSynchronously`
 * and do not retain data. This helper only prevents overlapping `load()` calls
 * from running twice; collectors remain the sole in-memory cache. Once the load
 * promise settles, the source may be loaded again later as usual.
 *
 * @param {import("./sources/dataSource.js").default} dataSource
 * @param {{ queueReload?: boolean }} [options]
 * @returns {Promise<void>}
 */
export function loadDataSourceOnce(dataSource, options) {
    const existing = inFlightLoads.get(dataSource);
    if (existing) {
        if (!options?.queueReload) {
            return existing;
        }
        const queued = queuedReloads.get(dataSource);
        if (queued) {
            return queued;
        }
        const reload = existing
            .catch(
                /** @returns {void} */ () => {
                    // Nop: ensure a queued reload can proceed after a failure.
                }
            )
            .then(() => loadDataSourceOnce(dataSource))
            .finally(() => {
                queuedReloads.delete(dataSource);
            });
        queuedReloads.set(dataSource, reload);
        return reload;
    }

    const loadPromise = Promise.resolve()
        .then(() => {
            dataSource.activate();
            return dataSource.load();
        })
        .finally(() => {
            inFlightLoads.delete(dataSource);
        });

    inFlightLoads.set(dataSource, loadPromise);
    return loadPromise;
}

/**
 * Read one publication from an owner-local eager source without registering a
 * view dataflow branch. The caller owns source disposal.
 * @param {DataSource} source
 */
export async function readDataSourceRows(source) {
    const input = new (class extends FlowNode {
        /** @type {import("./flowNode.js").Datum[]} */
        rows = [];

        reset() {
            this.rows.length = 0;
        }

        /** @param {import("./flowNode.js").Datum} datum */
        handle(datum) {
            this.rows.push(datum);
        }
    })();
    source.addChild(input);
    try {
        source.initializeOnce();
        await loadDataSourceOnce(source);
        if (source.disposed)
            throw new DOMException(
                "The data source was disposed.",
                "AbortError"
            );
        if (!source.resultSuccessful)
            throw (
                source.resultError ??
                new Error("The source did not publish data.")
            );
        return input.rows;
    } finally {
        source.removeChild(input);
        input.dispose();
    }
}

/**
 * Synchronize flow handles after data flow optimization.
 *
 * @param {import("../view/view.js").default} root
 * @param {Map<import("./sources/dataSource.js").default, import("./sources/dataSource.js").default>} canonicalBySource
 */
export function syncFlowHandles(root, canonicalBySource) {
    for (const view of root.getDescendants()) {
        const handle = view.flowHandle;
        if (!handle) {
            continue;
        }

        const dataSource = handle.dataSource;
        if (dataSource) {
            handle.dataSource = canonicalBySource.get(dataSource) ?? dataSource;
        }
        if (handle.node instanceof DataSource) {
            handle.node = canonicalBySource.get(handle.node) ?? handle.node;
        }
        if (handle.terminals) {
            handle.terminals = new Set(
                Array.from(handle.terminals, (node) =>
                    node instanceof DataSource
                        ? (canonicalBySource.get(node) ?? node)
                        : node
                )
            );
        }
    }
}

/**
 * Finds the data source at the root of a flow-node branch.
 *
 * @param {import("./flowNode.js").default | undefined} node
 * @returns {DataSource | undefined}
 */
export function findAncestorDataSource(node) {
    while (node && !(node instanceof DataSource)) {
        node = node.parent;
    }
    return node instanceof DataSource ? node : undefined;
}

/**
 * Initializes data flow and mark wiring for a subtree without rebuilding the
 * entire view hierarchy. This is the primary entry point for dynamic view
 * insertion: build the subtree fully, call this, then attach the subtree to
 * the live hierarchy.
 *
 * What it does:
 * - builds/extends the dataflow graph for the subtree
 * - runs flow optimization and syncs flow handles to canonical data sources
 * - discovers the nearest data sources for views in the subtree
 * - initializes dataflow nodes (initialize) for those sources
 * - initializes mark encoders for unit views
 * - wires collector observers so marks update semantic data on arrival
 *
 * How to use it:
 * - call after the subtree is fully constructed (post-order build)
 * - do not attach the subtree to the live hierarchy until after this call
 * - dispose the old subtree before replacing it to prevent observer leaks
 * - reconfigure scales for the subtree when data loads complete
 *
 * Considerations:
 * - this does not trigger data loading; callers decide when to load
 * - data sources are derived by walking to the nearest ancestor source; nested
 *   sources should be treated as boundaries (do not walk past them)
 * - loadViewSubtreeData emits a subtree-scoped "subtreeDataReady" broadcast
 *
 * TODO:
 * - promote in-flight load caching to a persistent load-state per source
 * - replace global dataLoaded usage with subtree-scoped readiness
 * - integrate with async font readiness for text marks
 * - unify observer wiring via a disposable registry across view types
 *
 * @param {import("../view/view.js").default} subtreeRoot
 * @param {import("./dataFlow.js").default} flow
 * @param {(view: import("../view/view.js").default) => boolean} [viewFilter]
 * @param {(view: import("../view/view.js").default) => boolean} [viewInitializationPredicate]
 * @returns {{
 *     dataFlow: import("./dataFlow.js").default,
 *     unitViews: UnitView[],
 *     dataSources: Set<import("./sources/dataSource.js").default>
 * }}
 */
export function initializeViewSubtree(
    subtreeRoot,
    flow,
    viewFilter,
    viewInitializationPredicate
) {
    if (subtreeRoot.context.columnarBinding) {
        throw new Error(
            "Columnar subtree initialization must use its graph binding."
        );
    }
    const shouldInitializeView = viewInitializationPredicate ?? (() => true);
    const subtreeViews = collectSubtreeViews(subtreeRoot, viewFilter);
    const viewsToInitialize = subtreeViews.filter(shouldInitializeView);
    if (viewsToInitialize.length === 0) {
        return {
            dataFlow: flow,
            unitViews: [],
            dataSources: new Set(),
        };
    }

    const viewsToInitializeSet = new Set(viewsToInitialize);
    for (const view of viewsToInitialize) {
        view._setDataInitializationState("pending");
    }

    let dataFlow;
    try {
        dataFlow = buildDataFlow(subtreeRoot, flow, viewFilter, (view) =>
            viewsToInitializeSet.has(view)
        );
        const canonicalBySource = optimizeDataFlow(dataFlow);
        syncFlowHandles(subtreeRoot, canonicalBySource);
    } catch (error) {
        for (const view of viewsToInitialize) {
            view._setDataInitializationState("none");
        }
        throw error;
    }

    const dataSources = collectViewSubtreeDataSources(viewsToInitialize);

    // Initialize flow nodes for the sources that belong to this subtree.
    for (const dataSource of dataSources) {
        dataSource.visit((node) => node.initializeOnce());
    }

    const unitViews = initializeBoundViews(viewsToInitialize);
    return { dataFlow, unitViews, dataSources };
}

/**
 * Initialize Core consumers after all view data endpoints have been bound.
 * @param {import("../view/view.js").default[]} viewsToInitialize
 */
export function initializeBoundViews(viewsToInitialize) {
    /** @type {UnitView[]} */
    const unitViews = viewsToInitialize.filter(
        (view) => view instanceof UnitView
    );

    for (const view of viewsToInitialize) {
        for (const [name, param] of view.paramRuntime.paramConfigs) {
            if ("select" in param) {
                view.paramRuntime.findSelectionCapability(name);
            }
        }
    }

    for (const view of unitViews) {
        const mark = view.mark;
        mark.initializeEncoders();

        // Wire collector completion to semantic mark data updates.
        const observer = () => {
            mark.initializeData(); // does faceting
            view.context.animator.requestRender();
        };
        view.registerDisposer(view.getDataReadout().observe(observer));
    }

    for (const view of viewsToInitialize) {
        view._setDataInitializationState("ready");
    }

    // Shared resolutions bind once after every participating encoder is installed.
    const resolutions = new Set(
        unitViews.flatMap((view) =>
            Object.values(view.mark.encoders)
                .flatMap(getEncoderAccessors)
                .filter(isScaleAccessor)
                .map((accessor) =>
                    view.getScaleResolution(accessor.scaleChannel)
                )
        )
    );
    for (const resolution of resolutions) resolution.bindDomainInputs();

    return unitViews;
}

/**
 * Collects data sources needed to initialize all views in the subtree.
 * This includes sources that are overridden deeper in the hierarchy.
 *
 * @param {import("../view/view.js").default | import("../view/view.js").default[]} subtreeRoot
 * @param {(view: import("../view/view.js").default) => boolean} [viewFilter]
 * @returns {Set<import("./sources/dataSource.js").default>}
 */
export function collectViewSubtreeDataSources(subtreeRoot, viewFilter) {
    const subtreeViews = Array.isArray(subtreeRoot)
        ? subtreeRoot
        : collectSubtreeViews(subtreeRoot, viewFilter);
    /** @type {Set<import("./sources/dataSource.js").default>} */
    const dataSources = new Set();
    for (const view of subtreeViews) {
        if (viewFilter && !viewFilter(view)) {
            continue;
        }
        // A derived primary input may attach to a different flow than its data parent.
        const source = findAncestorDataSource(view.flowHandle?.node);
        if (source) dataSources.add(source);
        addAuxiliaryDataSources(view, dataSources);
        addTerminalDataSources(view, dataSources);
    }
    return dataSources;
}

/**
 * Collects the nearest data sources under a subtree root.
 * These sources define data-ready boundaries for subtree-level loading.
 *
 * @param {import("../view/view.js").default} subtreeRoot
 * @param {(view: import("../view/view.js").default) => boolean} [viewFilter]
 * @returns {Set<import("./sources/dataSource.js").default>}
 */
export function collectNearestViewSubtreeDataSources(subtreeRoot, viewFilter) {
    const views = collectSubtreeViews(subtreeRoot, viewFilter);
    /** @type {Set<import("./sources/dataSource.js").default>} */
    const dataSources = new Set();
    addSubtreeAuxiliaryDataSources(views, dataSources);
    for (const view of views) {
        addTerminalDataSources(view, dataSources);
    }
    subtreeRoot.visit((view) => {
        if (viewFilter && !viewFilter(view)) {
            return VISIT_SKIP;
        }
        if (view.flowHandle?.dataSource) {
            dataSources.add(view.flowHandle.dataSource);
            return VISIT_SKIP;
        }
    });
    return dataSources;
}

/**
 * @param {import("../view/view.js").default[]} views
 * @param {Set<DataSource>} dataSources
 */
function addSubtreeAuxiliaryDataSources(views, dataSources) {
    for (const view of views) {
        addAuxiliaryDataSources(view, dataSources);
    }
}

/**
 * @param {import("../view/view.js").default} view
 * @param {Set<DataSource>} dataSources
 */
function addAuxiliaryDataSources(view, dataSources) {
    for (const collector of view.flowHandle?.auxiliaryCollectors ?? []) {
        const dataSource = findAncestorDataSource(collector);
        if (dataSource) {
            dataSources.add(dataSource);
        }
    }
}

/** @param {import("../view/view.js").default} view @param {Set<DataSource>} sources */
function addTerminalDataSources(view, sources) {
    for (const terminal of view.flowHandle?.terminals ?? []) {
        const source = findAncestorDataSource(terminal);
        if (source) sources.add(source);
    }
}

/**
 * Loads the nearest data sources for a subtree.
 * Use the returned promise as a subtree-level "data ready" signal.
 *
 * @param {import("../view/view.js").default} subtreeRoot
 * @param {Set<import("./sources/dataSource.js").default>} [dataSources]
 * @param {(view: import("../view/view.js").default) => boolean} [viewFilter]
 * @param {{ queueReload?: boolean }} [loadOptions]
 * @returns {Promise<void[]>}
 */
export function loadViewSubtreeData(
    subtreeRoot,
    dataSources,
    viewFilter,
    loadOptions
) {
    if (!dataSources) {
        dataSources = collectNearestViewSubtreeDataSources(
            subtreeRoot,
            viewFilter
        );
    }
    const auxiliaryDataSources = new Set();
    addSubtreeAuxiliaryDataSources(
        collectSubtreeViews(subtreeRoot, viewFilter),
        auxiliaryDataSources
    );
    /** @type {DataSource[]} */
    const auxiliaryDataSourcesToLoad = [];
    /** @type {DataSource[]} */
    const primaryDataSources = [];
    for (const dataSource of dataSources) {
        if (auxiliaryDataSources.has(dataSource)) {
            auxiliaryDataSourcesToLoad.push(dataSource);
        } else {
            primaryDataSources.push(dataSource);
        }
    }

    return Promise.all(
        auxiliaryDataSourcesToLoad.map((dataSource) =>
            loadDataSourceOnce(dataSource, loadOptions)
        )
    )
        .then((lookupResults) =>
            Promise.all(
                primaryDataSources.map((dataSource) =>
                    loadDataSourceOnce(dataSource, loadOptions)
                )
            ).then((primaryResults) => lookupResults.concat(primaryResults))
        )
        .then((results) => {
            broadcastSubtreeDataReady(subtreeRoot);
            return results;
        });
}

/**
 * Broadcasts a subtree-scoped data-ready event to views within the subtree.
 *
 * @param {import("../view/view.js").default} subtreeRoot
 */
export function broadcastSubtreeDataReady(subtreeRoot) {
    /** @type {import("../view/view.js").BroadcastMessage} */
    const message = {
        type: /** @type {import("../genomeSpy.js").BroadcastEventType} */ (
            "subtreeDataReady"
        ),
        payload: { subtreeRoot },
    };
    subtreeRoot.visit((view) => view.handleBroadcast(message));
}
