// @vitest-environment jsdom

import { expect, test, onTestFinished } from "vitest";
import { INTERNAL_DEFAULT_CONFIG } from "../../config/defaultConfig.js";
import { resolveBaseConfig } from "../../config/resolveConfig.js";
import {
    DEFAULT_THEME_NAME,
    resolveThemeSelection,
} from "../../config/themes.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import { createSvg } from "./index.js";

const baseConfig = resolveBaseConfig({
    defaultConfig: INTERNAL_DEFAULT_CONFIG,
    builtInTheme: resolveThemeSelection(DEFAULT_THEME_NAME),
});

import TitleView from "../../view/titleView.js";
import horizontal from "../../../../../examples/core/layout/hconcat-titles.json" with { type: "json" };

/** @param {import("../../spec/root.js").RootSpec} spec */
async function layout(spec) {
    const { view } = await createHeadlessEngine(
        { padding: 0, data: { values: [{}] }, ...spec },
        { contextOptions: { baseConfig } }
    );
    onTestFinished(() => view.disposeSubtree());
    const draw = (logicalWidth = 520) =>
        createSvg({ viewRoot: view, logicalWidth, logicalHeight: 360 }).svg;
    const blocks = () =>
        view
            .getDescendants()
            .filter((v) => v instanceof TitleView)
            .map((v) => v.placementBounds);
    return { draw, blocks, view };
}

test.each(/** @type {const} */ (["left", "right"]))(
    "aligns nested %s blocks outside unequal local axes",
    async (orient) => {
        const { draw, blocks } = await layout({
            padding: 7,
            data: { values: [{ n: 10000 }] },
            config: { title: { frame: "margin", orient } },
            vconcat: [
                {
                    title: {
                        text: "A",
                        subtitle: "A considerably longer subtitle",
                    },
                    mark: "point",
                    height: 60,
                },
                {
                    vconcat: [
                        {
                            vconcat: [
                                {
                                    title: "B",
                                    height: 60,
                                    mark: "point",
                                    encoding: {
                                        y: {
                                            field: "n",
                                            type: "quantitative",
                                            axis: {
                                                orient,
                                                minExtent: 70,
                                                title: null,
                                            },
                                        },
                                    },
                                },
                            ],
                        },
                    ],
                },
            ],
        });
        const svg = draw();
        const [a, b] = blocks();
        expect(a.width).toBeGreaterThan(b.width + 70);
        expect(orient === "left" ? [a.x, b.x] : [a.x2, b.x2]).toEqual(
            orient === "left" ? [7, 7] : [513, 513]
        );
        expect(svg.textContent).toContain("A considerably longer subtitle");
    }
);

test("aligns top and bottom blocks with subtitles on the inside and outside respectively", async () => {
    const { draw, blocks } = await layout(
        /** @type {import("../../spec/root.js").RootSpec} */ (horizontal)
    );
    draw();
    const [a, b, c, d, e, f] = blocks();
    expect([b.y, c.y]).toEqual([a.y, a.y]);
    expect([e.y2, f.y2]).toEqual([d.y2, d.y2]);
    expect(f.y).toBeLessThan(d.y);
});

test("fits reactive titles to the plot on resize without losing the source text", async () => {
    const { view, draw } = await layout({
        params: [{ name: "heading", value: "An initially very long title" }],
        vconcat: [
            {
                name: "plot",
                mark: "point",
                title: {
                    text: { expr: "heading" },
                    frame: "margin",
                    limit: 120,
                },
            },
        ],
    });
    const narrow = draw(55).querySelector("text").textContent;
    expect(narrow).toMatch(/\.\.\.$/);
    const wide = draw().querySelector("text").textContent;
    expect(wide.length).toBeGreaterThan(narrow.length);
    expect(wide).toMatch(/\.\.\.$/);
    expect(
        view
            .getDescendants()
            .find((v) => v.name === "plot")
            .getTitleText()
    ).toBe("An initially very long title");
    view.paramRuntime.setValue("heading", "New");
    expect(draw().querySelector("text").textContent).toBe("New");
});

test("a whole facet can have a margin title", async () => {
    const { draw, blocks } = await layout({
        data: { values: [{ group: "A" }, { group: "B" }] },
        vconcat: [
            {
                title: { text: "Both", frame: "margin", orient: "left" },
                facet: { column: { field: "group" } },
                spec: { mark: "point", width: 65, height: 80 },
            },
        ],
    });
    expect(draw().textContent).toContain("Both");
    expect(blocks()[0].x).toBe(0);
});

/** @param {SVGSVGElement} svg */
function rules(svg) {
    return Array.from(svg.querySelectorAll("line"), (line) =>
        ["x1", "y1", "x2", "y2"].map((key) => +line.getAttribute(key))
    );
}

test("aligned horizontal rules span untitled stacks and follow visible rows", async () => {
    const { view, draw } = await layout({
        params: [{ name: "show", value: true }],
        spacing: 10,
        separator: { includePlotMargin: "aligned" },
        vconcat: [
            {
                visible: { expr: "show" },
                mark: "point",
                height: 40,
                title: { orient: "left", text: "Long heading", angle: 0 },
            },
            {
                vconcat: [
                    { mark: "point", height: 40 },
                    { mark: "point", height: 40 },
                ],
                spacing: 10,
                separator: { includePlotMargin: "aligned" },
            },
        ],
    });
    expect(rules(draw())).toEqual([
        [0, 45, 520, 45],
        [0, 95, 520, 95],
    ]);
    view.paramRuntime.setValue("show", false);
    expect(rules(draw())).toEqual([[0, 45, 520, 45]]);
});

