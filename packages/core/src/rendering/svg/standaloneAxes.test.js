// @vitest-environment jsdom

import { expect, test } from "vitest";
import scaleBarSpec from "../../../../../examples/docs/grammar/scale/scale-bar.json" with { type: "json" };
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import { resolveCoreBaseConfig } from "../../config/resolveConfig.js";
import { createSvg } from "./index.js";
import AxisView from "../../view/axisView.js";
import Genome from "../../genome/genome.js";

/** @param {import("../../spec/root.js").RootSpec} spec */
async function createPlot(spec) {
    /** @type {Set<(message: import("../../view/view.js").BroadcastMessage) => void>} */
    const listeners = new Set();
    const { view } = await createHeadlessEngine(spec, {
        contextOptions: {
            baseConfig: resolveCoreBaseConfig(spec.theme),
            viewFactoryOptions: { wrapRoot: true },
            addBroadcastListener: (type, listener) => {
                if (type === "layoutComputed") listeners.add(listener);
            },
            removeBroadcastListener: (type, listener) => {
                if (type === "layoutComputed") listeners.delete(listener);
            },
        },
    });
    return {
        view,
        render: async () => {
            const draw = () =>
                createSvg({
                    viewRoot: view,
                    logicalWidth: 400,
                    logicalHeight: 160,
                }).svg;
            // Tick and label sources refresh after the browser publishes settled layout.
            draw();
            view.visit((child) =>
                child.handleBroadcast({ type: "layoutComputed" })
            );
            for (const listener of listeners)
                listener({ type: "layoutComputed" });
            await view.paramRuntime.whenPropagated();
            return draw();
        },
    };
}

/** @param {Element} svg */
function labels(svg) {
    return Array.from(svg.querySelectorAll("text"), (element) =>
        element.textContent.trim()
    );
}

test("a theme can switch just the signal axis to endpoint labels", async () => {
    const frames = ["+2", "+1", "+0", "−0", "−1", "−2"];
    const { view, render } = await createPlot({
        config: [
            {
                style: {
                    standard: { grid: true, tickCount: 3 },
                    "signal-axis": { style: "standard", title: "Signal" },
                },
            },
            { style: { "signal-axis": { style: "igv-axis" } } },
        ],
        data: { values: [{ lane: "+0" }] },
        resolve: { scale: { y: "independent" }, axis: { y: "independent" } },
        hconcat: [
            {
                mark: "point",
                scales: { y: { type: "linear", domain: [0, 100] } },
                axes: { y: { style: "signal-axis", title: null } },
            },
            {
                mark: "point",
                encoding: {
                    y: {
                        field: "lane",
                        type: "ordinal",
                        scale: { domain: frames },
                        axis: { title: null },
                    },
                },
            },
            {
                mark: "point",
                scales: {
                    x: { type: "linear", domain: [0, 10] },
                    y: { type: "linear", domain: [0, 10] },
                },
                axes: {
                    x: { title: "Time", tickCount: 3 },
                    y: { orient: "right", title: "Value", tickCount: 3 },
                },
            },
        ],
    });
    try {
        const svg = await render();
        const [score, lanes] = svg.querySelectorAll('[data-name="axis_left"]');
        expect(labels(score)).toEqual(["0", "100"]);
        expect(labels(lanes)).toEqual(frames);
        expect(svg.querySelector('[data-name="grid_lines"] line')).toBeNull();
        expect(labels(svg.querySelector('[data-name="axis_bottom"]'))).toEqual(
            expect.arrayContaining(["Time", "5"])
        );
        expect(labels(svg.querySelector('[data-name="axis_right"]'))).toEqual(
            expect.arrayContaining(["Value", "5"])
        );
    } finally {
        view.disposeSubtree();
    }
});

test("a standalone locus axis and scale bar update together on zoom", async () => {
    const { view, render } = await createPlot({
        .../** @type {import("../../spec/root.js").RootSpec} */ (scaleBarSpec),
        name: "plot",
    });
    try {
        const plot = view
            .getDescendants()
            .find((child) => child.name === "plot");
        const scale = plot.getScaleResolution("x");
        // Chromosome 2 checks that tick labels use chromosome-local positions.
        const start = new Genome({ name: "hg38" }).toContinuous("chr2", 0);

        for (const [span, barLabel, axisLabel] of /** @type {const} */ ([
            [20_000_000, "10 Mb", "5.00M"],
            [40_000, "20 kb", "10,000"],
            [40, "20 bp", "10"],
        ])) {
            await scale.zoomTo([start, start + span]);
            const svg = await render();
            expect(
                svg.querySelector('[data-name="scale-label"] text')?.textContent
            ).toBe(barLabel);
            expect(labels(svg)).toContain(axisLabel);
            expect(
                svg.querySelector('[data-name="chromosome_labels"] text')
                    ?.textContent
            ).toBe("chr2");
        }
    } finally {
        view.disposeSubtree();
    }
});

test("a view-level scale does not create an axis by itself", async () => {
    const { view } = await createPlot({
        scales: { x: { type: "linear", domain: [0, 10] } },
        data: { values: [{}] },
        mark: { type: "text", text: "Scale only" },
    });
    try {
        expect(
            view
                .getDescendants()
                .filter((descendant) => descendant instanceof AxisView)
        ).toHaveLength(0);
    } finally {
        view.disposeSubtree();
    }
});

