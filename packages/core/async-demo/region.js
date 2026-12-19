import { Graph } from "../src/data/columnar/graph.js";

/** @typedef {import("../src/data/columnarViewBinding.js").default} Binding */
/** @typedef {import("../src/data/columnar/graph.js").DeferredRequest} Request */
/** @typedef {{first:symbol, last:symbol[], selectedInput?:boolean}} Span */

/**
 * Reuse the operators Core already bound, including expression semantics,
 * field locations and dictionary hints. Only for the same-thread experiment.
 * The host validates the fixed paths and single parameter in binding.defer.
 * @param {Binding} binding
 * @param {Span} span
 */
function buildRunner(binding, { first, last }) {
    const nodes = new Map(
        binding
            .debugNodes()
            .filter((n) => n.kind === "transform")
            .map((n) => [n.handle, n])
    );
    const graph = new Graph();
    const source = graph.source("input");
    const parameter = graph.parameter("captured", undefined);
    const relations = new Map([[nodes.get(first).parent, source]]);

    // Multiple exports can share a prefix. Install it once, in dependency order.
    /** @param {symbol} handle @returns {symbol} */
    function install(handle) {
        if (relations.has(handle)) return relations.get(handle);
        const { parent, operator } = nodes.get(handle);
        const input = graph.transform(install(parent), operator, {
            parameters: Object.fromEntries(
                (operator.parameters ?? []).map((name) => [name, parameter])
            ),
        });
        relations.set(handle, input);
        return input;
    }
    const outputs = last.map((handle) =>
        graph.collect(install(handle), "export")
    );

    /** @type {Request["input"] | undefined} */
    let previous;
    /** @param {Request} request */
    return ({ input, parameter: value }) => {
        graph.settle({
            sources:
                input === previous
                    ? undefined
                    : new Map([
                          [source, { status: "ready", table: input.table }],
                      ]),
            parameters: value && new Map([[parameter, value.value]]),
        });
        previous = input;
        return outputs.map((handle) => {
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
    const compute = buildRunner(binding, span);

    /** @param {Request} request */
    async function run(request) {
        /** @type {import("../src/data/columnar/graph.js").Outcome} */
        let outcome;
        try {
            await wait();
            if (binding.root.isDisposed) return;
            outcome = { status: "batch", tables: compute(request) };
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
