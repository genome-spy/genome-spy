import { describe, expect, test, vi } from "vitest";
import {
    create,
    createAndInitialize,
    specToLayout,
    renderToLayout,
} from "../testUtils.js";
import ConcatView from "../concatView.js";
import UnitView from "../unitView.js";
import LegendView, { LegendRegionView } from "../legendView.js";
import { findLegendCollectionDeclaration } from "./legendCollection.js";
import Rectangle from "../layout/rectangle.js";
import Point from "../layout/point.js";
import Interaction from "../../utils/interaction.js";

/**
 * @param {string} name
 * @param {string} title
 * @param {import("../../spec/legend.js").LegendOrient} [orient]
 * @returns {import("../../spec/view.js").UnitSpec}
 */
function makeColorUnit(name, title, orient = "right") {
    return {
        name,
        data: {
            values: [
                { value: 0, category: "a" },
                { value: 1, category: "b" },
            ],
        },
        mark: "point",
        encoding: {
            x: { field: "value", type: "quantitative", axis: null },
            color: {
                field: "category",
                type: "nominal",
                legend: { title, orient },
            },
        },
    };
}

/** @param {ConcatView} view */
function getDirectLegendRegions(view) {
    return Array.from(view).filter(
        (child) => child instanceof LegendRegionView
    );
}

/** @param {LegendRegionView} region */
function getLegendViews(region) {
    return region.getDescendants().filter((view) => view instanceof LegendView);
}

/**
 * @typedef {{ viewName: string, coords?: string, children: LayoutNode[] }} LayoutNode
 *
 * @param {LayoutNode} node
 * @param {string} viewName
 * @returns {LayoutNode | undefined}
 */
function findLayoutNode(node, viewName) {
    if (node.viewName == viewName) {
        return node;
    }

    for (const child of node.children) {
        const found = findLayoutNode(child, viewName);
        if (found) {
            return found;
        }
    }
}

/**
 * @param {string} coords
 * @param {"width" | "height"} dimension
 */
function getLayoutSize(coords, dimension) {
    return Number(coords.match(new RegExp(`${dimension}: (-?\\d+)`))[1]);
}

