import { isIntervalSelection } from "../../selection/selection.js";
import { annotateSpecError } from "../../utils/specError.js";
import IntervalUrlSource from "../sources/lazy/intervalUrlSource.js";
import { placeWorker } from "./tableClient.js";

/** @typedef {import("../../view/view.js").default} View */
/** @typedef {import("../columnarViewBinding.js").BoundView} BoundView */
/** @typedef {import("../columnar/graph.js").Graph} Graph */
/** @typedef {import("./region.js").Spec} Spec */
/** @typedef {import("../sources/dataSource.js").default & {windowReader:import("./readerRunner.js").Reader}} DataSourceWithReader */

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
        case "flattenCigar":
        case "flattenSequence":
        case "formula":
        case "identifier":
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
 * Place just the newly bound batch. A worker's installed recipe is fixed.
 * Newly attached consumers can read an exported relation or start another
 * worker, but cannot append steps to a running worker.
 * @param {import("../columnarViewBinding.js").default} binding
 * @param {Graph} graph
 * @param {BoundView[]} bound
 * @param {ReadonlyMap<symbol, { spec?: Spec }>} origins
 */
export function placeViewWorkers(binding, graph, bound, origins) {
    const { dataflowWorkerFactory: workerFactory, reportError } =
        binding.root.context;
    /** @type {Map<View, {members:Set<symbol>, publications:Set<symbol>, source?:DataSourceWithReader, sourceHandle?: symbol}>} */
    const regions = new Map();
    for (const { view, worker, dataSource, sources } of bound) {
        if (worker !== view) continue;
        // Discover the capability without importing optional source registrations.
        const source =
            dataSource instanceof IntervalUrlSource &&
            "windowReader" in dataSource
                ? /** @type {DataSourceWithReader} */ (dataSource)
                : undefined;
        if (source && (source.view !== view || source.shareKey != null))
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

    for (const [owner, region] of regions) {
        try {
            if (!workerFactory)
                throw new Error(
                    "Provide dataflowWorkerFactory or use the prebuilt ES browser bundle."
                );
            placeWorker(binding, region, {
                owner,
                workerFactory,
                report:
                    reportError ??
                    ((error) => {
                        throw error;
                    }),
            });
        } catch (error) {
            throw annotateSpecError(
                new Error(
                    `Cannot place worker at ${owner.getPathString()}. ${error.message}`,
                    { cause: error }
                ),
                owner.paramRuntime.getSpecLocation(owner.spec, ["execution"])
            );
        }
    }
}