test("aligned vertical rules stop before group titles and preserve the gap midpoint", async () => {
    const { view, draw } = await layout({
        params: [{ name: "show", value: true }],
        hconcat: [
            {
                mark: "point",
                width: 50,
                visible: { expr: "show" },
                title: { text: "Outer", offset: 60 },
            },
            {
                hconcat: [
                    { mark: "point", width: 50 },
                    { mark: "point", width: 50 },
                ],
                spacing: 10,
                separator: { includePlotMargin: "aligned" },
            },
            {
                title: "Protected",
                hconcat: [
                    { mark: "point", width: 50 },
                    { mark: "point", width: 50 },
                ],
                spacing: 10,
                separator: { includePlotMargin: "aligned" },
            },
        ],
        spacing: 10,
    });
    const [free, protectedRule] = rules(draw());
    expect(free).toEqual([115, 360, 115, 0]);
    expect(protectedRule[3]).toBeGreaterThan(0);
    expect(rules(draw(600))).toEqual([free, protectedRule]);
    view.paramRuntime.setValue("show", false);
    expect(rules(draw())[0]).toEqual([55, 360, 55, 0]);
});

test("aligned rules stay in their column while boolean modes keep local extents", async () => {
    const { draw } = await layout({
        hconcat: [
            { width: 100, mark: "point" },
            {
                vconcat: [
                    {
                        mark: "point",
                        height: 30,
                        title: {
                            orient: "left",
                            text: "A wide parent",
                            angle: 0,
                        },
                    },
                    .../** @type {const} */ ([false, true, "aligned"]).map(
                        (includePlotMargin) => ({
                            separator: { includePlotMargin },
                            spacing: 10,
                            vconcat: [
                                {
                                    mark: /** @type {const} */ ("point"),
                                    height: 30,
                                    title: {
                                        orient: /** @type {const} */ ("left"),
                                        text: "A",
                                    },
                                },
                                {
                                    mark: /** @type {const} */ ("point"),
                                    height: 30,
                                },
                            ],
                        })
                    ),
                ],
            },
        ],
        spacing: 20,
    });
    const [plot, local, aligned] = rules(draw());
    expect(plot[0]).toBeGreaterThan(local[0]);
    expect(local[0]).toBeGreaterThan(aligned[0]);
    expect(aligned[0]).toBe(120);
    expect(aligned[2]).toBe(520);
});

test("nested titles and separators extend beyond a shared axis", async () => {
    const { draw, blocks } = await layout({
        data: { values: [{ n: 2 }] },
        vconcat: [
            {
                resolve: { axis: { y: "shared" }, scale: { y: "shared" } },
                encoding: {
                    y: {
                        field: "n",
                        type: "quantitative",
                        axis: { minExtent: 60, title: null },
                    },
                },
                separator: { includePlotMargin: "aligned" },
                vconcat: [
                    {
                        mark: "point",
                        title: { text: "One", orient: "left", frame: "margin" },
                    },
                    { mark: "point" },
                ],
            },
        ],
    });
    const svg = draw();
    const [title] = blocks();
    expect(title.x).toBe(0);
    expect(
        +svg
            .querySelector('[data-name^="separatorHorizontal"] line')
            .getAttribute("x1")
    ).toBe(title.x);
});

test("uses fixed plot slots and suppresses text in collapsed margins", async () => {
    const { draw, blocks } = await layout({
        config: { title: { frame: "margin" } },
        vconcat: [
            {
                mark: "point",
                width: 120,
                height: 50,
                title: { text: "Right", orient: "right" },
            },
            {
                mark: "point",
                width: 120,
                height: 50,
                title: "Hidden",
                overhang: { top: false },
            },
        ],
    });
    const svg = draw();
    expect(svg.querySelector("text").textContent).toBe("Right");
    expect(svg.querySelectorAll("text")).toHaveLength(1);
    expect(Math.floor(blocks()[0].x)).toBe(130);
});

test("size expressions read the plot dimensions, including after a resize", async () => {
    const { draw } = await layout({
        vconcat: [
            {
                mark: "point",
                title: { frame: "margin", text: { expr: "'width: '+width" } },
            },
        ],
    });
    expect(draw().querySelector("text").textContent).toBe("width: 520");
    expect(draw(360).querySelector("text").textContent).toBe("width: 360");
});

test.each(/** @type {const} */ (["left", "top"]))(
    "updates the %s margin on insertion and removal",
    async (orient) => {
        const unit = {
            name: "initial",
            mark: /** @type {const} */ ("point"),
            title: "A",
        };
        const { view, draw } = await layout({
            config: { title: { orient, frame: "margin" } },
            ...(orient === "left" ? { vconcat: [unit] } : { hconcat: [unit] }),
        });
        const grid = /** @type {import("../../view/concatView.js").default} */ (
            view
        );
        const plot = view.getDescendants().find((v) => v.name === "initial");
        const start = () =>
            orient === "left" ? plot.placementBounds.x : plot.placementBounds.y;
        draw();
        const before = start();
        await grid.addChildSpec({
            mark: "point",
            title: { text: "Longer label", subtitle: "Detail" },
        });
        draw();
        expect(start()).toBeGreaterThan(before);
        await grid.removeChildAt(1);
        draw();
        expect(start()).toBe(before);
    }
);
