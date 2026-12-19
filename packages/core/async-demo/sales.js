import { endpoint } from "./spanWorker.js";

const departments = ["Paper", "Ink", "Paint", "Pens", "Brushes", "Tools"];
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** @param {boolean} sale */
export function priceList(sale) {
    const prices = sale ? [6, 12, 19, 10, 15, 32] : [8, 17, 26, 12, 22, 44];
    return departments.map((department, sku) => ({
        sku,
        department,
        price: prices[sku],
    }));
}

/** Deterministic orders so the two placements see the same inputs.
 * @param {number} size
 * @param {number} minimum
 * @param {boolean} sale
 * @param {boolean} [byQuantity] Filter before pricing, so only revenue needs prices.
 * @returns {import("../src/spec/root.js").RootSpec}
 */
export function salesSpec(size, minimum, sale, byQuantity = false) {
    // Give weekends more orders while keeping the same product mix.
    const weekdays = [0, 1, 2, 3, 4, 5, 6, 0, 2, 4, 5, 6, 4, 5, 5, 6];
    const cycle = departments.length * 5;
    const orders = Array.from({ length: size }, (_, i) => ({
        sku: i % departments.length,
        quantity: 1 + (Math.floor(i / departments.length) % 5),
        day: days[weekdays[Math.floor(i / cycle) % weekdays.length]],
    }));
    /** @type {import("../src/data/worker/region.js").Spec[]} */
    const pricing = [
        {
            type: "lookup",
            from: { name: "prices" },
            key: "sku",
            values: ["department", "price"],
        },
        {
            type: "formula",
            expr: "datum.quantity * datum.price",
            as: "amount",
        },
    ];
    return {
        padding: 18,
        spacing: 36,
        resolve: { scale: { y: "independent" } },
        datasets: { orders, prices: priceList(sale) },
        data: { name: "orders" },
        params: [{ name: "minimum", value: minimum }],
        transform: byQuantity
            ? [{ type: "filter", expr: "datum.quantity >= minimum" }]
            : [...pricing, { type: "filter", expr: "datum.amount >= minimum" }],
        hconcat: [
            {
                name: "sales",
                title: "Revenue by department",
                transform: [
                    ...(byQuantity ? pricing : []),
                    {
                        type: "aggregate",
                        groupby: ["department"],
                        fields: ["amount"],
                        ops: ["sum"],
                        as: ["revenue"],
                    },
                ],
                mark: { type: "rect", color: "#2964c8" },
                encoding: {
                    y: {
                        field: "department",
                        type: "nominal",
                        axis: { title: null },
                        scale: { domain: departments, paddingInner: 0.25 },
                    },
                    x: {
                        field: "revenue",
                        type: "quantitative",
                        scale: { domain: [0, 24 * size] },
                        axis: { title: null, tickCount: 5, format: "$~s" },
                    },
                },
            },
            {
                name: "ordersByDay",
                title: "Orders by weekday",
                transform: [{ type: "aggregate", groupby: ["day"] }],
                mark: { type: "rect", color: "#098572" },
                encoding: {
                    y: {
                        field: "day",
                        type: "nominal",
                        axis: { title: null },
                        scale: { domain: days, paddingInner: 0.25 },
                    },
                    x: {
                        field: "count",
                        type: "quantitative",
                        scale: { domain: [0, size / 4] },
                        axis: { title: null, tickCount: 5, format: "~s" },
                    },
                },
            },
        ],
    };
}

/** @param {import("./region.js").Binding} binding
 * @param {boolean} [byQuantity]
 */
export function salesRegion(binding, byQuantity = false) {
    const views = binding.root.getDescendants();
    return {
        first: endpoint(
            binding,
            binding.root,
            byQuantity ? "filter" : "lookup"
        ),
        last: ["sales", "ordersByDay"].map((name) =>
            endpoint(
                binding,
                views.find((v) => v.name === name),
                "aggregate"
            )
        ),
    };
}
