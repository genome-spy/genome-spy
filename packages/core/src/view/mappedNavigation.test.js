import { loadSharedExampleSpec } from "../spec/exampleFiles.js";
import { createRootGenomeStore } from "../genome/rootGenomeConfig.js";
import { mappedRange } from "../rendering/mappedRange.js";
import UnitView from "./unitView.js";
import { renderToLayout } from "./testUtils.js";
import Animator from "../utils/animator.js";
import { createHeadlessEngine } from "./testUtils.js";
import { createTopLevelDatasetApi } from "./viewMutationApi.js";
import { test, expect } from "vitest";
import { createAndInitialize } from "./testUtils.js";
import ConcatView from "./concatView.js";

/** @param {number} end @param {string} [name] @returns {import("../spec/view.js").UnitSpec} */
function plot(end, name) {
    return {
        mark: "point",
        data: { values: [{ n: 0 }, { n: end }] },
        encoding: {
            x: {
                field: "n",
                type: "quantitative",
                scale: { domain: [0, end], nice: false, zoom: true, name },
                axis: null,
            },
        },
    };
}
/** @param {number} [factor] @returns {import("../spec/view.js").UnitSpec & import("../spec/view.js").MapNavigationSpec} */
function link(factor = 1) {
    return {
        mark: "rule",
        mapNavigation: true,
        data: {
            values: [
                { a: 2 * factor, b: 20 * factor },
                { a: 8 * factor, b: 80 * factor },
            ],
        },
        encoding: {
            x: { field: "a", scale: { neighbor: "above" } },
            x2: { field: "b", scale: { neighbor: "below" } },
            y: { value: 1 },
            y2: { value: 0 },
        },
    };
}
/** @param {import("../spec/view.js").VConcatSpec["vconcat"]} vconcat */
async function setup(vconcat) {
    const root = await createAndInitialize(
        { resolve: { scale: { x: "independent" } }, vconcat },
        ConcatView
    );
    return root.children
        .filter((_, i) => !(i % 2))
        .map((v) => v.getScaleResolution("x"));
}
test("a mapped pair follows direct requests in either direction", async () => {
    const [a, b] = await setup([plot(10), link(), plot(100)]);
    await a.zoomTo([2, 8]);
    expect(b.getDomain()).toEqual([20, 80]);
    await b.zoomTo([30, 60]);
    expect(a.getDomain()[0]).toBeCloseTo(3);
    expect(a.getDomain()[1]).toBeCloseTo(6);
});
test("horizontal connectors can borrow the primary position from the right", async () => {
    const root = await createAndInitialize(
        {
            resolve: { scale: { y: "independent" } },
            hconcat: [
                { ...plot(10), encoding: { y: plot(10).encoding.x } },
                {
                    ...link(),
                    encoding: {
                        y: { field: "b", scale: { neighbor: "right" } },
                        y2: { field: "a", scale: { neighbor: "left" } },
                        x: { value: 0 },
                        x2: { value: 1 },
                    },
                },
                { ...plot(100), encoding: { y: plot(100).encoding.x } },
            ],
        },
        ConcatView
    );
    await root.children[0].getScaleResolution("y").zoomTo([2, 8]);
    expect(root.children[2].getScaleResolution("y").getDomain()).toEqual([
        20, 80,
    ]);
});
test("layer children cannot declare a navigation mapping", async () => {
    await expect(
        setup([plot(10), { layer: [link()] }, plot(100)])
    ).rejects.toThrow(/direct unit/);
});
test("duplicate coordinates are diagnosed on the connector", async () => {
    await expect(setup([plot(10), link(0), plot(100)])).rejects.toThrow(
        /increasing x positions/
    );
});

test("a named reference resets the chain and all plots can drive", async () => {
    const [a, b, c] = await setup([
        plot(10),
        link(),
        plot(100, "middle"),
        link(10),
        plot(1000),
    ]);
    await a.zoomTo([2, 8]);
    expect(c.getDomain()).toEqual([200, 800]);
    await c.zoomTo([100, 300]);
    expect(a.getDomain()[0]).toBeCloseTo(1);
    await b.zoomTo([-20, 20]);
    expect(a.getDomain()[0]).toBe(0);
    expect(c.getDomain()[1]).toBeCloseTo(400);
    c.resetZoom();
    expect(a.getDomain()).toEqual([0, 10]);
    expect(c.getDomain()).toEqual([0, 1000]);
});
test("a hidden connector can suspend and rejoin after reset", async () => {
    const root = await createAndInitialize(
        {
            datasets: {
                pairs: [
                    { a: 2, b: 20 },
                    { a: 8, b: 80 },
                ],
            },
            resolve: { scale: { x: "independent" } },
            vconcat: [
                plot(10),
                link(),
                plot(100),
                { ...link(), visible: false, data: { name: "pairs" } },
                plot(1000),
            ],
        },
        ConcatView
    );
    const [a, b, c] = [0, 2, 4].map((i) =>
        root.children[i].getScaleResolution("x")
    );
    const datasets = createTopLevelDatasetApi({ viewRoot: root });
    await a.zoomTo([0.2, 0.8]);
    expect(c.getDomain()[0]).toBeCloseTo(20);
    datasets.set("pairs", []);
    await root.paramRuntime.whenPropagated();
    await b.zoomTo([10, 20]);
    expect(a.getDomain()[0]).toBeCloseTo(1);
    expect(c.getDomain()[0]).toBeCloseTo(20);
    b.resetZoom();
    datasets.set("pairs", [
        { a: 20, b: 200 },
        { a: 80, b: 800 },
    ]);
    await root.paramRuntime.whenPropagated();
    expect(c.getDomain()).toEqual([0, 1000]);
});

