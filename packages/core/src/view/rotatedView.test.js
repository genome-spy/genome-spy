// @vitest-environment jsdom
import { getMarkXIndexScaleResolution } from "../rendering/xIndex/markXIndex.js";
import Interaction from "../utils/interaction.js";
import Point from "./layout/point.js";
import { getZoomableResolutions } from "./gridView/zoomNavigationUtils.js";
import { intervalSelection } from "../selection/index.js";
import UnitView from "./unitView.js";
import histogram from "../../../../examples/core/vertical-tracks/marginal-histograms.json" with { type: "json" };
import refseq from "../../../../examples/docs/examples/genomic-data/scored-refSeq-genes.json" with { type: "json" };
import { expect, test, vi } from "vitest";
import { createHeadlessEngine, createTestViewContext } from "./testUtils.js";
import { createSvg } from "../rendering/svg/index.js";
import SurroundView from "./surroundView.js";
import ConcatView from "./concatView.js";

import { INTERNAL_DEFAULT_CONFIG } from "../config/defaultConfig.js";
import { resolveBaseConfig } from "../config/resolveConfig.js";
import { DEFAULT_THEME_NAME, resolveThemeSelection } from "../config/themes.js";

const baseConfig = resolveBaseConfig({
    defaultConfig: INTERNAL_DEFAULT_CONFIG,
    builtInTheme: resolveThemeSelection(DEFAULT_THEME_NAME),
});

/** @param {import("../spec/root.js").RootSpec} spec */
async function createTrackHost(spec) {
    const context = createTestViewContext({}, { baseConfig });
    const { view } = await createHeadlessEngine(spec, { context });
    if (!(view instanceof ConcatView || view instanceof SurroundView))
        throw new Error("Missing host");
    const render = async (width = 240, height = 700) => {
        const draw = () =>
            createSvg({
                viewRoot: view,
                logicalWidth: width,
                logicalHeight: height,
            }).svg;
        draw();
        view.visit((child) => {
            child.handleBroadcast({ type: "layoutComputed" });
        });
        await view.paramRuntime.whenPropagated();
        return draw();
    };
    return { view, render };
}

test("a local expression follows physical y and the actual frame through resize and zoom", async () => {
    const { view, render } = await createTrackHost({
        templates: {
            track: {
                name: "inner",
                height: 40,
                params: [
                    {
                        name: "ratio",
                        expr: "span(domain('x')) * height / width",
                    },
                ],
                data: { values: [{ pos: 9, lane: 0.2 }] },
                mark: { type: "point", clip: true },
                encoding: {
                    x: { field: "pos", type: "quantitative", axis: null },
                    y: {
                        field: "lane",
                        type: "quantitative",
                        scale: { domain: [0, 1] },
                        axis: null,
                    },
                },
            },
        },
        scales: { y: { type: "linear", domain: [0, 10], zoom: true } },
        spec: {
            name: "matrix",
            data: { values: [{}] },
            mark: "point",
            encoding: { y: { datum: 1, type: "quantitative", axis: null } },
        },
        surround: {
            left: [
                {
                    name: "physical",
                    import: { template: "track" },
                    transpose: true,
                },
            ],
        },
    });
    const track = view.findDescendantByName("inner");
    const physical = view.findDescendantByName("physical");
    const scale = view.findDescendantByName("matrix").getScaleResolution("y");
    const svg = await render();
    // The local x position exceeds the physical canvas width. Culling must use
    // local bounds too, even though the group is transformed only on output.
    const group = svg.querySelector('[data-name="inner"]');
    expect(group.closest("[transform]").getAttribute("transform")).toBe(
        "translate(0 700) rotate(-90)"
    );
    expect(+group.querySelector("circle").getAttribute("cx")).toBe(630);
    const clip = group
        .querySelector("[clip-path]")
        .getAttribute("clip-path")
        .slice(4, -1);
    expect(svg.querySelector(clip + " rect").getAttribute("width")).toBe("700");
    expect(track.getScaleResolution("x")).toBe(scale);
    expect(physical.coords.width).toBe(40);
    expect(track.layoutCoords.width).toBe(physical.coords.height);
    expect(track.coords.height).toBe(physical.coords.height);
    expect(scale.getAxisLength()).toBe(physical.coords.height);
    expect(track.paramRuntime.getValue("ratio")).toBeCloseTo(
        (10 * 40) / physical.coords.height
    );
    const targets = getZoomableResolutions(physical);
    expect(targets.x.size).toBe(0);
    expect(targets.y).toEqual(new Set([scale]));
    // Screen y=175 is three quarters of the way up the locus.
    if (!(track instanceof UnitView)) throw new Error("Missing track");
    view.context.getCurrentHover = () => ({
        mark: track.mark,
        datum: { pos: 9, lane: 0.2 },
        uniqueId: 1,
    });
    const point = new Point(8, 175);
    const wheel = new WheelEvent("wheel", { deltaY: -300, cancelable: true });
    const claim = new Interaction(point, {
        type: "wheelclaimprobe",
        sourceEvent: wheel,
    });
    view.propagateInteraction(claim);
    expect(claim.wheelOwner).toBe(physical);
    view.propagateInteraction(new Interaction(point, wheel));
    expect(scale.getDomain()).toEqual([3.75, 8.75]);
    await render(220, 500);
    expect(scale.getAxisLength()).toBe(physical.coords.height);
    expect(track.paramRuntime.getValue("ratio")).toBeCloseTo(
        (5 * 40) / physical.coords.height
    );
});

