// @vitest-environment jsdom

import { expect, test } from "vitest";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import { createEmbedParamNamespace } from "../paramRuntime/embedParamApi.js";
import { createSvg } from "../rendering/svg/index.js";
import UnitView from "../view/unitView.js";
import { getTopLevelSpecView } from "../view/viewFactory.js";
import { INTERNAL_DEFAULT_CONFIG } from "./defaultConfig.js";
import { resolveBaseConfig } from "./resolveConfig.js";
import { DEFAULT_THEME_COLORS } from "./defaultThemeColors.js";
import { DEFAULT_THEME_NAME, resolveThemeSelection } from "./themes.js";

/** @type {Required<import("../spec/config.js").DefaultThemeColors>} */
const darkColors = {
    foreground: "#eeeeee",
    stroke: "#aaaaaa",
    grid: "#444444",
    chromosomeTick: "#999999",
    symbolStroke: "#bbbbbb",
    background: "#181818",
};

test("a host palette change recolors a default scale without changing size", async () => {
    const { view, authored, palette } = await create({
        config: {
            scale: { quantitative: { style: "signal" } },
            style: {
                signal: {
                    range: ["white", { expr: "defaultThemeColors.foreground" }],
                },
            },
        },
        data: { values: [{ v: 1 }] },
        mark: "point",
        encoding: {
            color: { field: "v", type: "quantitative" },
            size: { field: "v", type: "quantitative" },
        },
    });
    try {
        const color = authored.getScaleResolution("color").getScale();
        const size = authored.getScaleResolution("size").getScale();
        const before = size(1);
        expect(color.range()[1]).toBe(DEFAULT_THEME_COLORS.foreground);
        palette.setValue(darkColors);
        expect(color.range()[1]).toBe(darkColors.foreground);
        expect(size(1)).toBe(before);
    } finally {
        view.disposeSubtree();
    }
});

/** @param {import("../spec/root.js").RootSpec} spec */
async function create(spec) {
    /** @type {(() => void)[]} */
    const layoutListeners = [];
    const { view } = await createHeadlessEngine(spec, {
        contextOptions: {
            viewFactoryOptions: { wrapRoot: true },
            baseConfig: resolveBaseConfig({
                defaultConfig: INTERNAL_DEFAULT_CONFIG,
                builtInTheme: resolveThemeSelection(DEFAULT_THEME_NAME),
                theme: resolveThemeSelection(spec.theme),
            }),
            addBroadcastListener: (type, listener) => {
                if (type === "layoutComputed") {
                    layoutListeners.push(() => listener({ type }));
                }
            },
        },
    });
    const authored = getTopLevelSpecView(view);
    const params = createEmbedParamNamespace(authored);
    /** @type {import("../types/embedApi.js").ParamApi<import("../spec/config.js").DefaultThemeColors>} */
    const palette = params.get("defaultThemeColors");
    const draw = () =>
        createSvg({
            viewRoot: view,
            logicalWidth: 640,
            logicalHeight: 620,
            background: null,
        }).svg;
    return {
        view,
        authored,
        params,
        palette,
        render: async () => {
            // Guide sources consume the browser's completed-layout publication.
            draw();
            view.visit((child) =>
                child.handleBroadcast({ type: "layoutComputed" })
            );
            for (const listener of layoutListeners) listener();
            await view.paramRuntime.whenPropagated();
            return draw();
        },
    };
}

/**
 * @param {import("../view/view.js").default} view
 * @param {string} name
 */
function unit(view, name) {
    const child = view.getDescendants().find((child) => child.name === name);
    if (!(child instanceof UnitView))
        throw new Error("Unit view not found: " + name);
    return child;
}

/**
 * @param {SVGSVGElement} svg
 * @param {string} selector
 * @param {string} attribute
 * @param {string} color
 */
function expectColor(svg, selector, attribute, color) {
    const marks = Array.from(svg.querySelectorAll(selector));
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.map((mark) => mark.getAttribute(attribute))).toEqual(
        marks.map(() => color)
    );
}

