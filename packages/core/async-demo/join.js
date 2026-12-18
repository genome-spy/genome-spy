import { createAggregate } from "../src/data/columnar/transforms/aggregate.js";

/** @type {import("../src/spec/transform.js").AggregateParams} */
const count = { type: "aggregate" };

/** @type {import("../src/spec/view.js").UnitSpec} */
export const label = {
    name: "extra",
    data: { name: "delayed" },
    height: 24,
    transform: [
        {
            type: "formula",
            expr: "'Twice the published count = ' + datum.count * 2",
            as: "text",
        },
    ],
    mark: { type: "text", size: 15 },
    encoding: { text: { field: "text" } },
};

/**
 * @param {import("../src/types/selectionTypes.js").IntervalSelection["intervals"]} [brush]
 * @returns {import("../src/spec/root.js").RootSpec}
 */
export function joinSpec(brush = { x: [20, 69.5], y: [-2, 2] }) {
    // Both counts include a row for the empty selection. A constant key lets
    // the lookup reveal a mixed pair instead of dropping a non-matching row.
    const key = /** @type {const} */ ({ type: "formula", as: "id", expr: "1" });
    const text = /** @type {const} */ ({
        height: 36,
        mark: { type: "text", size: 22, color: "#225bc7" },
        encoding: { text: { field: "count" } },
    });
    return {
        padding: 10,
        data: {
            values: Array.from({ length: 200 }, (_, x) => ({
                x,
                y: Math.sin(x / 23) + Math.cos(x * 13) / 2,
            })),
        },
        params: [{ name: "brush" }],
        transform: [
            {
                type: "branch",
                transform: [
                    {
                        type: "filter",
                        param: "brush",
                        fields: { x: "x", y: "y" },
                    },
                    {
                        type: "branch",
                        transform: [
                            { ...count },
                            { ...key },
                            { type: "publish", dataset: "delayed" },
                        ],
                    },
                    { ...count },
                    { ...key },
                    { type: "publish", dataset: "live" },
                ],
            },
        ],
        vconcat: [
            {
                hconcat: [
                    {
                        ...text,
                        name: "fast",
                        title: "Live count",
                        data: { name: "live" },
                    },
                    {
                        ...text,
                        name: "slow",
                        title: "Delayed count",
                        data: { name: "delayed" },
                    },
                    {
                        ...text,
                        name: "comparison",
                        title: "Lookup",
                        data: { name: "live" },
                        transform: [
                            {
                                type: "lookup",
                                from: { name: "delayed" },
                                key: "id",
                                values: ["count"],
                                as: ["other"],
                            },
                            {
                                type: "formula",
                                expr: "datum.count + ' = ' + datum.other",
                                as: "pair",
                            },
                        ],
                        encoding: { text: { field: "pair" } },
                    },
                ],
            },
            {
                name: "points",
                params: [
                    {
                        name: "brush",
                        push: "outer",
                        value: brush,
                        select: { type: "interval", encodings: ["x", "y"] },
                    },
                ],
                mark: { type: "point", size: 42 },
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                    color: {
                        condition: { param: "brush", value: "#0b8d7c" },
                        value: "#376acb",
                    },
                },
            },
        ],
    };
}

/** Delay the aggregate immediately after the common filter on this thread.
 * @param {import("../src/data/columnarViewBinding.js").default} binding
 * @param {() => Promise<void>} wait
 * @param {(error: unknown) => void} report
 */
export function delayCount(binding, wait, report) {
    const nodes = Array.from(binding.debugNodes());
    const published = nodes.find(
        ({ params }) =>
            params &&
            typeof params === "object" &&
            "dataset" in params &&
            params.dataset === "delayed"
    );
    const key = nodes.find((n) => n.handle === published.parent);
    const output = key.parent;
    const aggregate = createAggregate(count);

    /** @param {import("../src/data/columnar/graph.js").DeferredRequest} request */
    async function run(request) {
        /** @type {import("../src/data/columnar/graph.js").Outcome} */
        let outcome;
        try {
            await wait();
            outcome = {
                status: "ready",
                table: aggregate.run(request.input.table, {}, {}),
            };
        } catch (error) {
            outcome = { status: "failed", error };
        }
        binding.completeDeferred(new Map([[output, { request, outcome }]]));
    }

    binding.defer(
        { first: output, last: output, selectedInput: true },
        ({ start }) => {
            if (start) void run(start).catch(report);
        },
        report
    );
}