describe("collected legend routing", () => {
    test("collects independent legends without merging their resolutions", async () => {
        const root = await createAndInitialize(
            {
                config: {
                    legend: {
                        disable: false,
                        layout: { right: { anchor: "end" } },
                    },
                },
                resolve: {
                    scale: { color: "independent" },
                    legend: { color: "collected" },
                },
                hconcat: [
                    {
                        ...makeColorUnit("first", "First"),
                        config: {
                            legend: {
                                layout: { right: { anchor: "middle" } },
                            },
                        },
                    },
                    makeColorUnit("second", "Second"),
                ],
            },
            ConcatView
        );
        const first = root.findDescendantByName("first");
        const second = root.findDescendantByName("second");

        expect(first.getLegendResolution("color")).not.toBe(
            second.getLegendResolution("color")
        );
        const [region] = getDirectLegendRegions(root);
        expect(getDirectLegendRegions(root)).toHaveLength(1);
        expect(
            getLegendViews(region).map((legend) => legend.legendProps.title)
        ).toEqual(["First", "Second"]);
        expect(region.getAnchor()).toBe("end");
    });

    test("collects one legend when the scale is shared", async () => {
        const root = await createAndInitialize(
            {
                config: { legend: { disable: false } },
                resolve: {
                    scale: { color: "shared" },
                    legend: { color: "collected" },
                },
                hconcat: [
                    makeColorUnit("first", "Shared"),
                    makeColorUnit("second", "Shared"),
                ],
            },
            ConcatView
        );
        const first = root.findDescendantByName("first");
        const second = root.findDescendantByName("second");

        expect(first.getLegendResolution("color")).toBe(
            second.getLegendResolution("color")
        );
        const [region] = getDirectLegendRegions(root);
        expect(getDirectLegendRegions(root)).toHaveLength(1);
        expect(getLegendViews(region)).toHaveLength(1);
    });

    test("uses the nearest collector and respects excluded barriers", async () => {
        const root = await createAndInitialize(
            {
                config: { legend: { disable: false } },
                resolve: { legend: { color: "collected" } },
                hconcat: [
                    {
                        name: "nearest",
                        resolve: { legend: { color: "collected" } },
                        vconcat: [makeColorUnit("nested", "Nested")],
                    },
                    {
                        name: "barrier",
                        resolve: { legend: { color: "excluded" } },
                        vconcat: [makeColorUnit("shielded", "Shielded")],
                    },
                    makeColorUnit("outer", "Outer"),
                ],
            },
            ConcatView
        );
        const nearest = /** @type {ConcatView} */ (
            root.findDescendantByName("nearest")
        );
        const nested = root.findDescendantByName("nested");
        const shielded = root.findDescendantByName("shielded");
        const outer = root.findDescendantByName("outer");

        expect(
            findLegendCollectionDeclaration(
                nested,
                nested.getLegendResolution("color").channel
            )
        ).toBe(nearest);
        expect(
            findLegendCollectionDeclaration(
                shielded,
                shielded.getLegendResolution("color").channel
            )
        ).toBeUndefined();
        expect(
            findLegendCollectionDeclaration(
                outer,
                outer.getLegendResolution("color").channel
            )
        ).toBe(root);

        expect(getLegendViews(getDirectLegendRegions(nearest)[0])).toHaveLength(
            1
        );
        expect(
            getLegendViews(getDirectLegendRegions(root).at(-1))
        ).toHaveLength(1);
    });

    test("collects an internally shared legend at an outer grid", async () => {
        const root = await createAndInitialize(
            {
                config: { legend: { disable: false } },
                resolve: { legend: { color: "collected" } },
                hconcat: [
                    {
                        name: "sharedGroup",
                        resolve: {
                            scale: { color: "shared" },
                            legend: { color: "shared" },
                        },
                        vconcat: [
                            makeColorUnit("first", "Shared"),
                            makeColorUnit("second", "Shared"),
                        ],
                    },
                ],
            },
            ConcatView
        );
        const sharedGroup = /** @type {ConcatView} */ (
            root.findDescendantByName("sharedGroup")
        );

        expect(getDirectLegendRegions(sharedGroup)).toHaveLength(0);
        expect(getLegendViews(getDirectLegendRegions(root)[0])).toHaveLength(1);
    });

    test("collects default channels while allowing a unit exclusion", async () => {
        const mixed = makeColorUnit("mixed", "Color", "top");
        const root = await createAndInitialize(
            {
                config: { legend: { disable: false } },
                resolve: { legend: { default: "collected" } },
                hconcat: [
                    {
                        ...mixed,
                        resolve: { legend: { size: "excluded" } },
                        encoding: {
                            ...mixed.encoding,
                            size: {
                                field: "value",
                                type: "quantitative",
                                legend: { title: "Size", orient: "right" },
                            },
                        },
                    },
                ],
            },
            ConcatView
        );

        const regions = getDirectLegendRegions(root);
        expect(regions.map((region) => region.orient).sort()).toEqual([
            "right",
            "top",
        ]);
        expect(
            getLegendViews(regions.find((region) => region.orient == "top"))
        ).toHaveLength(1);
        expect(
            getLegendViews(regions.find((region) => region.orient == "right"))
        ).toHaveLength(1);
    });

    test("sizes a collected bottom gradient against the destination grid", async () => {
        /** @returns {import("../../spec/view.js").UnitSpec} */
        const makeGradientUnit = (/** @type {string} */ name) => {
            return {
                name,
                width: 100,
                height: 80,
                data: {
                    values: [
                        { x: 0, value: 0 },
                        { x: 1, value: 10 },
                    ],
                },
                mark: "point",
                encoding: {
                    x: { field: "x", type: "quantitative", axis: null },
                    color: {
                        field: "value",
                        type: "quantitative",
                        legend: {
                            title: name,
                            orient: "bottom",
                            direction: "horizontal",
                        },
                    },
                },
            };
        };
        const layout = await specToLayout(
            {
                config: { legend: { disable: false } },
                spacing: 10,
                resolve: {
                    scale: { color: "independent" },
                    legend: { color: "collected" },
                },
                hconcat: [
                    makeGradientUnit("first"),
                    makeGradientUnit("second"),
                ],
            },
            {},
            Rectangle.create(0, 0, 240, 160)
        );
        const first = findLayoutNode(layout, "first");
        const region = findLayoutNode(layout, "legend_region_bottom");
        if (!first?.coords || !region?.coords) {
            throw new Error("Expected collected legend layout nodes");
        }

        expect(getLayoutSize(first.coords, "width")).toBe(100);
        expect(getLayoutSize(region.coords, "width")).toBe(240);
    });

    test("fails clearly when collection has no grid layout host", async () => {
        await expect(
            create(
                {
                    ...makeColorUnit("root", "Root"),
                    resolve: { legend: { color: "collected" } },
                },
                UnitView,
                { wrapRoot: false }
            )
        ).rejects.toThrow(
            'Legend collection for channel "color" declared at view "root" requires a GridView layout host.'
        );
    });

    test("initializes and refreshes an outer collector after nested mutations", async () => {
        const root = await createAndInitialize(
            {
                config: { legend: { disable: false } },
                resolve: { legend: { color: "collected" } },
                hconcat: [
                    {
                        name: "nested",
                        vconcat: [makeColorUnit("first", "First")],
                    },
                ],
            },
            ConcatView
        );
        const nested = /** @type {ConcatView} */ (
            root.findDescendantByName("nested")
        );

        await nested.addChildSpec(makeColorUnit("second", "Second"));
        const legends = getLegendViews(getDirectLegendRegions(root)[0]);
        expect(legends.map((legend) => legend.legendProps.title)).toEqual([
            "First",
            "Second",
        ]);
        // Both legends were rebuilt outside the mutated concat.
        expect(
            legends
                .flatMap((legend) => legend.getDescendants())
                .every((view) => view.isDataInitialized())
        ).toBe(true);

        await nested.moveChildAt(1, 0);
        expect(
            getLegendViews(getDirectLegendRegions(root)[0]).map(
                (legend) => legend.legendProps.title
            )
        ).toEqual(["Second", "First"]);

        await nested.removeChildAt(0);
        expect(
            getLegendViews(getDirectLegendRegions(root)[0]).map(
                (legend) => legend.legendProps.title
            )
        ).toEqual(["First"]);
    });
});

