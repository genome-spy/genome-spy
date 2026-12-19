import { buildRunner, tableResult } from "../src/data/worker/region.js";

/** @typedef {import("../src/data/columnarViewBinding.js").default} Binding */
/** @typedef {import("../src/data/columnar/graph.js").DeferredRequest} Request */
/** @typedef {{first:symbol, last:symbol | readonly symbol[], selectedInput?:boolean}} Span */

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
                parameters.map((p) => p.value).entries(),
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
