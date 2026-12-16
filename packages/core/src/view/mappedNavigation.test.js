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