test("wrapped collected legends discard old indices when visible entries change", async () => {
    const root = await createAndInitialize(
        {
            config: {
                legend: {
                    disable: false,
                    layout: { bottom: { wrap: true, direction: "horizontal" } },
                },
            },
            resolve: {
                legend: { color: "collected" },
                scale: { color: "independent" },
            },
            vconcat: ["prediction", "pisa", "ism"].map((name) => ({
                ...makeColorUnit(name, name, "bottom"),
                encoding: {
                    x: { field: "value", type: "quantitative" },
                    color: {
                        field: "value",
                        type: "quantitative",
                        legend: {
                            orient: "bottom",
                            title: name,
                            gradientLength: 180,
                            direction: "horizontal",
                        },
                    },
                },
            })),
        },
        ConcatView
    );
    const [region] = getDirectLegendRegions(root);
    const legends = getLegendViews(region);
    expect(legends).toHaveLength(3);
    region.prepareLayoutSize(200, 100);
    const before = region.getPerpendicularSize();
    // A track can become hidden before the next layout pass updates wrapping.
    legends[1].setActivePredicate(() => false);
    expect(region.getPerpendicularSize()).toBeGreaterThan(0);
    region.prepareLayoutSize(200, 100);
    expect(region.getPerpendicularSize()).toBeLessThan(before);
    legends[1].setActivePredicate(() => true);
    expect(region.getPerpendicularSize()).toBeGreaterThan(0);
    region.prepareLayoutSize(200, 100);
    expect(region.getPerpendicularSize()).toBe(before);
});

test("new collected legends receive pointer routing only after their bounds are placed", async () => {
    const root = await createAndInitialize(
        {
            config: { legend: { disable: false } },
            resolve: { legend: { color: "collected" } },
            vconcat: [makeColorUnit("signal", "Signal", "bottom")],
        },
        ConcatView
    );
    try {
        const [region] = getDirectLegendRegions(root);
        const [legend] = getLegendViews(region);
        const hit = vi
            .spyOn(legend, "propagateInteraction")
            .mockImplementation(() => {});
        /** Query canvas coordinates through ordinary routing without wheel side effects.
         * @param {Point} point
         */
        const event = (point) =>
            new Interaction(point, {
                type: "wheelclaimprobe",
                sourceEvent: /** @type {WheelEvent} */ ({}),
            });
        expect(region.coords).toBeUndefined();
        expect(legend.coords).toBeUndefined();
        // Async mutations can expose a new region or a new legend inside an existing region.
        expect(() =>
            root.propagateInteraction(event(new Point(10, 10)))
        ).not.toThrow();
        expect(() =>
            region.propagateInteraction(event(new Point(10, 10)))
        ).not.toThrow();
        expect(hit).not.toHaveBeenCalled();

        renderToLayout(root, Rectangle.create(0, 0, 500, 300));
        const coords = legend.coords;
        root.propagateInteraction(
            event(
                new Point(
                    coords.x + coords.width / 2,
                    coords.y + coords.height / 2
                )
            )
        );
        expect(hit).toHaveBeenCalledOnce();
    } finally {
        root.disposeSubtree();
    }
});