test.each(["unit", "layer", "concat"])(
    "the default palette is public on an authored %s root",
    async (shape) => {
        /** @type {import("../spec/view.js").UnitSpec} */
        const text = {
            name: "text",
            data: { values: [{}] },
            mark: { type: "text", text: "Hello" },
        };
        const spec =
            shape === "unit"
                ? text
                : shape === "layer"
                  ? { layer: [text] }
                  : { vconcat: [text] };
        const { view, authored, palette, render } = await create(spec);
        try {
            expect(palette.getValue()).toEqual(DEFAULT_THEME_COLORS);
            expect(
                view
                    .getDescendants()
                    .filter((child) =>
                        child.paramRuntime.paramConfigs.has(
                            "defaultThemeColors"
                        )
                    )
            ).toEqual([authored]);
            expectColor(
                await render(),
                '[data-name="text"] [data-mark-type="text"]',
                "fill",
                "black"
            );
            palette.setValue({ ...darkColors });
            await view.paramRuntime.whenPropagated();
            expectColor(
                await render(),
                '[data-name="text"] [data-mark-type="text"]',
                "fill",
                darkColors.foreground
            );
            expect(
                (await render()).querySelector('[data-name="background"]')
            ).toBeNull();
        } finally {
            view.disposeSubtree();
        }
    }
);

test("scrollbar thumbs keep their neutral defaults and respect scoped styles", async () => {
    const { view, palette } = await create({
        data: { values: [{}] },
        config: { style: { "scrollbar-thumb": { fillOpacity: 0.8 } } },
        vconcat: [
            { mark: "point", height: 300, viewportHeight: 100 },
            {
                mark: "point",
                width: 300,
                viewportWidth: 100,
                config: { style: { "scrollbar-thumb": { fill: "red" } } },
            },
        ],
    });
    try {
        // Scrollbars are omitted from SVG exports, so check their live encoders.
        const vertical = unit(view, "scrollbar-vertical").mark.encoders;
        const horizontal = unit(view, "scrollbar-horizontal").mark.encoders;
        expect(vertical.stroke({})).toBe("white");
        expect(vertical.strokeWidth({})).toBe(1);
        expect(horizontal.fillOpacity({})).toBe(0.8);

        palette.setValue({ stroke: "#a0adba" });
        await view.paramRuntime.whenPropagated();
        expect(vertical.fill({})).toBe("#b0b0b0");
        expect(horizontal.fill({})).toBe("red");
    } finally {
        view.disposeSubtree();
    }
});

