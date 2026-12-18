/* global structuredClone */
/** @typedef {import("../src/data/columnarViewBinding.js").default} Binding */
/** @typedef {import("../src/spec/transform.js").BinParams} Bin */
/** @typedef {import("../src/spec/transform.js").AggregateParams} Aggregate */
/** @typedef {import("../src/spec/transform.js").SelectionFilterParams} Filter */

/**
 * Specialize the two imported tracks. Their persistent parents own the
 * reductions, and the editable layers consume those tables locally.
 * @param {any} spec Mutable copy of marginal-histograms.json with editable layers.
 */
export function shareSelection(spec) {
    const bins = [];
    const selected = spec.templates.bars.layer[1];
    const [filter] = selected.transform;
    delete selected.transform;
    for (const [side, id] of [
        ["top", "length"],
        ["left", "depth"],
    ]) {
        const track = spec.surround[side];
        const [bin] = track.transform;
        delete track.transform;
        const groupby = [id + "Start", id + "End"];
        bins.push({ ...bin, as: groupby });
        const bars = structuredClone(spec.templates.bars);
        bars.data = { name: "brushed" };
        bars.transform = [
            { type: "aggregate", groupby },
            {
                type: "project",
                fields: [...groupby, "count"],
                as: ["start", "end", "count"],
            },
        ];
        const background = bars.layer[0];
        background.data = { name: "allRows" };
        background.transform.unshift(bin);
        spec.templates[id] = bars;
        track.views[0].import.template = id;
    }

    // Bin before filtering. The maximum of a smaller selection can change
    // which grid cell includes the upper endpoint.
    spec.transform.push(
        { type: "publish", dataset: "allRows" },
        {
            type: "branch",
            transform: [
                ...bins,
                filter,
                { type: "publish", dataset: "brushed" },
            ],
        }
    );
}

/** Read the fixed demo recipe from the resolved graph across view boundaries.
 * @param {Binding} binding
 */
export function histogramRegion(binding) {
    const nodes = Array.from(binding.debugNodes());
    const published = nodes.find(
        ({ params }) =>
            params &&
            typeof params === "object" &&
            "dataset" in params &&
            params.dataset === "brushed"
    );
    /** @param {symbol} handle */
    const parent = (handle) => nodes.find((n) => n.handle === handle);
    const filter = parent(published.parent);
    const depth = parent(filter.parent);
    const length = parent(depth.parent);
    const outputs = nodes.filter((n) => n.parent === published.handle);
    if (
        outputs.length !== 2 ||
        !outputs.every(
            ({ params }) =>
                params &&
                typeof params === "object" &&
                "type" in params &&
                params.type === "aggregate"
        )
    )
        throw new Error("Expected two histogram aggregates.");
    return {
        first: length.handle,
        last: outputs.map((n) => n.handle),
        span: {
            filter: /** @type {Filter} */ (filter.params),
            histograms: {
                bins: /** @type {Bin[]} */ ([length.params, depth.params]),
                aggregates: outputs.map(
                    (n) => /** @type {Aggregate} */ (n.params)
                ),
            },
        },
    };
}
