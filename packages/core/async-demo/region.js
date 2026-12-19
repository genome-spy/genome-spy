import { Graph } from "../src/data/columnar/graph.js";

/** @typedef {import("../src/data/columnarViewBinding.js").default} Binding */
/** @typedef {import("../src/data/columnar/graph.js").DeferredRequest} Request */
/** @typedef {{first:symbol, last:symbol[], selectedInput?:boolean}} Span */

/** @typedef {import("../src/data/columnar/graph.js").Operator} Operator */
/** @typedef {import("../src/data/columnar/block.js").Table} Table */
/** @typedef {import("../src/spec/transform.js").TransformParams} Spec */
/** @template T @typedef {{steps:{parent:number, operation:T}[], outputs:number[]}} Region */

/**
 * Number the input zero and the steps in dependency order. A shared prefix
 * gets one slot even when the exports belong to different views.
 * @template T
 * @param {Binding} binding
 * @param {Span} span
 * @param {(operator:Operator, spec:unknown)=>T} describe
 * @returns {Region<T>}
 */
function traceRegion(binding, { first, last }, describe) {
    const nodes = new Map(
        binding
            .debugNodes()
            .filter((n) => n.kind === "transform")
            .map((n) => [n.handle, n])
    );
    const slots = new Map([[nodes.get(first).parent, 0]]);
    /** @type {Region<T>["steps"]} */
    const steps = [];
    /** @param {symbol} handle @returns {number} */
    function visit(handle) {
        if (slots.has(handle)) return slots.get(handle);
        const { parent, operator, params } = nodes.get(handle);
        const slot = steps.push({
            parent: visit(parent),
            operation: describe(operator, params),
        });
        slots.set(handle, slot);
        return slot;
    }
    const outputs = last.map(visit);
    return { steps, outputs };
}

/** Only authored operations from this fixture can run without view services.
 * @param {Binding} binding
 * @param {Span} span
 * @returns {Region<Spec>}
 */
export function cigarRecipe(binding, span) {
    return traceRegion(binding, span, (operator, params) => {
        const spec = /** @type {Spec} */ (params);
        if (
            spec?.type !== operator.name ||
            ![
                "flattenCigar",
                "filter",
                "collect",
                "coverage",
                "aggregate",
            ].includes(spec.type) ||
            (spec.type === "filter" && !("expr" in spec)) ||
            operator.parameters?.some((name) => name !== "minIndelLength")
        )
            throw Error("Unsupported summary operation " + operator.name);
        return spec;
    });
}

/**
 * The host validates the fixed paths and single parameter in binding.defer.
 * @template T
 * @param {Region<T>} region
 * @param {(operation:T)=>Operator} create
 */
export function buildRunner({ steps, outputs }, create) {
    const graph = new Graph();
    const source = graph.source("input");
    const parameter = graph.parameter("captured", undefined);
    const relations = [source];
    for (const { parent, operation } of steps) {
        const operator = create(operation);
        relations.push(
            graph.transform(relations[parent], operator, {
                parameters: Object.fromEntries(
                    (operator.parameters ?? []).map((name) => [name, parameter])
                ),
            })
        );
    }
    const collectors = outputs.map((slot) =>
        graph.collect(relations[slot], "export")
    );

    /** @param {Table | undefined} table @param {unknown} value */
    return (table, value) => {
        graph.settle({
            sources: table && new Map([[source, { status: "ready", table }]]),
            parameters: new Map([[parameter, value]]),
        });
        return collectors.map((handle) => {
            const result = graph.read(handle);
            if (result.status === "failed") throw result.error;
            if (result.status !== "ready")
                throw new Error("Missing deferred output");
            return result.snapshot.facets;
        });
    };
}

/** @param {Binding} binding
 * @param {Span} span
 * @param {() => Promise<void>} wait
 * @param {(error: unknown) => void} report
 */
export function delayRegion(binding, span, wait, report) {
    const output = binding.defer(
        span,
        ({ start }) => {
            if (start) void run(start).catch(report);
        },
        report
    );
    const plan = traceRegion(binding, span, (operator) => operator);
    const compute = buildRunner(plan, (operator) => operator);
    let revision = -1;

    /** @param {Request} request */
    async function run(request) {
        const { input, parameter } = request;
        /** @type {import("../src/data/columnar/graph.js").Outcome} */
        let outcome;
        try {
            await wait();
            if (binding.root.isDisposed) return;
            const table = input.revision === revision ? undefined : input.table;
            const tables = compute(table, parameter?.value);
            revision = input.revision;
            outcome = { status: "batch", tables };
        } catch (error) {
            outcome = { status: "failed", error };
        }
        binding.completeDeferred(new Map([[output, { request, outcome }]]));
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