test("one palette update recolors generated guides and neutral marks while preserving data and interaction state", async () => {
    const { view, palette, render } = await create({
        title: { text: "Neutral title", subtitle: "Neutral subtitle" },
        config: { legend: { disable: false } },
        resolve: { scale: { x: "independent", size: "independent" } },
        vconcat: [
            {
                title: "Rules and data colors",
                data: {
                    values: [
                        { x: 1, x2: 3, y: 1, width: 1, group: "a" },
                        { x: 6, x2: 8, y: 2, width: 4, group: "b" },
                    ],
                },
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { domain: [0, 10], zoom: true },
                        axis: { grid: true },
                    },
                    y: { field: "y", type: "quantitative" },
                },
                layer: [
                    {
                        name: "rules",
                        params: [{ name: "selected", select: "point" }],
                        mark: "rule",
                        encoding: {
                            x2: { field: "x2", type: "quantitative" },
                            size: {
                                field: "width",
                                type: "quantitative",
                                legend: { title: "Rule width" },
                            },
                            key: { field: "x" },
                        },
                    },
                    {
                        name: "dataColors",
                        mark: "point",
                        encoding: {
                            color: { field: "group", type: "nominal" },
                        },
                    },
                    {
                        name: "annotation",
                        mark: {
                            type: "text",
                            text: "Explicit annotation",
                            color: "red",
                        },
                    },
                ],
            },
            {
                data: {
                    values: [
                        { x: 1, x2: 3, y: 1, y2: 2, width: 1 },
                        { x: 6, x2: 8, y: 2, y2: 1, width: 4 },
                    ],
                },
                name: "links",
                mark: "link",
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    x2: { field: "x2", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                    y2: { field: "y2", type: "quantitative" },
                    size: {
                        field: "width",
                        type: "quantitative",
                        legend: { title: "Link width" },
                    },
                },
            },
            {
                name: "neutralSizes",
                data: {
                    values: [
                        { width: 1, group: "a" },
                        { width: 4, group: "b" },
                    ],
                },
                mark: "point",
                encoding: {
                    size: {
                        field: "width",
                        type: "quantitative",
                        legend: { title: "Neutral size" },
                    },
                    color: { field: "group", type: "nominal", legend: null },
                },
            },
            {
                data: { values: [{}] },
                name: "genome",
                mark: { type: "text", text: "Genome" },
                scales: {
                    x: {
                        type: "locus",
                        domain: [
                            { chrom: "chr1", pos: 0 },
                            { chrom: "chr3", pos: 0 },
                        ],
                    },
                },
                axes: { x: { chromGrid: true } },
            },
        ],
    });
    try {
        const rules = unit(view, "rules");
        const selection =
            createEmbedParamNamespace(rules).getSelection("selected");
        if (selection.type !== "point")
            throw new Error("Expected a point selection.");
        selection.setValue([[1]]);
        const scale = rules.getScaleResolution("x");
        await scale.zoomTo([0, 5]);
        const initial = await render();
        const initialData = Array.from(rules.getDataReadout().getData());
        const selectionState = selection.getValue();
        const domain = scale.getDomain();
        const revision = rules.getDataReadout().dataRevision;
        const dataColors = (/** @type {SVGSVGElement} */ svg) =>
            Array.from(
                svg.querySelectorAll(
                    '[data-name="dataColors"] [stroke], [data-name="dataColors"] [fill]'
                ),
                (element) => [
                    element.getAttribute("fill"),
                    element.getAttribute("stroke"),
                ]
            );
        const originalColors = dataColors(initial);
        expect(originalColors.length).toBeGreaterThan(0);

        palette.setValue({ ...darkColors });
        await view.paramRuntime.whenPropagated();
        const changed = await render();
        for (const name of ["rules", "links"]) {
            expectColor(
                changed,
                `[data-name="${name}"] [data-mark-type]`,
                "stroke",
                darkColors.foreground
            );
        }
        expectColor(
            changed,
            '[data-name="symbols"] [data-mark-type="rule"]',
            "stroke",
            darkColors.foreground
        );
        expectColor(
            changed,
            '[data-name="domain"] [data-mark-type="rule"]',
            "stroke",
            darkColors.stroke
        );
        expectColor(
            changed,
            '[data-name="grid_lines"] [data-mark-type="rule"]',
            "stroke",
            darkColors.grid
        );
        expectColor(
            changed,
            '[data-name="chromosome_ticks"] [data-mark-type="rule"]',
            "stroke",
            darkColors.chromosomeTick
        );
        expectColor(
            changed,
            '[data-name="chromosome_labels"] [data-mark-type="text"]',
            "fill",
            darkColors.foreground
        );
        const neutralLegend = Array.from(
            changed.querySelectorAll('[data-name="title"] text')
        )
            .find((text) => text.textContent === "Neutral size")
            .closest('[data-name="legend_right"]');
        expect(
            neutralLegend
                .querySelector('[data-name="symbols"] [data-mark-type="point"]')
                .getAttribute("fill")
        ).toBe(darkColors.foreground);
        for (const label of [
            "Neutral title",
            "Neutral subtitle",
            "Rule width",
            "Link width",
        ]) {
            const text = Array.from(changed.querySelectorAll("text")).find(
                (text) => text.textContent === label
            );
            expect(
                text.closest('[data-mark-type="text"]').getAttribute("fill")
            ).toBe(darkColors.foreground);
        }
        expectColor(
            changed,
            '[data-name="annotation"] [data-mark-type="text"]',
            "fill",
            "red"
        );
        expect(dataColors(changed)).toEqual(originalColors);
        expect(Array.from(rules.getDataReadout().getData())).toEqual(
            initialData
        );
        expect(rules.getDataReadout().dataRevision).toBe(revision);
        expect(scale.getDomain()).toEqual(domain);
        expect(selection.getValue()).toEqual(selectionState);
    } finally {
        view.disposeSubtree();
    }
});