test("a narrow raw interval propagates through a one-column minimum", async () => {
    const index = plot(9, "ranks");
    index.encoding.x = {
        field: "n",
        type: "index",
        scale: { name: "ranks", domain: [0, 9], zoom: true },
        axis: null,
    };
    const values = [
        { a: 5, b: 0 },
        { a: 95, b: 9 },
    ];
    const [a, b, c] = await setup([
        plot(100),
        { ...link(), data: { values } },
        index,
        {
            ...link(),
            data: { values: values.map(({ a, b }) => ({ a: b, b: a })) },
        },
        plot(100),
    ]);
    await a.zoomTo([30, 32]);
    expect(b.getDomain()).toEqual([expect.closeTo(2.6), expect.closeTo(3.6)]);
    expect(c.getDomain()[0]).toBeCloseTo(30);
    expect(c.getDomain()[1]).toBeCloseTo(32);
});
test("changing global ranks preserves the genomic interval even when ranks drove", async () => {
    const index = plot(3);
    index.encoding.x = {
        field: "n",
        type: "index",
        scale: { domain: [0, 3], zoom: { extent: "unbounded" } },
        axis: null,
    };
    const root = await createAndInitialize(
        {
            datasets: { pairs: [5, 15, 25, 35].map((a, b) => ({ a, b })) },
            resolve: { scale: { x: "independent" } },
            vconcat: [
                plot(40, "genome"),
                { ...link(), data: { name: "pairs" } },
                index,
            ],
        },
        ConcatView
    );
    const genome = root.children[0].getScaleResolution("x");
    const ranks = root.children[2].getScaleResolution("x");
    await ranks.zoomTo([0.5, 2.5]);
    expect(genome.getDomain()).toEqual([5, 35]);
    const datasets = createTopLevelDatasetApi({ viewRoot: root });
    datasets.set(
        "pairs",
        [5, 10, 15, 25, 30, 35].map((a, b) => ({ a, b }))
    );
    await root.paramRuntime.whenPropagated();
    expect(genome.getDomain()).toEqual([5, 35]);
    expect(ranks.getDomain()).toEqual([0.5, 5.5]);
    expect(ranks.zoomExtent).toEqual([0, 6]);
});
test("a moving follower can take over and disposal cancels queued frames", async () => {
    const animator = new Animator(() => {});
    animator.requestRender = () => {};
    const { view } = await createHeadlessEngine(
        {
            resolve: { scale: { x: "independent" } },
            vconcat: [
                { ...plot(10), name: "top" },
                link(),
                { ...plot(100), name: "bottom" },
            ],
        },
        { contextOptions: { animator } }
    );
    const a = view
        .getDescendants()
        .find((v) => v.name === "top")
        .getScaleResolution("x");
    const b = view
        .getDescendants()
        .find((v) => v.name === "bottom")
        .getScaleResolution("x");
    await a.zoomTo([2, 8]);
    expect(b.getDomain()).toEqual([0, 100]);
    for (const frame of animator.transitions.splice(0))
        frame(performance.now() + 83);
    expect(b.getDomain()[0]).toBeGreaterThan(0);
    expect(b.getDomain()[0]).toBeLessThan(20);
    await b.zoomTo([30, 60]);
    expect(b.getDomain()).toEqual([30, 60]);
    view.disposeSubtree();
    expect(animator.transitions).toHaveLength(0);
});

test("draws include crossings between disjoint displayed endpoint windows", async () => {
    const root = await createAndInitialize(
        {
            width: 500,
            resolve: { scale: { x: "independent" } },
            vconcat: [
                plot(1000),
                {
                    ...link(),
                    mark: { type: "link", linkShape: "diagonal" },
                    data: {
                        values: Array.from({ length: 1000 }, (_, i) => ({
                            a: i,
                            b: i,
                        })),
                    },
                },
                plot(1000),
            ],
        },
        ConcatView
    );
    renderToLayout(root);
    const unit = root.children[1];
    if (!(unit instanceof UnitView)) throw new Error("Missing connector");
    // Simulate the two display windows while the follower is still moving.
    root.children[0].getScaleResolution("x").applyMappedDomain([10, 20]);
    root.children[2].getScaleResolution("x").applyMappedDomain([80, 90]);
    expect(mappedRange(unit, 1000)).toEqual([10, 91]);
});

test("a triangular raster with explicit bounds follows genomic navigation", async () => {
    const spec = loadSharedExampleSpec(
        "examples/docs/grammar/composition/concat/mapped-ld.json"
    );
    spec.vconcat[2].name = "matrix";
    const { view } = await createHeadlessEngine(spec, {
        contextOptions: { genomeStore: createRootGenomeStore(spec) },
    });
    const genome = view
        .getDescendants()
        .find((v) => v.getScaleResolution("x")?.name === "genome")
        .getScaleResolution("x");
    const matrix = view
        .getDescendants()
        .find((v) => v.name === "matrix")
        .getScaleResolution("x");
    await genome.zoomTo([483.5, 515.5]);
    expect(matrix.getDomain()).toEqual([5.5, 7.5]);
    await matrix.zoomTo([0.5, 3.5]);
    expect(genome.getDomain()).toEqual([42.5, 290.5]);
    view.disposeSubtree();
});

test("inferred domains become usable after both data sources settle", async () => {
    const top = plot(10),
        bottom = plot(100);
    for (const unit of [top, bottom])
        unit.encoding.x = {
            field: "n",
            type: "quantitative",
            scale: { zoom: true, nice: false },
        };
    const [a, b] = await setup([top, link(), bottom]);
    await a.zoomTo([2, 8]);
    expect(b.getDomain()).toEqual([20, 80]);
});
