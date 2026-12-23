import { rangeIndexRequest } from "../../rendering/xIndex/markXIndex.js";
import { isIntervalSelection } from "../../selection/selection.js";
import { annotateSpecError } from "../../utils/specError.js";
import IntervalUrlSource from "../sources/lazy/intervalUrlSource.js";
import { createRegion } from "../columnar/deferredRegion.js";
import UrlSource from "../sources/urlSource.js";
import { fieldDomain, findFieldDomain } from "../fieldDomain.js";
import { unitFieldRequirements } from "./fieldRequirements.js";
import { createTableClient } from "./tableClient.js";

/** @typedef {import("../../view/view.js").default} View */
/** @typedef {import("../columnarViewBinding.js").BoundView} BoundView */
/** @typedef {import("../columnar/graph.js").Graph} Graph */
/** @typedef {import("./region.js").Spec} Spec */
/** @typedef {import("./region.js").OutputRequest} OutputRequest */
/** @typedef {import("../sources/dataSource.js").default & {windowReader:import("./readerRunner.js").Reader, useLocalReader?:boolean}} DataSourceWithReader */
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
    /** @type {Map<View, {owner:BoundView, members:Set<symbol>, generated:Map<symbol, BoundView>, publications:Set<symbol>, source?:ReaderSource, sourceHandle?: symbol}>} */
    const regions = new Map();
    for (const owner of bound) {
        const { view, worker, dataSource, sources } = owner;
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
            owner,
            members: new Set(),
            generated: new Map(),
            publications: new Set(),
            source,
            sourceHandle:
                source &&
                sources.values().find((entry) => entry.source === source)
                    .handle,
        });
    }
    for (const owner of bound) {
        const { view, worker, handles } = owner;
        if (!worker) continue;
        const transforms = view.spec.transform ?? [];
        const region = regions.get(worker);
        // A late reader can still run its generated tail on a local export.
        if (!region && !transforms.length) continue;
        if (!region)
            throw new Error(
                `Cannot extend an installed worker at ${view.getPathString()}. Choose explicit main or worker execution.`
            );
        for (const spec of transforms) checkTransform(view, spec);
        for (const handle of handles) {
            const origin = origins.get(handle);
            if (!origin?.spec) continue;
            if (origin.generated) {
                region.generated.set(handle, owner);
                continue;
            }
            const { spec } = origin;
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

    for (const region of regions.values()) {
        const { members, generated, source, sourceHandle } = region;
        // A lone filter on a host table returns only selection indices.
        if (!source && members.size === 1) {
            const handle = members.values().next().value;
            if (origins.get(handle).spec.type === "filter") {
                region.publications.add(handle);
                continue;
            }
        }

        // A custom URL reader or a viewport assembled from tiles can supply
        // a host table. Keep the zero-step dispatch shortcut in that case.
        if (
            !members.size &&
            (source instanceof UrlSource ||
                ("windowReader" in source &&
                    (!(source instanceof IntervalUrlSource) ||
                        source.useLocalReader)))
        )
            continue;

        for (const [handle, owner] of generated) {
            // Binding can visit a named consumer before its producer. Follow
            // the whole generated chain back to its original placement.
            const input = graph
                .primaryPath(handle)
                .find((h) => !generated.has(h));
            if (input !== sourceHandle && !members.has(input)) continue;

            // Late consumers can still request the previously exposed input.
            if (input !== sourceHandle) region.publications.add(input);
            members.add(handle);
            // The recipe is fixed. Removing an inherited leaf detaches its
            // collector while the worker keeps its installed operations.
            if (owner !== region.owner) {
                owner.handles.delete(handle);
                region.owner.handles.add(handle);
            }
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
     * @param {import("../columnar/index.js").IdentifierPool} identifierPool
     */
    place(context, bound, origins, identifierPool) {
        const { graph } = this;
        const { dataflowWorkerFactory: workerFactory, reportError } = context;
        const regions = collectRegions(graph, bound, origins);
        /** @type {Map<symbol, OutputRequest>} */
        const outputs = new Map();
        /** @type {Map<OutputRequest, {remaining:number, projection?:import("./region.js").Projection}>} */
        const terminal = new Map();
        for (const [owner, region] of regions) {
            try {
                if (!workerFactory)
                    throw new Error(
                        "Provide dataflowWorkerFactory or use the prebuilt ES browser bundle."
                    );
                const plan = graph.defer(region, createRegion);
                const report =
                    reportError ??
                    ((error) => {
                        throw error;
                    });
                const requests = plan.outputs.map((slot) => {
                    const handle = slot
                        ? plan.steps[slot - 1].handle
                        : region.sourceHandle;
                    /** @type {OutputRequest} */
                    const request = { domains: [] };
                    outputs.set(handle, request);
                    const remaining = plan.terminal.get(handle);
                    if (context.publicFieldPolicy && remaining)
                        terminal.set(request, { remaining });
                    return request;
                });
                const dispatch = createTableClient(plan, origins, {
                    requests,
                    source: region.source,
                    identifierPool,
                    complete: (reply) => this.complete(plan.output, reply),
                    owner,
                    workerFactory,
                    report,
                });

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

        // Only direct exports in this initialization batch can add requests.
        // The completion callback can retain this scope after a child detaches.
        /** @type {WeakMap<import("../dataReadout.js").DataReadout, OutputRequest>} */
        const byReadout = new WeakMap();
        for (const { relation, readout } of bound) {
            const output = outputs.get(relation);
            if (!output) continue;
            if (readout) byReadout.set(readout, output);
            // A container without a collector can still supply a later child.
            // Facet collectors are counted but never claimed by a unit.
            else terminal.delete(output);
        }
        /** @type {import("../../scales/domainInputs.js").RequestDomains} */
        const requestDomains = (readout, type, accessors) => {
            const fields = byReadout.get(readout)?.domains;
            if (!fields) return;
            for (const accessor of accessors) {
                const request = fieldDomain(type, accessor);
                if (request && !findFieldDomain(fields, request))
                    fields.push(request);
            }
        };

        /** @param {import("../../view/unitView.js").default[]} units */
        function requestUnitOutputs(units) {
            for (const unit of units) {
                const output = byReadout.get(unit.getDataReadout());
                if (!output) continue;
                // One index per export, but every reader contributes fields.
                output.index ??= rangeIndexRequest(unit.mark);

                const readers = terminal.get(output);
                if (!readers) continue;
                const projection = unitFieldRequirements(unit, output);
                if (projection === "*") {
                    terminal.delete(output);
                    continue;
                }
                if (readers.projection) {
                    readers.projection.named ||= projection.named;
                    for (const field of projection.fields)
                        readers.projection.fields.add(field);
                } else {
                    readers.projection = projection;
                }
                if (--readers.remaining === 0)
                    output.projection = readers.projection;
            }
        }
        return { requestDomains, requestUnitOutputs };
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
