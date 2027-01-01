// @vitest-environment jsdom
import { expect, onTestFinished, test } from "vitest";
import example from "../../../../../examples/core/layout/grid/grid_extent.json" with { type: "json" };
import { resolveCoreBaseConfig } from "../../config/resolveConfig.js";
import ConcatView from "../../view/concatView.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import Rectangle from "../../view/layout/rectangle.js";
import {
    createBroadcastingTestViewContext,
    renderToLayout,
} from "../../view/testUtils.js";
import { createSvg } from "./index.js";

/** @param {import("../../spec/root.js").RootSpec} spec */
async function createStack(spec) {
    const context = createBroadcastingTestViewContext({ wrapRoot: false });
    const config = resolveCoreBaseConfig();
    context.getBaseConfig = () => config;
    const { view } = await createHeadlessEngine(spec, { context });
    if (!(view instanceof ConcatView)) throw new Error("Expected a stack");
    onTestFinished(() => view.disposeSubtree());
    return {
        view,
        draw: async () => {
            // Tick sources consume the completed layout.
            renderToLayout(view, Rectangle.create(0, 0, 600, 300));
            context.emitBroadcast(view, "layoutComputed");
            await view.paramRuntime.whenPropagated();
            return createSvg({
                viewRoot: view,
                logicalWidth: 600,
                logicalHeight: 300,
            }).svg;
        },
    };
}

test("the nested example paints one continuous line per tick behind the data", async () => {
    const { draw } = await createStack(
        /** @type {import("../../spec/root.js").RootSpec} */ (example)
    );
    const svg = await draw();
    const lines = Array.from(
        svg.querySelectorAll('[data-name="grid_lines"] line')
    );
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map((l) => l.getAttribute("x1"))).toEqual(
        Array.from(svg.querySelectorAll('[data-name="ticks"] line'), (l) =>
            l.getAttribute("x1")
        )
    );
    expect(
        Math.abs(+lines[0].getAttribute("y2") - +lines[0].getAttribute("y1"))
    ).toBeGreaterThan(80);
    expect(
        lines[0].compareDocumentPosition(
            svg.querySelector('[data-mark-type="point"]')
        ) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
});

test("a spanning grid keeps its host parameter when the track count changes", async () => {
    const plot = /** @type {const} */ ({
        height: 40,
        data: { values: [{ x: 1 }, { x: 2 }] },
        mark: "point",
        encoding: { x: { field: "x", type: "quantitative" } },
    });
    const { view, draw } = await createStack({
        params: [{ name: "ink", value: "blue" }],
        config: {
            axisX: {
                grid: true,
                gridExtent: "container",
                gridColor: { expr: "ink" },
            },
        },
        resolve: { axis: { x: "shared" } },
        vconcat: [{ ...plot, params: [{ name: "ink", value: "red" }] }],
    });
    const color = async () =>
        (await draw())
            .querySelector('[data-name="grid_lines"] [data-mark-type="rule"]')
            .getAttribute("stroke");
    expect(await color()).toBe("blue");
    await view.addChildSpec(plot);
    expect(await color()).toBe("blue");
    await view.removeChildAt(1);
    expect(await color()).toBe("blue");
});

test("chromosome lines and alternating fills span tracks without a tick grid", async () => {
    const { draw } = await createStack({
        genomes: {
            demo: {
                contigs: [
                    { name: "chr1", size: 500 },
                    { name: "chr2", size: 500 },
                ],
            },
        },
        assembly: "demo",
        resolve: { axis: { x: "shared" } },
        scales: { x: { type: "locus" } },
        axes: {
            x: {
                gridExtent: "container",
                grid: false,
                chromGrid: true,
                chromGridFillOdd: "beige",
            },
        },
        data: {
            values: [
                { chrom: "chr1", pos: 100 },
                { chrom: "chr2", pos: 200 },
            ],
        },
        encoding: { x: { type: "locus", chrom: "chrom", pos: "pos" } },
        vconcat: [
            { mark: "point", height: 40 },
            { mark: "point", height: 40 },
        ],
    });
    const svg = await draw();
    expect(svg.querySelectorAll('[data-name="chromosome_lines"]')).toHaveLength(
        1
    );
    expect(svg.querySelectorAll('[data-name="chromosome_fill"]')).toHaveLength(
        1
    );
    expect(svg.querySelector('[data-name="grid_lines"]')).toBeNull();
});

test("a styled index scale on quantitative data shares ticks with its minor-only grid", async () => {
    const { view, draw } = await createStack({
        config: {
            style: {
                ruler: {
                    tickSize: 8,
                    minorTicks: true,
                    minorTickDivisions: 2,
                    minorTickSize: 3,
                    minorTickColor: "teal",
                    minorGrid: true,
                    minorGridColor: "purple",
                    minorGridWidth: 2,
                },
            },
        },
        resolve: { axis: { x: "shared" } },
        axes: {
            x: {
                style: "ruler",
                gridExtent: "container",
                tickCount: 2,
                extraValues: [5],
            },
        },
        encoding: {
            x: {
                field: "x",
                type: "quantitative",
                scale: { type: "index", domain: [0, 19] },
            },
        },
        vconcat: [{ mark: "point", height: 80, data: { values: [{ x: 1 }] } }],
    });
    const svg = await draw();
    const lines = Array.from(svg.querySelectorAll('[data-name="ticks"] line'));
    // SVG y increases downward, so outward ticks on the bottom axis are positive.
    expect(
        lines.map((line) => +line.getAttribute("y2") - +line.getAttribute("y1"))
    ).toEqual([8, 8, 8, 3]);
    const grids = Array.from(
        svg.querySelectorAll('[data-name="grid_lines"] line')
    );
    expect(grids.map((line) => line.getAttribute("x1"))).toEqual(
        lines
            .filter((line) => line.getAttribute("stroke") === "teal")
            .map((line) => line.getAttribute("x1"))
    );
    expect(grids).toHaveLength(1);
    expect(grids[0].getAttribute("stroke")).toBe("purple");
    expect(grids[0].getAttribute("stroke-width")).toBe("2");
    expect(grids[0].getAttribute("stroke-opacity")).toBe("0.5");
    expect(
        Array.from(
            svg.querySelectorAll('[data-name="labels_main"] text'),
            (node) => node.textContent
        )
    ).toEqual(["0", "5", "10"]);

    const guides = view
        .getDescendants()
        .filter((v) => v.name === "grid_lines" || v.name === "axis_bottom");
    expect(guides).toHaveLength(2);
    expect(guides[0].getDataSource()).toBeDefined();
    expect(guides[0].getDataSource()).toBe(guides[1].getDataSource());
});
