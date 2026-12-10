import {
    createAndInitialize,
    createHeadlessEngine,
    renderToLayout,
    specToLayout,
} from "./src/view/testUtils";
import { describe, expect, test } from "vitest";
import Rectangle from "./src/view/layout/rectangle.js";
import ConcatView from "./src/view/concatView.js";
import { calculateCanvasSize } from "./src/view/viewUtils.js";

import specPoint2D from "../../examples/core/marks/point/point2d.json";
import specComplexGridLayout from "../../examples/core/layout/grid/complex_grid_layout.json";
import specComplexGridLayout2 from "../../examples/core/layout/grid/complex_grid_layout2.json";
import specConcatPointsText from "../../examples/core/layout/grid/concat_points_text.json";
import specSharedAxisAtRoot from "../../examples/core/layout/grid/shared_axis_at_root.json";
import specCondensedConcat from "../../examples/core/layout/grid/condensed_concat.json";
import specConfigImportedTrack from "../../examples/core/config/config-imported-track.json";
import specConfigThemeComparisonBars from "../../examples/core/config/config-theme-comparison-bars.json";

/** @typedef {{ viewName: string, coords?: string, children: LayoutNode[] }} LayoutNode */

/**
 * @param {LayoutNode} node
 * @param {string} viewName
 * @returns {LayoutNode | undefined}
 */