test("a typed shared scale does not add an axis beside independent child axes", async () => {
    const { view } = await createPlot({
        scales: { x: { type: "linear", domain: [0, 10] } },
        resolve: {
            scale: { x: "shared" },
            axis: { x: "independent" },
        },
        vconcat: [
            {
                name: "axis-hidden",
                data: { values: [{ x: 1 }] },
                mark: "point",
                encoding: {
                    x: { field: "x", type: "quantitative", axis: null },
                },
            },
            {
                name: "axis-visible",
                data: { values: [{ x: 2 }] },
                mark: "point",
                encoding: {
                    x: { field: "x", type: "quantitative" },
                },
            },
        ],
    });
    try {
        const axes = view
            .getDescendants()
            .filter((descendant) => descendant instanceof AxisView);

        expect(axes).toHaveLength(1);
        expect(axes[0].dataParent.name).toBe("axis-visible");
    } finally {
        view.disposeSubtree();
    }
});

test("an empty container's shared axis survives track replacement and follows zoom", async () => {
    const { view, render } = await createPlot({
        name: "tracks",
        scales: { x: { type: "linear", domain: [0, 100], zoom: true } },
        axes: { x: { title: "Position", values: [0, 20, 40, 100] } },
        resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
        vconcat: [],
    });
    const container =
        /** @type {import("../../view/concatView.js").default} */ (
            view.getDescendants().find((child) => child.name === "tracks")
        );
    try {
        const axis = container.getAxisResolution("x");
        const scale = axis.scaleResolution;
        expect(labels(await render())).toEqual(
            expect.arrayContaining(["Position", "0", "100"])
        );
        await scale.zoomTo([20, 40]);
        expect(labels(await render())).toEqual(
            expect.arrayContaining(["20", "40"])
        );
        expect(labels(await render())).not.toContain("100");

        // The shared axis belongs to the container, even between successive tracks.
        for (let i = 0; i < 2; i++) {
            await container.addChildSpec({
                data: { values: [{ x: 30 }] },
                mark: "point",
                encoding: { x: { field: "x", type: "quantitative" } },
            });
            expect(container.getAxisResolution("x")).toBe(axis);
            expect((await render()).querySelectorAll("circle")).toHaveLength(1);
            await container.removeChildAt(0);
            expect(container.getAxisResolution("x")).toBe(axis);
            expect(scale.getDomain()).toEqual([20, 40]);
            expect(labels(await render())).toEqual(
                expect.arrayContaining(["Position", "20", "40"])
            );
        }
    } finally {
        view.disposeSubtree();
    }
    expect(container.getAxisResolution("x")).toBeUndefined();
});

test("independent declared scales draw separate axes", async () => {
    const { view, render } = await createPlot({
        resolve: {
            scale: { x: "independent" },
            axis: { x: "independent" },
        },
        vconcat: [10, 100].map((end) => ({
            height: 30,
            scales: { x: { type: "linear", domain: [0, end] } },
            axes: { x: { title: "Range " + end, values: [0, end] } },
            data: { values: [{}] },
            mark: "point",
        })),
    });
    try {
        expect(labels(await render())).toEqual(
            expect.arrayContaining(["Range 10", "Range 100", "10", "100"])
        );
    } finally {
        view.disposeSubtree();
    }
});

test("inferred scales release their axes and allow replacement", async () => {
    const { view, render } = await createPlot({
        name: "tracks",
        resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
        vconcat: [],
    });
    const container =
        /** @type {import("../../view/concatView.js").default} */ (
            view.getDescendants().find((child) => child.name === "tracks")
        );
    try {
        for (const title of ["First", "Replacement"]) {
            await container.addChildSpec({
                data: { values: [{ x: 5 }] },
                mark: "point",
                encoding: { x: { field: "x", type: "quantitative", title } },
            });
            expect(labels(await render())).toContain(title);
            await container.removeChildAt(0);
            expect(container.getScaleResolution("x")).toBeUndefined();
            expect(container.getAxisResolution("x")).toBeUndefined();
            expect(labels(await render())).not.toContain(title);
        }
    } finally {
        view.disposeSubtree();
    }
});

test("independent declared scales cannot share an axis", async () => {
    await expect(
        createPlot({
            resolve: { scale: { x: "independent" }, axis: { x: "shared" } },
            vconcat: [10, 100].map((end) => ({
                scales: { x: { type: "linear", domain: [0, end] } },
                axes: { x: {} },
                data: { values: [{}] },
                mark: "point",
            })),
        })
    ).rejects.toThrow("Shared axes must have a shared scale!");
});

test("a shared axis rejects a scale declared below its placement host", async () => {
    await expect(
        createPlot({
            resolve: { axis: { x: "shared" } },
            vconcat: [
                {
                    scales: { x: { type: "linear", domain: [0, 100] } },
                    axes: { x: {} },
                    resolve: { axis: { x: "shared" } },
                    vconcat: [],
                },
            ],
        })
    ).rejects.toThrow(
        "Declare or share the x scale at the axis host or an ancestor."
    );
});

test.each(["unit", "layer"])(
    "a standalone %s view uses its declared scale for position ticks",
    async (composition) => {
        const mark = { mark: /** @type {const} */ ("point") };
        const { view, render } = await createPlot({
            name: "plot",
            scales: { x: { type: "locus" } },
            axes: { x: {} },
            resolve: { scale: { x: "shared" }, axis: { x: "shared" } },
            data: { values: [{}] },
            ...(composition === "unit" ? mark : { layer: [mark] }),
        });
        try {
            const plot = view
                .getDescendants()
                .find((child) => child.name === "plot");
            const scale = plot.getScaleResolution("x");
            await scale.zoomTo([0, 1000000]);
            const svg = await render();
            expect(scale.getAxisLength()).toBeGreaterThan(0);
            expect(labels(svg)).toContain("200,000");
            // The implicit wrapper must not create a second scale for the guides.
            expect(view.getScaleResolution("x")).toBeUndefined();
        } finally {
            view.disposeSubtree();
        }
    }
);
