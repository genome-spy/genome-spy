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
