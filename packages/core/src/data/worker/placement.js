import { isIntervalSelection } from "../../selection/selection.js";
import { annotateSpecError } from "../../utils/specError.js";
import IntervalUrlSource from "../sources/lazy/intervalUrlSource.js";
import { createRegion } from "../columnar/deferredRegion.js";
import UrlSource from "../sources/urlSource.js";
import { createTableClient } from "./tableClient.js";

/** @typedef {import("../../view/view.js").default} View */
/** @typedef {import("../columnarViewBinding.js").BoundView} BoundView */
/** @typedef {import("../columnar/graph.js").Graph} Graph */
/** @typedef {import("./region.js").Spec} Spec */
/** @typedef {import("../sources/dataSource.js").default & {windowReader:import("./readerRunner.js").Reader}} DataSourceWithReader */
/** @typedef {DataSourceWithReader | UrlSource | import("../sources/sequenceSource.js").default} ReaderSource */

/** Validate the worker's operator subset before any requests can start.
 * @param {View} view
 * @param {Spec} spec
 */
function checkTransform(view, spec) {
    switch (spec.type) {
        case "branch":
            for (const step of spec.transform) checkTransform(view, step);
            return;
        case "aggregate":
        case "alignmentMismatches":
        case "bin":
        case "collect":
        case "coverage":
        case "flatten":
        case "flattenCigar":
        case "flattenSequence":
        case "formula":
        case "lookup":
        case "pileup":
        case "project":
        case "publish":
        case "stack":
        case "window":
            return;
        case "filter":
            if (
                "expr" in spec ||
                isIntervalSelection(view.paramRuntime.findValue(spec.param))
            )
                return;
            break;
    }
    throw annotateSpecError(
        new Error(
            `Unsupported worker transform "${spec.type}" on ${view.getPathString()}.`
        ),
        view.paramRuntime.getSpecLocation(spec, [])
    );
}

/**
 * Discover all fixed regions before installing any of them.
 * @param {Graph} graph
 * @param {BoundView[]} bound
 * @param {import("./region.js").Origins} origins
 */
function collectRegions(graph, bound, origins) {
    /** @type {Map<View, {members:Set<symbol>, publications:Set<symbol>, source?:ReaderSource, sourceHandle?: symbol}>} */
    const regions = new Map();
    for (const { view, worker, dataSource, sources } of bound) {
        if (worker !== view) continue;
        // Discover the capability without importing optional source registrations.
        const source =
            dataSource &&
            ("windowReader" in dataSource || "workerLoad" in dataSource)
                ? /** @type {ReaderSource} */ (dataSource)
                : undefined;
        if (
            source &&
            (source.view !== view ||
                (!(source instanceof UrlSource) && source.shareKey != null))
        )
            throw new Error("A worker reader requires an unshared source.");
        if (!source && !view.spec.transform?.length)
            throw new Error(
                "Worker view " +
                    view.getPathString() +
                    " needs an authored transform or a worker-capable source."
            );
        regions.set(view, {
            members: new Set(),
            publications: new Set(),
            source,
            sourceHandle:
                source &&
                sources.values().find((entry) => entry.source === source)
                    .handle,
        });
    }
    for (const { view, worker, handles } of bound) {
        if (!worker) continue;
        const transforms = view.spec.transform ?? [];
        if (!transforms.length) continue;
        const region = regions.get(worker);
        if (!region)
            throw new Error(
                `Cannot extend an installed worker at ${view.getPathString()}. Choose explicit main or worker execution.`
            );
        for (const spec of transforms) checkTransform(view, spec);
        for (const handle of handles) {
            const spec = origins.get(handle)?.spec;
            // Generated locus conversion also carries a diagnostic spec.
            if (!spec || spec.type === "linearizeGenomicCoordinate") continue;
            const operator = graph.getOperator(handle);
            if (operator.parameters?.some((name) => name.startsWith("\0scale")))
                throw new Error(
                    "Worker expressions cannot read live scales on " +
                        view.getPathString()
                );
            region.members.add(handle);
            if (spec.type === "publish") region.publications.add(handle);
        }
    }

    return regions;
}

/** Per-binding state allocated on the first worker placement. */
export class WorkerBindings {
    /** @type {Map<symbol, {dispatch: (job: import("../columnar/deferredWork.js").Dispatch) => void, onError: (error: unknown) => void, source?: IntervalUrlSource<any,any>}>} */
    callbacks = new Map();