test("partial authored palettes shadow lexically and remain independent between embeds", async () => {
    const authoredPalette = { foreground: "purple" };
    const first = await create({
        params: [{ name: "defaultThemeColors", value: authoredPalette }],
        vconcat: [
            {
                name: "inherited",
                data: { values: [{}] },
                mark: { type: "text", text: "Inherited" },
            },
            {
                name: "shadowed",
                params: [
                    {
                        name: "defaultThemeColors",
                        value: { stroke: "orange" },
                    },
                ],
                data: { values: [{}] },
                mark: { type: "text", text: "Shadowed" },
            },
        ],
    });
    const second = await create({
        name: "other",
        config: { text: { color: "red" } },
        data: { values: [{}] },
        mark: { type: "text", text: "Independent" },
    });
    try {
        expect(first.palette.getValue()).toBe(authoredPalette);
        expectColor(
            await first.render(),
            '[data-name="inherited"] [data-mark-type="text"]',
            "fill",
            "purple"
        );
        first.palette.setValue({ foreground: "green" });
        await first.view.paramRuntime.whenPropagated();
        const changed = await first.render();
        expectColor(
            changed,
            '[data-name="inherited"] [data-mark-type="text"]',
            "fill",
            "green"
        );
        expectColor(
            changed,
            '[data-name="shadowed"] [data-mark-type="text"]',
            "fill",
            DEFAULT_THEME_COLORS.foreground
        );
        expect(second.palette.getValue()).toEqual(DEFAULT_THEME_COLORS);
        second.palette.setValue({ ...darkColors });
        await second.view.paramRuntime.whenPropagated();
        expectColor(
            await second.render(),
            '[data-name="other"] [data-mark-type="text"]',
            "fill",
            "red"
        );
    } finally {
        first.view.disposeSubtree();
        second.view.disposeSubtree();
    }
});

test("partial palette writes restore defaults for omitted guide colors", async () => {
    const { view, palette, render } = await create({
        params: [
            {
                name: "defaultThemeColors",
                value: { foreground: "purple", grid: "red" },
            },
        ],
        data: { values: [{ x: 1 }, { x: 2 }] },
        mark: "point",
        encoding: {
            x: { field: "x", type: "quantitative", axis: { grid: true } },
        },
    });
    try {
        const grid = '[data-name="grid_lines"] [data-mark-type="rule"]';
        const initial = await render();
        expectColor(initial, grid, "stroke", "red");
        expectColor(
            initial,
            '[data-name="domain"] [data-mark-type="rule"]',
            "stroke",
            DEFAULT_THEME_COLORS.stroke
        );

        palette.setValue({ foreground: "green" });
        await view.paramRuntime.whenPropagated();
        const changed = await render();
        expectColor(changed, grid, "stroke", DEFAULT_THEME_COLORS.grid);
        expectColor(
            changed,
            '[data-name="labels_main"] [data-mark-type="text"]',
            "fill",
            "green"
        );
    } finally {
        view.disposeSubtree();
    }
});

test("computed authored palettes use the normal read-only parameter API", async () => {
    const { view, params, palette, render } = await create({
        name: "text",
        params: [
            { name: "colors", value: { foreground: "purple" } },
            { name: "defaultThemeColors", expr: "colors" },
        ],
        data: { values: [{}] },
        mark: { type: "text", text: "Computed palette" },
    });
    try {
        expectColor(
            await render(),
            '[data-name="text"] [data-mark-type="text"]',
            "fill",
            "purple"
        );
        expect(() => palette.setValue({ ...darkColors })).toThrow(
            /computed parameter/
        );
        /** @type {import("../types/embedApi.js").ParamApi<import("../spec/config.js").DefaultThemeColors>} */
        const colors = params.get("colors");
        const updated = {};
        colors.setValue(updated);
        await view.paramRuntime.whenPropagated();
        expect(palette.getValue()).toBe(updated);
        expectColor(
            await render(),
            '[data-name="text"] [data-mark-type="text"]',
            "fill",
            DEFAULT_THEME_COLORS.foreground
        );
    } finally {
        view.disposeSubtree();
    }
});

