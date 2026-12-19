import { Graph } from "../src/data/columnar/graph.js";
import { isSelfLookup } from "../src/data/transforms/auxiliaryData.js";

/** @typedef {import("../src/data/columnarViewBinding.js").default} Binding */
/** @typedef {import("../src/data/columnar/graph.js").DeferredRequest} Request */
/** @typedef {{first:symbol, last:symbol | readonly symbol[], selectedInput?:boolean}} Span */

/** @typedef {import("../src/data/columnar/graph.js").Operator} Operator */
/** @typedef {import("../src/data/columnar/block.js").Table} Table */
/** @typedef {import("../src/spec/transform.js").TransformParams} Spec */
/** @typedef {Extract<Spec, {type:"lookup"}>} Lookup */
/** @typedef {Exclude<Spec, Lookup> | (Omit<Lookup,"from"> & {self:boolean})} WorkerSpec */
/** @typedef {ReturnType<Binding["defer"]>} Plan */
/** @template T @typedef {{steps:{parent:number, operation:T, parameters:Record<string,number>, sides:Record<string,number>}[], outputs:number[], parameterCount:number, sideCount:number}} Region */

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
 * @param {(operation:T, slots:Record<string,number>)=>Operator} create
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
                create(step.operation, step.parameters),
                {
                    parameters: bind(step.parameters, parameters),
                    sides: bind(step.sides, sides),
                }
            )
        );
    }
    const collectors = outputs.map((slot) =>
        graph.collect(relations[slot], "export")
    );

    /** @param {Table | undefined} table @param {unknown[]} values @param {(Table | undefined)[]} sideTables */
    return (table, values, sideTables) => {
        /** @type {Map<symbol,import("../src/data/columnar/graph.js").SourceUpdate>} */
        const sources = new Map();
        if (table) sources.set(source, { status: "ready", table });
        sideTables.forEach((side, i) => {
            if (side) sources.set(sides[i], { status: "ready", table: side });
        });
        graph.settle({
            sources,
            parameters: new Map(
                parameters.map((handle, i) => [handle, values[i]])
            ),
        });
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
/** @param {Export} result @returns {import("../src/data/columnar/graph.js").ExportResult} */
export function tableResult(result) {
    return result.status === "ready"
        ? { status: "ready", table: result.snapshot.facets }
        : result;
}

/** @param {Binding} binding
 * @param {Span} span
 * @param {() => Promise<void>} wait
 * @param {(error: unknown) => void} report
 */
export function delayRegion(binding, span, wait, report) {
    const plan = binding.defer(
        span,
        ({ start }) => {
            if (start) void run(start).catch(report);
        },
        report
    );
    const compute = buildRunner(
        {
            ...plan,
            steps: plan.steps.map(({ operator, ...step }) => ({
                ...step,
                operation: operator,
            })),
        },
        (operator) => operator
    );
    let revision = -1;

    /** @param {Request} request */
    async function run(request) {
        const { input, parameters, sides } = request;
        /** @type {import("../src/data/columnar/graph.js").Outcome} */
        let outcome;
        try {
            await wait();
            if (binding.root.isDisposed) return;
            const table = input.revision === revision ? undefined : input.table;
            const results = compute(
                table,
                parameters.map((p) => p.value),
                sides.map((s) => s.table)
            );
            revision = input.revision;
            outcome = {
                status: "batch",
                results: results.map(tableResult),
            };
        } catch (error) {
            outcome = { status: "failed", error };
        }
        binding.completeDeferred(
            new Map([[plan.output, { request, outcome }]])
        );
    }
}

/** Only the placement decision depends on the example.
 * @param {Binding} binding
 * @returns {Span}
 */
export function cigarRegion(binding) {
    const nodes = Array.from(binding.debugNodes());
    /** @param {string} view @param {string} operation */
    function select(view, operation) {
        const matches = nodes.filter(
            (n) =>
                n.kind === "transform" &&
                n.view.name === view &&
                n.operator.name === operation
        );
        if (matches.length !== 1)
            throw Error(`Expected one ${operation} in ${view}`);
        return matches[0].handle;
    }
    return {
        first: select("cigar-summary", "flattenCigar"),
        last: [
            select("depth", "coverage"),
            select("insertion-summary", "aggregate"),
        ],
    };
}

/** Resolve exports before the generated locus and picking operators.
 * @param {Binding} binding @param {string[]} names @returns {Span}
 */
export function pileupRegion(binding, names) {
    const nodes = Array.from(binding.debugNodes());
    const first = nodes.find(
        (n) => n.view === binding.root && n.operator?.name === "filter"
    );
    return {
        first: first.handle,
        last: names.map((name) => {
            const node = nodes.findLast(
                (n) =>
                    n.view?.name === name &&
                    n.kind === "transform" &&
                    n.params &&
                    n.operator.name !== "linearizeGenomicCoordinate"
            );
            if (!node) throw Error("Missing pileup output " + name);
            return node.handle;
        }),
    };
}