    /** URL inputs per region. A signal is present until the load is consumed.
     * @type {Map<symbol, Map<symbol, AbortSignal | undefined>>} */
    #loads = new Map();

    /**
     * @param {Graph} graph
     * @param {(handle:symbol) => import("../sources/dataSource.js").default | undefined} sourceForHandle
     * @param {(output:symbol, reply:import("../columnar/deferredWork.js").Completion) => void} complete
     */
    constructor(graph, sourceForHandle, complete) {
        this.graph = graph;
        this.sourceForHandle = sourceForHandle;
        this.complete = complete;
    }

    /**
     * Place just the newly bound batch. A worker's installed recipe is fixed.
     * Newly attached consumers can read an exported relation or start another
     * worker, but cannot append steps to a running worker.
     * @param {View["context"]} context
     * @param {BoundView[]} bound
     * @param {import("./region.js").Origins} origins
     */
    place(context, bound, origins) {
        const { graph } = this;
        const { dataflowWorkerFactory: workerFactory, reportError } = context;
        const regions = collectRegions(graph, bound, origins);
        for (const [owner, region] of regions) {
            try {
                if (!workerFactory)
                    throw new Error(
                        "Provide dataflowWorkerFactory or use the prebuilt ES browser bundle."
                    );
                // Tile sources cache decoded misses on the host. A source-only
                // view can publish straight from that cache without a round trip.
                const plan =
                    region.source &&
                    "tileSource" in region.source &&
                    !region.members.size
                        ? undefined
                        : graph.defer(region, createRegion);
                const report =
                    reportError ??
                    ((error) => {
                        throw error;
                    });
                const dispatch = createTableClient(plan, origins, {
                    source: region.source,
                    complete: (reply) => {
                        if (plan) this.complete(plan.output, reply);
                    },
                    owner,
                    workerFactory,
                    report,
                });

                if (!plan) continue;

                // A failure can originate at any step, even an unexported one.
                const callbacks = {
                    dispatch,
                    onError: report,
                    source:
                        region.source instanceof IntervalUrlSource
                            ? region.source
                            : undefined,
                };
                if (region.sourceHandle)
                    this.callbacks.set(region.sourceHandle, callbacks);
                for (const handle of region.members)
                    this.callbacks.set(handle, callbacks);

                /** @type {Map<symbol, AbortSignal | undefined>} */
                const urls = new Map();
                for (const handle of graph.sourceDependencies(plan.output))
                    if (this.sourceForHandle(handle) instanceof UrlSource)
                        urls.set(handle, undefined);
                if (urls.size) this.#loads.set(plan.output, urls);
            } catch (error) {
                throw annotateSpecError(
                    new Error(
                        `Cannot place worker at ${owner.getPathString()}. ${error.message}`,
                        { cause: error }
                    ),
                    owner.paramRuntime.getSpecLocation(owner.spec, [
                        "execution",
                    ])
                );
            }
        }
    }

    /** @param {Iterable<symbol>} handles */
    dispose(handles) {
        for (const handle of handles) {
            this.callbacks.delete(handle);
            this.#loads.delete(handle);
        }
    }

    /**
     * @param {Map<symbol, AbortSignal> | undefined} loads
     * @param {import("../columnar/graph.js").Settlement["work"]} work
     * @param {ReadonlyMap<symbol, import("../columnar/deferredWork.js").Completion> | undefined} completions
     */
    settlementLoads(loads, work, completions) {
        if (!this.#loads.size) return loads;

        if (loads) {
            for (const [handle, signal] of loads) {
                // Capture on arrival. A nested worker may not dispatch until a
                // provisional primary input settles several updates later.
                for (const inputs of this.#loads.values())
                    if (inputs.has(handle)) inputs.set(handle, signal);
            }
        }
        if (!work) return loads;

        for (const [output, job] of work) {
            if (job) continue;
            const inputs = this.#loads.get(output);
            if (!inputs) continue;
            const reply = completions?.get(output);
            for (const [handle, signal] of inputs) {
                if (!signal) continue;
                inputs.set(handle, undefined);
                if (!signal.aborted && !(reply && "fatal" in reply))
                    (loads ??= new Map()).set(handle, signal);
            }
        }
        return loads;
    }
}