function findLayoutNode(node, viewName) {
    if (node.viewName === viewName) {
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
 * @param {LayoutNode} node
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
function bounds(node) {
    const coords = node.coords;
    if (!coords) {
        throw new Error("Layout node has no coordinates: " + node.viewName);
    }

    /** @param {"x" | "y" | "width" | "height"} key */
    const read = (key) => {
        const match = coords.match(new RegExp(key + ": ([0-9.-]+)"));
        if (!match) {
            throw new Error("Coordinate not found: " + key);
        }
        return Number(match[1]);
    };

    return {
        x: read("x"),
        y: read("y"),
        width: read("width"),
        height: read("height"),
    };
}

describe("example layout", () => {
    test("paired square plots fill the width above a fixed-height chart", async () => {
        // Match the nesting and spacing of the paired UMAP page.
        const { view } = await createHeadlessEngine(
            {
                title: "Paired plots",
                padding: 10,
                spacing: 20,
                config: { legend: { disable: false } },
                data: {
                    values: [
                        { group: "A", score: 0 },
                        { group: "B", score: 100 },
                    ],
                },
                vconcat: [
                    {
                        spacing: 15,
                        resolve: {
                            scale: { color: "shared", size: "shared" },
                            legend: { color: "shared", size: "shared" },
                        },
                        legends: {
                            color: {
                                orient: "top",
                                title: "Cell groups used in the RNA analysis",
                            },
                            size: {
                                orient: "top",
                                title: "Absolute difference in classification scores",
                            },
                        },
                        hconcat: ["rna", "atac"].map((name) => ({
                            name,
                            mark: "point",
                            width: "container",
                            aspectRatio: 1,
                            encoding: {
                                color: {
                                    field: "group",
                                    type: "nominal",
                                    scale: { domain: ["A", "B"] },
                                },
                                size: {
                                    field: "score",
                                    type: "quantitative",
                                    scale: { domain: [0, 100] },
                                },
                            },
                        })),
                    },
                    {
                        name: "counts",
                        mark: "rect",
                        width: "container",
                        height: 160,
                    },
                ],
            },
            { contextOptions: { viewFactoryOptions: { wrapRoot: true } } }
        );

        const legendHeights = [];
        for (const width of [635, 1035, 195]) {
            const layout = renderToLayout(
                view,
                Rectangle.create(0, 0, width, calculateCanvasSize(view).height)
            );
            const rna = bounds(findLayoutNode(layout, "rna"));
            const atac = bounds(findLayoutNode(layout, "atac"));
            const counts = bounds(findLayoutNode(layout, "counts"));
            legendHeights.push(
                bounds(findLayoutNode(layout, "legend_region_top")).height
            );
            const side = (width - 20 - 15) / 2;

            expect(rna).toMatchObject({ width: side, height: side });
            expect(atac).toMatchObject({
                x: rna.x + side + 15,
                y: rna.y,
                width: side,
                height: side,
            });
            expect(counts).toMatchObject({
                y: rna.y + side + 20,
                width: width - 20,
                height: 160,
            });
            expect(calculateCanvasSize(view).height).toBe(counts.y + 170);
        }
        expect(legendHeights.at(-1)).toBeGreaterThan(legendHeights[1]);
    });

    test("a shorter ratio plot keeps its height in a shared row", async () => {
        const layout = await specToLayout({
            spacing: 10,
            hconcat: [
                { name: "square", mark: "point", width: 120, aspectRatio: 1 },
                {
                    name: "wideLayer",
                    layer: [{ name: "points", mark: "point" }],
                    width: 180,
                    aspectRatio: 2,
                },
            ],
        });

        const square = bounds(findLayoutNode(layout, "square"));
        const layer = bounds(findLayoutNode(layout, "wideLayer"));
        expect(square).toMatchObject({ width: 120, height: 120 });
        expect(layer).toMatchObject({ y: square.y, width: 180, height: 90 });
        expect(bounds(findLayoutNode(layout, "points"))).toEqual(layer);
    });

    test.each(["independent", "shared"])(
        "%s side legends leave room for the square on initial layout and resize",
        async (resolution) => {
            const view = await createAndInitialize(
                {
                    config: { legend: { disable: false } },
                    resolve: {
                        scale: { color: resolution, size: resolution },
                        legend: { color: resolution, size: resolution },
                    },
                    data: {
                        values: [
                            { group: "A long categorical label", score: 1 },
                            { group: "B", score: 20 },
                        ],
                    },
                    vconcat: [
                        {
                            name: "square",
                            width: "container",
                            aspectRatio: 1,
                            mark: "point",
                            encoding: {
                                color: { field: "group", type: "nominal" },
                                size: {
                                    field: "score",
                                    type: "quantitative",
                                    legend: {
                                        title: "Absolute difference in classification scores",
                                    },
                                },
                            },
                        },
                    ],
                },
                ConcatView
            );

            // A short plot still needs space for both side legends. Verify
            // that neither the initial canvas height nor a resize can wrap
            // them into columns that consume the plot's width.
            for (const width of [350, 235, 350]) {
                const layout = renderToLayout(
                    view,
                    Rectangle.create(
                        0,
                        0,
                        width,
                        calculateCanvasSize(view).height
                    )
                );
                const square = bounds(findLayoutNode(layout, "square"));
                const legend = bounds(
                    findLayoutNode(layout, "legend_region_right")
                );
                expect(square.width).toBeGreaterThan(0);
                expect(square.width).toBeCloseTo(square.height);
                expect(legend.x).toBeGreaterThan(square.x + square.width);
                expect(calculateCanvasSize(view).height).toBeGreaterThanOrEqual(
                    legend.y + legend.height
                );
            }
        }
    );

    test("a fixed-height sibling keeps its height with side legends", async () => {
        const layout = await specToLayout(
            {
                config: { legend: { disable: false } },
                vconcat: [
                    { mark: "point", width: "container", aspectRatio: 1 },
                    {
                        name: "fixed",
                        mark: "point",
                        width: "container",
                        height: 40,
                        encoding: {
                            color: {
                                field: "group",
                                type: "nominal",
                                scale: { domain: ["A", "B", "C"] },
                            },
                            size: { field: "score", type: "quantitative" },
                        },
                    },
                ],
            },
            {},
            Rectangle.create(0, 0, 750, 900)
        );

        expect(bounds(findLayoutNode(layout, "fixed")).height).toBe(40);
    });

    test("aspect-ratio plots keep their full size in vertical viewports", async () => {
        /** @type {import("./src/spec/view.js").UnitSpec} */
        const square = { mark: "point", width: "container", aspectRatio: 1 };
        const { view } = await createHeadlessEngine({
            padding: 0,
            spacing: 0,
            data: { values: [{}] },
            vconcat: [
                { ...square, name: "direct", viewportHeight: 65 },
                {
                    name: "scrolling",
                    viewportHeight: 75,
                    padding: 0,
                    spacing: 0,
                    vconcat: [
                        { ...square, name: "nested" },
                        { mark: "rect", width: "container", height: 30 },
                    ],
                },
                { name: "below", mark: "rect", width: "container", height: 20 },
            ],
        });

        for (const width of [40, 120, 200]) {
            const layout = renderToLayout(
                view,
                Rectangle.create(0, 0, width, 160)
            );
            expect(bounds(findLayoutNode(layout, "direct"))).toMatchObject({
                width,
                height: width,
            });
            expect(bounds(findLayoutNode(layout, "nested"))).toMatchObject({
                y: 65,
                width,
                height: width,
            });
            expect(bounds(findLayoutNode(layout, "scrolling")).height).toBe(
                width + 30
            );
            expect(bounds(findLayoutNode(layout, "below")).y).toBe(140);
        }
    });

    test("aspect ratio requires a valid ratio and an independently arranged plot", async () => {
        await expect(
            specToLayout({ mark: "point", width: 100, aspectRatio: 0 })
        ).rejects.toThrow("aspectRatio must be a positive, finite number");
        await expect(
            specToLayout({
                mark: "point",
                width: 100,
                height: 50,
                aspectRatio: 1,
            })
        ).rejects.toThrow(
            "aspectRatio requires an explicit width and an omitted height"
        );
        await expect(
            specToLayout({
                layer: [{ mark: "point", width: 100, aspectRatio: 1 }],
            })
        ).rejects.toThrow(
            "aspectRatio requires a plot nested only in concatenations"
        );
    });

    test("aspect-ratio plots reject horizontal viewports", async () => {
        /** @type {import("./src/spec/view.js").UnitSpec} */
        const square = { mark: "point", width: 120, aspectRatio: 1 };
        await expect(
            specToLayout({ ...square, viewportWidth: 60 })
        ).rejects.toThrow("without viewportWidth on the plot or its ancestors");
        await expect(
            specToLayout({ viewportWidth: 60, vconcat: [square] })
        ).rejects.toThrow("without viewportWidth on the plot or its ancestors");
    });

    test("point plot reserves space beside the plot for its legend", async () => {
        const layout = await specToLayout(specPoint2D);
        const plot = bounds(findLayoutNode(layout, "grid0"));
        const legend = bounds(findLayoutNode(layout, "legend_region_right"));

        expect(plot).toMatchObject({ width: 300, height: 300 });
        expect(legend.x).toBe(plot.x + plot.width + 18);
        expect(legend.height).toBeGreaterThan(0);
        expect(legend.height).toBeLessThanOrEqual(plot.height);
    });

    test("nested grid rows stay inside their column", async () => {
        const layout = await specToLayout(specComplexGridLayout);
        const leftNode = layout.children.find(
            (node) => node.viewName === "leftColumn"
        );
        const left = bounds(leftNode);
        const right = bounds(
            layout.children.find((node) => node.viewName === "rightPlot")
        );
        const nested = bounds(findLayoutNode(leftNode, "bottomRow"));

        expect(right.x).toBeGreaterThan(left.x + left.width);
        expect(nested.x).toBeGreaterThanOrEqual(left.x);
        expect(nested.x + nested.width).toBeLessThanOrEqual(
            left.x + left.width
        );
        expect(nested.y).toBeGreaterThan(left.y);
    });

    test("two nested grid columns align and retain opposite axes", async () => {
        const layout = await specToLayout(specComplexGridLayout2);
        const left = findLayoutNode(layout, "left");
        const right = findLayoutNode(layout, "right");
        const leftBounds = bounds(left);
        const rightBounds = bounds(right);

        expect(rightBounds.x).toBe(leftBounds.x + leftBounds.width + 10);
        expect(rightBounds.y).toBe(leftBounds.y);
        expect(rightBounds.height).toBe(leftBounds.height);
        expect(findLayoutNode(left, "axis_top")).toBeDefined();
        expect(findLayoutNode(right, "axis_right")).toBeDefined();
    });

    test("shared x axis keeps point and text tracks aligned", async () => {
        const layout = await specToLayout(specConcatPointsText);
        const points = bounds(findLayoutNode(layout, "Points"));
        const text = bounds(findLayoutNode(layout, "Text"));

        expect(text.x).toBe(points.x);
        expect(text.width).toBe(points.width);
        expect(text.y).toBe(points.y + points.height + 10);
        expect(
            layout.children.filter((node) => node.viewName === "axis_bottom")
        ).toHaveLength(1);
    });

    test("a root-level shared axis spans both tracks", async () => {
        const layout = await specToLayout(specSharedAxisAtRoot);
        const upper = bounds(findLayoutNode(layout, "grid0"));
        const lower = bounds(findLayoutNode(layout, "grid1"));
        const axes = layout.children.filter(
            (node) => node.viewName === "axis_bottom"
        );

        expect(axes).toHaveLength(1);
        expect(bounds(axes[0])).toMatchObject({
            x: upper.x,
            width: upper.width,
        });
        expect(lower.x).toBe(upper.x);
        expect(lower.y).toBe(upper.y + upper.height + 10);
        expect(bounds(axes[0]).y).toBe(lower.y + lower.height);
    });

    test("zero-spacing concat keeps three tracks adjacent", async () => {
        const layout = await specToLayout(specCondensedConcat);
        const rows = ["grid0", "grid1", "grid2"].map((name) =>
            bounds(findLayoutNode(layout, name))
        );

        expect(rows.map((row) => row.x)).toEqual([
            rows[0].x,
            rows[0].x,
            rows[0].x,
        ]);
        expect(rows.map((row) => row.width)).toEqual([
            rows[0].width,
            rows[0].width,
            rows[0].width,
        ]);
        expect(
            Math.abs(rows[1].y - rows[0].y - rows[0].height)
        ).toBeLessThanOrEqual(1);
        expect(
            Math.abs(rows[2].y - rows[1].y - rows[1].height)
        ).toBeLessThanOrEqual(1);
    });

    test("imported tracks occupy separate aligned rows", async () => {
        const layout = await specToLayout(specConfigImportedTrack);
        const first = bounds(findLayoutNode(layout, "track-a"));
        const second = bounds(findLayoutNode(layout, "track-b"));

        expect(second.x).toBe(first.x);
        expect(second.width).toBe(first.width);
        expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
    });

    test("theme comparison aligns bars and scatter panels", async () => {
        const layout = await specToLayout(specConfigThemeComparisonBars);
        const bars = ["genomespy-bars", "vegalite-like-bars"].map((name) =>
            bounds(findLayoutNode(layout, name))
        );
        const scatter = ["genomespy-scatter", "vegalite-like-scatter"].map(
            (name) => bounds(findLayoutNode(layout, name))
        );

        expect(bars[0].y).toBe(bars[1].y);
        expect(scatter[0].y).toBe(scatter[1].y);
        expect(scatter.map((panel) => panel.x)).toEqual(
            bars.map((panel) => panel.x)
        );
        expect(scatter[0].y).toBeGreaterThan(bars[0].y + bars[0].height);
    });
});
