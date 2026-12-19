import { Graph } from "../columnar/graph.js";
import { isSelfLookup } from "../transforms/auxiliaryData.js";

/** @typedef {import("../columnarViewBinding.js").default} Binding */

/** @typedef {import("../columnar/graph.js").Operator} Operator */
/** @typedef {import("../columnar/block.js").Table} Table */
/** @typedef {import("../../spec/transform.js").TransformParams} Spec */
/** @typedef {Extract<Spec, {type:"lookup"}>} Lookup */
/** @typedef {Exclude<Spec, Lookup> | (Omit<Lookup,"from"> & {self:boolean})} WorkerSpec */
/** @typedef {ReturnType<Binding["defer"]>} Plan */
/** @typedef {Readonly<Record<string,string>>} FacetBindings */
/** @template T @typedef {{steps:{parent:number, operation:T, facetBindings?:FacetBindings, parameters:Record<string,number>, sides:Record<string,number>}[], outputs:number[], parameterCount:number, sideCount:number}} Region */

/**
 * Use authored specs for reconstruction. Diagnostic operator names can include
 * extra context such as the dataset in a publish step. Each worker factory
 * decides which specs it can rebuild without host services.
 * @param {Plan} plan
 * @returns {Region<WorkerSpec>}
 */
export function workerRecipe({ steps, outputs, parameterCount, sideCount }) {
    return {
        steps: steps.map(({ operator, spec, ...step }) => {
            if (!spec)
                throw Error("Unsupported worker operation " + operator.name);
            // The side slot already carries the bound data. Leave inline rows
            // and source descriptors on the host.
            if (spec.type === "lookup") {
                const operation = { ...spec, self: isSelfLookup(spec) };
                delete operation.from;
                return { ...step, operation };
            }
            return { ...step, operation: spec };
        }),
        outputs,
        parameterCount,
        sideCount,
    };
}

/** @template T
 * @param {Region<T>} region
 * @param {(operation:T, slots:Record<string,number>, facetBindings?:FacetBindings)=>Operator} create
 */
export function buildRunner(
    { steps, outputs, parameterCount, sideCount },
    create
) {
    const graph = new Graph();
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
    /** @type {symbol[]} */
    const collectors = [];

    /** @param {Table | undefined} table @param {Iterable<[number, unknown]>} values
     * @param {(Table | undefined)[]} sideTables @param {readonly number[]} [indices] */
    return (table, values, sideTables, indices) => {
        // Subscriptions are append-only for the lifetime of this runner.
        // A newly attached collector can reuse the retained graph's caches.
        while (collectors.length < (indices?.length ?? outputs.length)) {
            const i = collectors.length;
            const slot = outputs[indices?.[i] ?? i];
            collectors.push(graph.collect(relations[slot], "export"));
        }
        /** @type {Map<symbol,import("../columnar/graph.js").SourceUpdate>} */
        const sources = new Map();
        if (table) sources.set(source, { status: "ready", table });
        sideTables.forEach((side, i) => {
            if (side) sources.set(sides[i], { status: "ready", table: side });
        });
        /** @type {Map<symbol, unknown>} */
        const updates = new Map();
        for (const [i, value] of values) updates.set(parameters[i], value);
        graph.settle({ sources, parameters: updates });
        return collectors.map((handle) => {
            const result = graph.read(handle);
            if (result.status === "failed") {
                // Slots survive structured cloning. Graph handles do not.
                const step = relations.indexOf(result.origin);
                if (step < 1) throw result.error;
                return {
                    status: /** @type {const} */ ("failed"),
                    step,
                    error: result.error,
                };
            }
            if (result.status !== "ready")
                throw new Error("Missing deferred output");
            return result;
        });
    };
}

/** @typedef {ReturnType<ReturnType<typeof buildRunner>>[number]} Export */
/** @param {Export} result @returns {import("../columnar/graph.js").ExportResult} */
export function tableResult(result) {
    return result.status === "ready"
        ? { status: "ready", table: result.snapshot.facets }
        : result;
}
