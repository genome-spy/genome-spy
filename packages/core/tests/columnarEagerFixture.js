export const data = {
    url: ["https://probe.test/first.csv", "https://probe.test/second.csv"],
    format: /** @type {const} */ ({ type: "csv" }),
};
export const csv = ["key,pos\na,2\n", "key,pos\nb,4\nc,6\n"];
const summarize = { expr: "datum.weight * 2", as: "bonus" };
const publish = { dataset: "summary" };
const lookup = { key: "key", values: ["bonus"], default: 0 };
const filter = { expr: "datum.pos >= cutoff" };
const leftFormula = {
    expr: 'scale("size", datum.pos) + datum.bonus + shift',
    as: "score",
};
const rightFormula = { expr: "datum.pos + cutoff", as: "score" };

/** @returns {import("../src/spec/root.js").RootSpec} */
export function eagerFixture() {
    return {
        name: "probe",
        params: [{ name: "shift", value: 0 }],
        data: { name: "weights" },
        datasets: {
            weights: [
                { key: "b", weight: 1 },
                { key: "c", weight: 2 },
            ],
        },
        transform: [
            { type: "formula", ...summarize },
            { type: "publish", ...publish },
        ],
        resolve: { scale: { y: "independent" } },
        vconcat: [
            {
                name: "scaled",
                data,
                params: [{ name: "cutoff", value: 3 }],
                transform: [
                    { type: "lookup", from: { name: "summary" }, ...lookup },
                    { type: "filter", ...filter },
                    { type: "formula", ...leftFormula },
                ],
                mark: "point",
                encoding: {
                    y: {
                        field: "score",
                        type: "quantitative",
                        axis: null,
                        scale: { zero: false, nice: false },
                    },
                    size: {
                        field: "pos",
                        type: "quantitative",
                        scale: {
                            domain: [0, 10],
                            range: [0, { expr: "width" }],
                        },
                        legend: null,
                    },
                },
            },
            {
                name: "unscaled",
                data,
                params: [{ name: "cutoff", value: 0 }],
                transform: [
                    { type: "filter", ...filter },
                    { type: "formula", ...rightFormula },
                ],
                mark: "point",
                encoding: {
                    y: {
                        field: "score",
                        type: "quantitative",
                        axis: null,
                        scale: { zero: false, nice: false },
                    },
                },
            },
        ],
    };
}