test("original RefSeq pipeline remains horizontal", async () => {
    const values = ["-", "+"].map((strand, i) => ({
        chrom: "chr1",
        start: 1000 + 7000 * i,
        length: 1500,
        exons: "0,500,500,500",
        strand,
        symbol: "Gene" + i,
        score: 1,
    }));
    const genes = /** @type {import("../spec/view.js").LayerSpec} */ (
        /** @type {unknown} */ ({ ...refseq, data: { values } })
    );
    const { view, render } = await createTrackHost({
        assembly: "hg38",
        templates: { genes },
        params: [{ name: "position", ruler: { encodings: ["y"] } }],
        scales: { y: { type: "locus", domain: [0, 10000] } },
        hconcat: [
            { name: "side", import: { template: "genes" }, transpose: true },
        ],
    });
    const svg = await render();
    expect(
        Array.from(
            svg.querySelectorAll('[data-name="side"] text'),
            (el) => el.textContent
        )
    ).toContain("chr1");
    const arrows = view.findDescendantByName("arrows");
    expect(view.findDescendantByName("side").coords.width).toBe(69);
    expect(arrows.getScaleResolution("y").getScale().domain()).toEqual([0, 3]);
    const labels = svg.querySelectorAll('[data-name="labels"] text');
    const glyphs = svg.querySelectorAll('[data-name="arrows"] path');
    // Compare the tip of each triangle with its horizontal label anchor.
    const offsets = Array.from(glyphs, (glyph, i) => {
        const tip = +glyph.getAttribute("d").match(/M ([-.0-9]+)/)[1];
        const anchor = +labels[i]
            .getAttribute("transform")
            .match(/translate\(([.0-9]+)/)[1];
        return tip - anchor;
    });
    expect(offsets[0]).toBeLessThan(0);
    expect(offsets[1]).toBeGreaterThan(0);
    const exons = view.findDescendantByName("exons");
    if (!(exons instanceof UnitView)) throw new Error("Missing exons");
    expect(getMarkXIndexScaleResolution(exons.mark)).toBe(
        view.getScaleResolution("y")
    );
    expect(arrows.getScaleResolution("x")).toBe(view.getScaleResolution("y"));
    expect(svg.querySelectorAll('[data-name="exons"] rect')).toHaveLength(4);
    expect(svg.querySelectorAll('[data-name="labels"] text')).toHaveLength(2);
    expect(arrows.getOpacity()).toBe(1);
    await view.getScaleResolution("y").zoomTo([0, 200000000], false);
    await render();
    expect(arrows.getOpacity()).toBe(0);
});

test("marginal histograms share inferred domains and see the outer xy brush", async () => {
    const values = [
        [39, 17.1],
        [39.5, 18.3],
        [39, 21],
        [51, 17.4],
    ].map(([length, depth]) => ({
        "Beak Length (mm)": length,
        "Beak Depth (mm)": depth,
    }));
    const fixed = structuredClone(histogram.templates.bars);
    Object.assign(fixed.encoding.y.scale, { reverse: false });
    const right = {
        ...histogram.surround.left,
        views: ["bars", "fixed"].map((template) => ({
            name: template,
            import: { template },
            transpose: true,
        })),
    };
    const { view, render } = await createTrackHost(
        /** @type {import("../spec/root.js").RootSpec} */ (
            /** @type {unknown} */ ({
                ...histogram,
                data: { values },
                templates: { ...histogram.templates, fixed },
                surround: { ...histogram.surround, right },
            })
        )
    );
    const svg = await render(640, 450);
    const side = view.findDescendantByName("depth-histogram");
    const center = view.findDescendantByName("beaks");
    expect(side.coords.y).toBe(center.coords.y);
    expect(side.coords.height).toBe(center.coords.height);
    // Local y becomes screen x. Zero sits at the right edge, with the
    // counter-rotated frequency labels above the bars.
    const ticks = Array.from(
        svg.querySelectorAll('[data-name="depth-histogram"] text')
    );
    const zero = ticks.find((tick) => Number(tick.textContent) === 0);
    const transform = zero
        .getAttribute("transform")
        .match(/translate\(([.0-9]+) ([.0-9]+)\) rotate\(90\)/);
    expect(+transform[1]).toBeGreaterThan(side.coords.height);
    expect(+transform[2]).toBe(side.coords.width);
    const selected = side
        .getDescendants()
        .find((child) => child.name === "selected");
    expect(selected.getScaleResolution("x")).toBe(
        center.getScaleResolution("y")
    );
    expect(
        Array.from(selected.getDataReadout().getData(), (row) => [
            row.start,
            row.count,
        ])
    ).toEqual([
        [17, 1],
        [18, 1],
    ]);
    const bars = svg.querySelectorAll(
        '[data-name="depth-histogram"] [data-name="selected"] rect'
    );
    expect(bars).toHaveLength(2);
    for (const bar of bars) {
        expect(
            +bar.getAttribute("y") + +bar.getAttribute("height")
        ).toBeCloseTo(side.coords.width, 0);
    }
    // Reusing the template across sides must preserve the shared position scale.
    for (const name of ["bars", "fixed"]) {
        const track = view.findDescendantByName(name);
        const mark = track
            .getDescendants()
            .find((child) => child.name === "selected");
        expect(mark.getScaleResolution("x")).toBe(
            center.getScaleResolution("y")
        );
        const bar = svg.querySelector(
            `[data-name="${name}"] [data-name="selected"] rect`
        );
        expect(+bar.getAttribute("y")).toBeCloseTo(
            name === "bars" ? 0 : track.coords.width / 2,
            0
        );
    }
    const top = view
        .findDescendantByName("length-histogram")
        .getDescendants()
        .find((child) => child.name === "selected");
    expect(
        Array.from(top.getDataReadout().getData(), (row) => [
            row.start,
            row.count,
        ])
    ).toEqual([[38, 2]]);
    const x = center.getScaleResolution("x");
    const y = center.getScaleResolution("y");
    expect(top.getScaleResolution("x")).toBe(x);
    expect(Array.from(x.getDataDomain())).toEqual([38, 52]);
    expect(Array.from(y.getDataDomain())).toEqual([17, 21]);
    const domains = [x.getDomain(), y.getDomain()];

    center.paramRuntime.setValue(
        "brush",
        intervalSelection({ x: [50, 52], y: [17, 18] })
    );
    await center.paramRuntime.whenPropagated();
    expect(
        Array.from(top.getDataReadout().getData(), (row) => [
            row.start,
            row.count,
        ])
    ).toEqual([[50, 1]]);
    expect([x.getDomain(), y.getDomain()]).toEqual(domains);
});

test("the turn preserves inferred endpoints, configured styles and range alignment", async () => {
    const { view, render } = await createTrackHost({
        templates: {
            track: {
                height: 80,
                config: { text: { angle: 30, yOffset: 7 } },
                data: { values: [{ f: 0.25, end: 0.8, label: "test" }] },
                layer: [
                    {
                        name: "bar",
                        mark: "rect",
                        encoding: { y: { expr: "datum.f", scale: null } },
                    },
                    {
                        name: "span",
                        mark: "rect",
                        encoding: {
                            y: { expr: "datum.f", scale: null },
                            y2: { field: "end" },
                        },
                    },
                    {
                        name: "label",
                        mark: { type: "text", flushX: false },
                        encoding: {
                            text: { field: "label" },
                            x: { value: -0.4 },
                            x2: { value: 0.6 },
                        },
                    },
                ],
            },
        },
        hconcat: [
            { name: "side", import: { template: "track" }, transpose: true },
        ],
    });
    const svg = await render();
    const bar = svg.querySelector('[data-name="bar"] rect');
    const span = svg.querySelector('[data-name="span"] rect');
    // Local SVG y increases downward and becomes screen x. Allow the renderer's
    // subpixel expansion of filled rectangles.
    expect(+bar.getAttribute("y")).toBeCloseTo(60, 0);
    expect(+bar.getAttribute("height")).toBeCloseTo(20, 0);
    expect(+span.getAttribute("y")).toBeCloseTo(16, 0);
    expect(+span.getAttribute("height")).toBeCloseTo(44, 0);
    // Without flushX, center the full range even when part is offscreen.
    const label = svg.querySelector('[data-name="label"] text');
    expect(label.getAttribute("transform")).toBe("translate(70 47) rotate(30)");
    expect(view.findDescendantByName("side").coords.width).toBe(80);
});

test("dynamically imported generators register and release local x contributions on host y", async () => {
    const context = createTestViewContext(
        {
            generators: {
                track: () => ({
                    height: 20,
                    data: { values: [{ pos: 30 }] },
                    mark: "point",
                    encoding: {
                        x: { field: "pos", type: "quantitative", axis: null },
                    },
                }),
            },
        },
        { baseConfig }
    );
    const { view } = await createHeadlessEngine(
        {
            hconcat: [
                {
                    name: "center",
                    data: { values: [{ pos: 1 }, { pos: 10 }] },
                    mark: "point",
                    encoding: {
                        y: { field: "pos", type: "quantitative", axis: null },
                    },
                },
            ],
        },
        { context }
    );
    if (!(view instanceof ConcatView)) throw new Error("Expected concat");
    const resolution = view.getScaleResolution("y");
    const before = resolution.getDomain();
    const added = await view.addChildSpec({
        import: { generator: "track" },
        transpose: true,
    });
    expect(added.getScaleResolution("y")).toBe(resolution);
    expect(resolution.getDomain()[1]).toBe(30);
    await view.removeChildAt(1);
    expect(added.isDisposed).toBe(true);
    expect(resolution.getDomain()).toEqual(before);
});

test("URL imports keep their relative data path and local parameter overrides", async () => {
    const fetch = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
            Response.json({
                name: "points",
                params: [{ name: "radius", value: 2 }],
                data: { url: "points.json" },
                mark: "point",
                encoding: {
                    x: {
                        field: "pos",
                        type: "quantitative",
                        axis: { orient: "bottom" },
                    },
                },
            })
        )
        .mockResolvedValueOnce(Response.json([{ pos: 2 }]));
    try {
        const { view } = await createHeadlessEngine(
            {
                baseUrl: "https://example.org/",
                hconcat: [
                    {
                        name: "side",
                        params: { radius: 7 },
                        import: { url: "a/track.json" },
                        transpose: true,
                    },
                ],
            },
            { context: createTestViewContext({ allowImport: true }) }
        );
        if (!(view instanceof ConcatView)) throw new Error("Expected concat");
        expect(fetch.mock.calls[1][0]).toBe(
            "https://example.org/a/points.json"
        );
        const local = view.findDescendantByName("points");
        expect(local.paramRuntime.getValue("radius")).toBe(7);
        expect(local.getScaleResolution("x")).toBe(
            view.getScaleResolution("y")
        );
    } finally {
        fetch.mockRestore();
    }
});

test("inherits the triangle restriction from the host", async () => {
    const site = { import: { template: "track" }, transpose: true };
    await expect(
        createHeadlessEngine(
            {
                templates: { track: { mark: "rect" } },
                projection: "triangle",
                layer: [site],
            },
            {
                contextOptions: {
                    getSpecOrigin: (source) =>
                        source === site ? "side" : undefined,
                },
            }
        )
    ).rejects.toMatchObject({
        message: expect.stringContaining("inherited triangle"),
        specLocation: { origin: "side", path: ["transpose"] },
    });
});

test("an invalid track cannot join a live scale", async () => {
    const { view } = await createTrackHost({
        data: { values: [{}] },
        templates: { fixed: { width: 20, mark: "point" } },
        hconcat: [{ mark: "point" }],
    });
    if (!(view instanceof ConcatView)) throw new Error("Missing concat");
    await expect(
        view.addChildSpec({ import: { template: "fixed" }, transpose: true })
    ).rejects.toThrow("flexible Cartesian");
    expect(view.children).toHaveLength(1);
});
