import { Graph } from "../columnar/graph.js";
import { isSelfLookup } from "../transforms/auxiliaryData.js";

/** @typedef {import("../columnar/operator.js").Operator} Operator */
/** @typedef {import("../columnar/table.js").Table} Table */
/** @typedef {import("../../spec/transform.js").TransformParams} Spec */
/** @typedef {Extract<Spec, {type:"lookup"}>} Lookup */
/** @typedef {Extract<Spec, {type:"linearizeGenomicCoordinate"}>} Linearize */
/** @typedef {ReturnType<typeof portableTransform> | {type:"identifier", preserveExisting:boolean} | (Linearize & {assembly: import("../columnar/transforms/linearizeGenomicCoordinate.js").LinearizationAssembly}) | (Omit<Lookup,"from"> & {self:boolean})} WorkerSpec */
/** @typedef {ReadonlyMap<symbol, import("../columnarViewBinding.js").TransformOrigin>} Origins */
/** @typedef {Readonly<Record<string,string>>} FacetBindings */
/** @typedef {{named:boolean, fields:Set<string>}} Projection */
/** @typedef {{projection?:Projection, domains:import("../fieldDomain.js").FieldDomain[], index?:import("../columnarXIndex.js").IndexRequest}} OutputRequest */
/** @typedef {{steps:{parent:number, operation:WorkerSpec, facetBindings?:FacetBindings, parameters:Record<string,number>, sides:Record<string,number>}[], outputs:number[], selectionOnly?:boolean, requests?:OutputRequest[], parameterCount:number, sideCount:number}} Region */

/**
 * These operations travel unchanged. The narrowed return type also defines
 * the cases the worker must reconstruct, without importing worker factories.
 * @param {Spec} spec
 */
export function portableTransform(spec) {
    switch (spec.type) {
        case "aggregate":
        case "alignmentMismatches":
        case "bin":
        case "categoricalCoverage":
        case "collect":
        case "coverage":
        case "filterViewport":
        case "filter":
        case "flatten":
        case "flattenCigar":
        case "flattenCompressedExons":
        case "flattenDelimited":
        case "flattenSequence":
        case "fold":
        case "formula":
        case "joinaggregate":
        case "pileup":
        case "project":
        case "regexExtract":
        case "regexFold":
        case "setIntersection":
        case "publish":
        case "stack":
        case "window":
            return spec;
    }
}

/**
 * Use authored specs for reconstruction. Diagnostic operator names can include
 * extra context such as the dataset in a publish step.
 * @param {ReturnType<Graph["defer"]>} plan
 * @param {Origins} origins
 * @returns {Region}
 */
export function workerRecipe(
    { steps, outputs, parameterCount, sideCount },
    origins
) {
    const operations = steps.map(({ handle, ...step }) => {
        const { spec, facetBindings, generated } = origins.get(handle);
        if (spec.type === "linearizeGenomicCoordinate")
            return {
                ...step,
                operation: { ...spec, assembly: generated.assembly },
            };
        if (spec.type === "identifier") {
            // Capacity changes are private to the worker graph. The host
            // only sends updates to the original captured parameters.
            const { preserveExisting } = generated;
            return {
                ...step,
                operation: { ...spec, preserveExisting },
                parameters: { blocks: parameterCount++ },
            };
        }
        if (spec.type === "lookup") {
            // The side slot carries the data. Keep source descriptors on the host.
            const operation = { ...spec, self: isSelfLookup(spec) };
            delete operation.from;
            return { ...step, operation };
        }

        const operation = portableTransform(spec);
        if (!operation)
            throw new Error("Unsupported worker transform " + spec.type);
        return { ...step, operation, facetBindings };
    });
    return {
        steps: operations,
        outputs,
        parameterCount,
        sideCount,
    };
}

/**
 * @param {Region} region
 * @param {(operation:WorkerSpec, slots:Record<string,number>, facetBindings?:FacetBindings)=>Operator} create
 */
export function buildRunner(
    { steps, outputs, parameterCount, sideCount, requests },
    create
) {
    // Only encoded terminal requests opt into replay. Otherwise reserve
    // every possible export up front, including dormant intermediates.
    const fields = requests?.map(({ projection }) =>
        projection && !projection.named ? () => projection.fields : undefined
    );
    const activeOnly = fields?.some(Boolean);
    const graph = new Graph({ projectCollectors: activeOnly });
    const source = graph.source("input");
    const parameters = Array.from({ length: parameterCount }, () =>
        graph.parameter("captured", undefined)
    );
    const sides = Array.from({ length: sideCount }, () => graph.source("side"));
    const relations = [source];
    /** @param {Record<string,number>} slots @param {symbol[]} handles */
    function bind(slots, handles) {
        return Object.fromEntries(
            Object.entries(slots).map(([name, i]) => [name, handles[i]])
        );
    }
    for (const step of steps) {
        relations.push(
            graph.transform(
                relations[step.parent],
                create(step.operation, step.parameters, step.facetBindings),
                {
                    parameters: bind(step.parameters, parameters),
                    sides: bind(step.sides, sides),
                }
            )
        );
    }
    if (!activeOnly)
        graph.planFields({ exports: outputs.map((slot) => relations[slot]) });
    /** @type {symbol[]} */
    const collectors = [];

    /** @param {Table | undefined} table @param {Iterable<[number, unknown]>} values
     * @param {(import("../columnar/graph.js").SourceUpdate | undefined)[]} sideUpdates @param {readonly number[]} indices */
    return (table, values, sideUpdates, indices) => {
        // Subscriptions are append-only for the lifetime of this runner.
        // A newly attached collector can reuse the retained graph's caches.
        const previous = collectors.length;
        while (collectors.length < indices.length) {
            const index = indices[collectors.length];
            const relation = relations[outputs[index]];
            collectors.push(graph.collect(relation, "export", fields?.[index]));
        }
        if (activeOnly && collectors.length > previous) graph.planFields();

        /** @type {Map<symbol,import("../columnar/graph.js").SourceUpdate>} */
        const sources = new Map();
        if (table) sources.set(source, { status: "ready", table });
        sideUpdates.forEach((side, i) => {
            if (side) sources.set(sides[i], side);
        });
        /** @type {Map<symbol, unknown>} */
        const updates = new Map();
        for (const [i, value] of values) updates.set(parameters[i], value);
        graph.settle({ sources, parameters: updates });
        return collectors.map((handle) => {
            const result = graph.read(handle);
            if (result.status === "failed") {
                // Slots survive structured cloning. Graph handles do not.
                const side = sides.indexOf(result.origin);
                if (side >= 0)
                    return { status: /** @type {const} */ ("side"), side };
                const step = relations.indexOf(result.origin);
                if (step < 1) throw result.error;
                return {
                    status: /** @type {const} */ ("failed"),
                    step,
                    error: result.error,
                };
            }
            return result;
        });
    };
}