test.each(
    /** @type {[import("../spec/config.js").BuiltInThemeName | undefined, string, string][]} */ ([
        [undefined, "black", darkColors.foreground],
        ["dark", "#fff", "#fff"],
        ["vegalite", "black", "black"],
    ])
)(
    "facet headers respect %s theme colors before and after palette updates",
    async (theme, initial, changed) => {
        const { view, palette, render } = await create({
            theme,
            data: {
                values: [
                    { row: "A", column: "C" },
                    { row: "B", column: "D" },
                ],
            },
            facet: { row: { field: "row" }, column: { field: "column" } },
            spec: { width: 100, height: 60, mark: "point" },
        });
        try {
            const selector =
                '[data-name^="facetHeader"] [data-mark-type="text"]';
            expectColor(await render(), selector, "fill", initial);
            palette.setValue({ ...darkColors });
            await view.paramRuntime.whenPropagated();
            expectColor(await render(), selector, "fill", changed);
        } finally {
            view.disposeSubtree();
        }
    }
);

test.each([{ background: "white" }, { theme: "dark" }])(
    "rejects malformed supplied colors with fixed appearance %j",
    async (fixedAppearance) => {
        await expect(
            create({
                .../** @type {import("../spec/root.js").RootConfig} */ (
                    fixedAppearance
                ),
                params: [
                    { name: "colors", value: { stroke: 42 } },
                    { name: "defaultThemeColors", expr: "colors" },
                ],
                data: { values: [{}] },
                mark: { type: "text", text: "Invalid palette" },
            })
        ).rejects.toThrow(/palette requires a color for "stroke"/);
    }
);

test("validates computed palette updates even with a fixed background", async () => {
    const { view, params } = await create({
        background: "white",
        params: [
            { name: "colors", value: { ...darkColors } },
            { name: "defaultThemeColors", expr: "colors" },
        ],
        data: { values: [{}] },
        mark: { type: "text", text: "Computed palette" },
    });
    try {
        /** @type {import("../types/embedApi.js").ParamApi<object>} */
        const colors = params.get("colors");
        view.paramRuntime.runInTransaction(() => {
            colors.setValue({ stroke: 42 });
        });
        const failed = expect(
            view.paramRuntime.whenPropagated()
        ).rejects.toThrow(/palette requires a color for "stroke"/);
        // Observe the synchronous failure so the scheduled flush cannot throw it
        // outside this test; propagation waiters still receive the same error.
        expect(() => view.paramRuntime.flushNow()).toThrow(
            /palette requires a color for "stroke"/
        );
        await failed;
    } finally {
        view.disposeSubtree();
    }
});

test.each(
    /** @type {const} */ ([
        [undefined, undefined, "black", darkColors.foreground],
        ["dark", undefined, "#fff", "#fff"],
        ["vegalite", undefined, "black", "black"],
        [undefined, "orange", "orange", "orange"],
    ])
)(
    "brush outlines follow theme %s and shared style %s",
    async (theme, styleStroke, before, after) => {
        const { view, authored, params, palette, render } = await create({
            theme,
            config: styleStroke
                ? { style: { "selection-brush": { stroke: styleStroke } } }
                : undefined,
            params: [
                {
                    name: "brush",
                    select: { type: "interval", encodings: ["x"] },
                    value: { x: [2, 7] },
                },
            ],
            data: { values: [{ x: 4, y: 3 }] },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 10], zoom: true },
                },
                y: { field: "y", type: "quantitative" },
            },
        });
        try {
            const scale = authored.getScaleResolution("x");
            await scale.zoomTo([1, 9]);
            const domain = scale.getDomain();
            const selection = params.getSelection("brush");
            const selected = selection.getValue();
            const selector = '[data-name="selectionRectRect"] [stroke]';
            const initial = await render();
            expectColor(initial, selector, "stroke", before);
            expectColor(initial, selector, "fill", "#808080");
            expectColor(initial, selector, "stroke-opacity", "0.2");
            expectColor(initial, selector, "stroke-width", "1");

            palette.setValue({ ...darkColors });
            await view.paramRuntime.whenPropagated();
            expectColor(await render(), selector, "stroke", after);
            expect(scale.getDomain()).toEqual(domain);
            expect(selection.getValue()).toEqual(selected);
        } finally {
            view.disposeSubtree();
        }
    }
);

