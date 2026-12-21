import { bindNavigation } from "../scales/mappedNavigation.js";
import { getEncoderAccessors } from "../encoder/encoder.js";
import { isScaleAccessor } from "../encoder/accessor.js";
import UnitView from "../view/unitView.js";
import { validateTriangleProjection } from "../view/triangleProjection.js";

/** @type {WeakMap<import("./sources/dataSource.js").default, Promise<void>>} */
const inFlightLoads = new WeakMap();
/** Deduplicate an overlapping load of the same source.
 * @param {import("./sources/dataSource.js").default} dataSource
 * @returns {Promise<void>}
 */
export function loadDataSourceOnce(dataSource) {
    const existing = inFlightLoads.get(dataSource);
    if (existing) return existing;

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
 * @param {import("./sources/dataSource.js").default} source
 */
export async function readDataSourceRows(source) {
    /** @type {import("./sources/sourcePublication.js").SourcePublication | undefined} */
    let publication;
    const disconnect = source.connectPublication(
        (next) => (publication = next),
        { acceptColumns: false }
    );
    try {
        source.initializeOnce();
        await loadDataSourceOnce(source);
        if (source.disposed)
            throw new DOMException(
                "The data source was disposed.",
                "AbortError"
            );
        if (publication?.status === "failed") throw publication.error;
        if (publication?.status !== "ready")
            throw new Error("The source did not publish data.");
        return publication.files.flatMap((file) => {
            if (!("chunks" in file))
                throw new Error("Expected rows from the eager source.");
            return file.chunks.flat();
        });
    } finally {
        disconnect();
    }
}

/**
 * Initialize Core consumers after all view data endpoints have been bound.
 * @param {import("../view/view.js").default[]} viewsToInitialize
 * @param {import("../scales/domainInputs.js").RequestDomains} [requestDomains]
 */
export function initializeBoundViews(viewsToInitialize, requestDomains) {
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
        validateTriangleProjection(view);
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
                .filter(
                    (accessor) => !view.neighborScales.has(accessor.channel)
                )
                .map((accessor) =>
                    view.getScaleResolution(accessor.scaleChannel)
                )
        )
    );
    for (const resolution of resolutions)
        resolution.bindDomainInputs(undefined, requestDomains);

    for (const unit of unitViews) bindNavigation(unit);
    return unitViews;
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