test("explicit brush colors override shared styles and update through expressions", async () => {
    const { view, params, palette, render } = await create({
        config: {
            style: {
                "selection-brush": {
                    stroke: "orange",
                    fill: "blue",
                    strokeOpacity: 0.5,
                },
            },
        },
        params: [
            { name: "paint", value: { stroke: "red", fill: "pink" } },
            {
                name: "brush",
                select: {
                    type: "interval",
                    encodings: ["x"],
                    mark: {
                        stroke: { expr: "paint.stroke" },
                        fill: { expr: "paint.fill" },
                        strokeOpacity: 1,
                    },
                },
                value: { x: [2, 7] },
            },
        ],
        data: { values: [{ x: 4 }] },
        mark: "point",
        encoding: {
            x: {
                field: "x",
                type: "quantitative",
                scale: { domain: [0, 10] },
            },
        },
    });
    try {
        const selector = '[data-name="selectionRectRect"] [stroke]';
        const initial = await render();
        expectColor(initial, selector, "stroke", "red");
        expectColor(initial, selector, "fill", "pink");
        expectColor(initial, selector, "stroke-opacity", "1");
        palette.setValue({ ...darkColors });
        await view.paramRuntime.whenPropagated();
        expectColor(await render(), selector, "stroke", "red");

        /** @type {import("../types/embedApi.js").ParamApi<{stroke: string, fill: string}>} */
        const paint = params.get("paint");
        paint.setValue({ stroke: "green", fill: "yellow" });
        await view.paramRuntime.whenPropagated();
        const changed = await render();
        expectColor(changed, selector, "stroke", "green");
        expectColor(changed, selector, "fill", "yellow");
    } finally {
        view.disposeSubtree();
    }
});

test.each(/** @type {const} */ ([undefined, "dark"]))(
    "gradient brush outline and glow follow theme %s",
    async (theme) => {
        const { view, params, palette, render } = await create({
            theme,
            params: [
                {
                    name: "range",
                    select: { type: "interval", encodings: ["color"] },
                    bind: "legend",
                    value: { color: [2, 7] },
                },
            ],
            data: { values: [{ score: 4 }] },
            mark: "point",
            encoding: {
                color: {
                    field: "score",
                    type: "quantitative",
                    scale: { domain: [0, 10] },
                },
            },
        });
        try {
            const selection = params.getSelection("range");
            const selected = selection.getValue();
            const selector =
                '[data-name="gradientBrush"] [stroke]:not([filter])';
            const initial = await render();
            expectColor(initial, selector, "stroke", theme ? "#fff" : "black");
            expectColor(
                initial,
                '[data-name="gradientBrush"] [filter]',
                "fill",
                theme ? "#333" : "white"
            );
            palette.setValue({ ...darkColors });
            await view.paramRuntime.whenPropagated();
            const dark = await render();
            expectColor(
                dark,
                selector,
                "stroke",
                theme ? "#fff" : darkColors.foreground
            );
            expectColor(
                dark,
                '[data-name="gradientBrush"] [filter]',
                "fill",
                theme ? "#333" : darkColors.background
            );
            palette.setValue({ ...DEFAULT_THEME_COLORS });
            await view.paramRuntime.whenPropagated();
            expectColor(
                await render(),
                selector,
                "stroke",
                theme ? "#fff" : "black"
            );
            expect(selection.getValue()).toEqual(selected);
        } finally {
            view.disposeSubtree();
        }
    }
);
