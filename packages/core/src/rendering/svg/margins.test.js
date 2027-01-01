// @vitest-environment jsdom

import { expect, test, onTestFinished } from "vitest";
import { resolveCoreBaseConfig } from "../../config/resolveConfig.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import { analyzeSvgExport, createSvg } from "./index.js";

import TitleView from "../../view/titleView.js";
import horizontal from "../../../../../examples/core/layout/hconcat-titles.json" with { type: "json" };

const point = /** @type {const} */ ({ mark: "point" });
const alignedRules = /** @type {const} */ ({
    spacing: 10,
    separator: { includePlotMargin: "aligned" },
});

/** @param {import("../../spec/root.js").RootSpec} spec */
async function layout(spec) {
    const { view } = await createHeadlessEngine(
        {
            padding: 0,
            data: { values: [{}] },
            ...spec,
        },
        { contextOptions: { baseConfig: resolveCoreBaseConfig() } }
    );
    onTestFinished(() => view.disposeSubtree());
    const draw = (logicalWidth = 520, logicalHeight = 360) =>
        createSvg({ viewRoot: view, logicalWidth, logicalHeight }).svg;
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
        const title = { text: "A", subtitle: "A considerably longer subtitle" };
        const row = { ...point, height: 60 };
        /** @type {import("../../spec/view.js").UnitSpec} */
        const short = {
            ...row,
            title: "B",
            encoding: {
                y: {
                    field: "n",
                    type: "quantitative",
                    axis: { orient, minExtent: 70, title: null },
                },
            },
        };
        const { draw, blocks } = await layout({
            padding: 7,
            data: { values: [{ n: 10000 }] },
            config: { title: { frame: "margin", orient } },
            vconcat: [{ ...row, title }, { vconcat: [{ vconcat: [short] }] }],
        });
        const svg = draw();
        const [a, b] = blocks();
        expect(a.width).toBeGreaterThan(b.width + 70);
        expect(orient === "left" ? [a.x, b.x] : [a.x2, b.x2]).toEqual(
            orient === "left" ? [7, 7] : [513, 513]
        );
        expect(svg.textContent).toContain(title.subtitle);
    }
);

test("aligns top and bottom edges of complete title blocks", async () => {
    const { draw, blocks } = await layout(
        /** @type {import("../../spec/root.js").RootSpec} */ (horizontal)
    );
    draw();
    const [a, b, c, d, e, f] = blocks();
    expect([b.y, c.y]).toEqual([a.y, a.y]);
    expect([e.y2, f.y2]).toEqual([d.y2, d.y2]);
    expect(f.y).toBeLessThan(d.y);
});

/** @param {SVGSVGElement} svg */
function headings(svg) {
    return Array.from(svg.querySelectorAll("text"), (node) => node.textContent);
}

test("inherited title text binds to each plot and only to declared titles", async () => {
    const { view, draw } = await layout({
        config: {
            title: { text: { expr: "missing" } },
            style: { caption: { text: { expr: "sample" } } },
        },
        vconcat: [
            ...["A", "B"].map((value) => ({
                ...point,
                name: value,
                params: [{ name: "sample", value }],
                title: { style: "caption" },
            })),
            { ...point, title: { style: "caption", text: "Override" } },
            point,
        ],
    });
    expect(headings(draw())).toEqual(["A", "B", "Override"]);
    const plot = view.getDescendants().find((v) => v.name === "B");
    plot.paramRuntime.setValue("sample", "Revised");
    expect(headings(draw())).toEqual(["A", "Revised", "Override"]);
    expect(plot.getTitleText()).toBe("Revised");
});

test.each(/** @type {const} */ (["group", "margin"]))(
    "empty headings and subtitles collapse independently in the %s frame",
    async (frame) => {
        const { view, draw } = await layout({
            params: [
                { name: "heading", value: "A" },
                { name: "detail", value: "B" },
            ],
            config: {
                title: {
                    frame,
                    text: { expr: "heading" },
                    subtitle: { expr: "detail" },
                    // Either line alone should reserve the same space.
                    fontSize: 14,
                    subtitleFontSize: 14,
                },
            },
            vconcat: [{ ...point, name: "plot", title: {} }],
        });
        const plot = view.getDescendants().find((v) => v.name === "plot");
        /** @param {string[]} expected */
        const plotTop = (expected) => {
            expect(headings(draw())).toEqual(expected);
            return plot.placementBounds.y;
        };

        const both = plotTop(["A", "B"]);
        view.paramRuntime.setValue("heading", "");
        const single = plotTop(["B"]);
        expect(single).toBeGreaterThan(0);
        expect(single).toBeLessThan(both);
        view.paramRuntime.setValue("detail", "");
        expect(plotTop([])).toBe(0);
        view.paramRuntime.setValue("heading", "A");
        expect(plotTop(["A"])).toBe(single);
        view.paramRuntime.setValue("detail", "B");
        expect(plotTop(["A", "B"])).toBe(both);
    }
);

test("a short track can show the subtitle alone when the heading is cleared", async () => {
    const { draw } = await layout({
        config: {
            title: {
                frame: "margin",
                orient: "left",
                text: "Default",
                subtitle: "Detail",
            },
        },
        vconcat: [
            { ...point, height: 18, title: "" },
            { ...point, height: 18, title: { text: "" } },
            // A present heading that cannot fit still takes priority.
            { ...point, height: 18, title: { fontSize: 40 } },
        ],
    });
    expect(headings(draw())).toEqual(["Detail", "Detail"]);
});

test("scalar style labels render and export as strings", async () => {
    const { view, draw } = await layout({
        config: { style: { zero: { text: 0 }, negative: { text: false } } },
        vconcat: [
            { ...point, title: { style: "zero" } },
            { ...point, title: { style: "negative" } },
        ],
    });
    expect(headings(draw())).toEqual(["0", "false"]);
    const { layers } = await analyzeSvgExport({
        viewRoot: view,
        logicalWidth: 520,
        logicalHeight: 360,
    });
    expect(
        layers.filter((l) => l.markType === "point").map((l) => l.viewTitle)
    ).toEqual(["0", "false"]);
});

test("fits reactive titles to the plot on resize without losing the source text", async () => {
    const value = "An initially very long title";
    const { view, draw } = await layout({
        params: [{ name: "heading", value }],
        config: {
            title: { frame: "margin", limit: 120, text: { expr: "heading" } },
        },
        vconcat: [{ ...point, name: "plot", title: {} }],
    });
    const plot = view.getDescendants().find((v) => v.name === "plot");
    const narrow = draw(55).querySelector("text").textContent;
    expect(narrow).toMatch(/\.\.\.$/);
    const wide = draw().querySelector("text").textContent;
    expect(wide.length).toBeGreaterThan(narrow.length);
    expect(wide).toMatch(/\.\.\.$/);
    expect(plot.getTitleText()).toBe(value);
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
    const row = { ...point, height: 40 };
    const { view, draw } = await layout({
        params: [{ name: "show", value: true }],
        config: { concat: alignedRules },
        vconcat: [
            {
                ...row,
                visible: { expr: "show" },
                title: { orient: "left", text: "Long heading", angle: 0 },
            },
            { vconcat: [{ ...row }, { ...row }] },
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
    const column = { ...point, width: 50 };
    const pair = () => ({
        ...alignedRules,
        hconcat: [{ ...column }, { ...column }],
    });
    const { view, draw } = await layout({
        params: [{ name: "show", value: true }],
        spacing: 10,
        hconcat: [
            {
                ...column,
                visible: { expr: "show" },
                title: { text: "Outer", offset: 60 },
            },
            pair(),
            { title: "Protected", ...pair() },
        ],
    });
    const [free, protectedRule] = rules(draw());
    expect(free).toEqual([115, 360, 115, 0]);
    expect(protectedRule[3]).toBeGreaterThan(0);
    expect(rules(draw(600))).toEqual([free, protectedRule]);
    view.paramRuntime.setValue("show", false);
    expect(rules(draw())[0]).toEqual([55, 360, 55, 0]);
});

test("aligned rules stay in their column while boolean modes keep local extents", async () => {
    const row = { ...point, height: 30 };
    /** @param {boolean | "aligned"} includePlotMargin
     * @returns {import("../../spec/view.js").VConcatSpec} */
    const stack = (includePlotMargin) => ({
        separator: { includePlotMargin },
        spacing: 10,
        vconcat: [{ ...row, title: { orient: "left", text: "A" } }, { ...row }],
    });
    const title = /** @type {const} */ ({
        orient: "left",
        text: "A wide parent",
        angle: 0,
    });
    const { draw } = await layout({
        hconcat: [
            { ...point, width: 100 },
            {
                vconcat: [
                    { ...row, title },
                    stack(false),
                    stack(true),
                    stack("aligned"),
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
    /** @type {import("../../spec/view.js").VConcatSpec} */
    const shared = {
        ...alignedRules,
        resolve: { axis: { y: "shared" }, scale: { y: "shared" } },
        encoding: {
            y: {
                field: "n",
                type: "quantitative",
                axis: { minExtent: 60, title: null },
            },
        },
        vconcat: [
            {
                ...point,
                title: { text: "One", orient: "left", frame: "margin" },
            },
            { ...point },
        ],
    };
    const { draw, blocks } = await layout({
        data: { values: [{ n: 2 }] },
        vconcat: [shared],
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
    const row = { ...point, width: 120, height: 18 };
    const { draw, blocks } = await layout({
        config: { title: { frame: "margin" } },
        vconcat: [
            {
                ...row,
                title: { text: "Right", orient: "right", subtitle: "Detail" },
            },
            { ...row, title: "Hidden", overhang: { top: false } },
        ],
    });
    const svg = draw();
    expect(svg.querySelector("text").textContent).toBe("Right");
    expect(svg.querySelectorAll("text")).toHaveLength(1);
    expect(Math.floor(blocks()[0].x)).toBe(130);
});

test("size expressions read the plot dimensions, including after a resize", async () => {
    const text = { expr: "'width: '+width" };
    const { draw } = await layout({
        vconcat: [{ ...point, title: { frame: "margin", text } }],
    });
    expect(draw().querySelector("text").textContent).toBe("width: 520");
    expect(draw(360).querySelector("text").textContent).toBe("width: 360");
});

test.each(/** @type {const} */ (["left", "top"]))(
    "updates the %s margin on insertion and removal",
    async (orient) => {
        const unit = { ...point, name: "initial", title: "A" };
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
            title: {
                text: "Longer label",
                subtitle: "Detail",
                background: { fill: "#dceae0", extent: "full", padding: 4 },
            },
        });
        const selector = '[fill="#dceae0"] rect';
        expect(draw().querySelector(selector)).not.toBeNull();
        expect(start()).toBeGreaterThan(before);
        await grid.removeChildAt(1);
        expect(draw().querySelector(selector)).toBeNull();
        expect(start()).toBe(before);
    }
);

test.each(/** @type {const} */ (["middle", "alphabetic"]))(
    "stacks reactive heading lines above a subtitle with %s baseline",
    async (baseline) => {
        const { view, draw, blocks } = await layout({
            params: [
                { name: "heading", value: "A" },
                { name: "leading", value: 1.2 },
            ],
            vconcat: [
                {
                    ...point,
                    title: {
                        text: { expr: "heading" },
                        lineHeight: { expr: "leading" },
                        subtitle: "detail",
                        baseline,
                        fontSize: 10,
                        subtitleFontSize: 10,
                        subtitlePadding: 3,
                    },
                },
            ],
        });
        const first = draw();
        const before = blocks()[0].y;
        expect(first.querySelectorAll("text")).toHaveLength(2);
        view.paramRuntime.setValue("heading", "ABC\r\n\nD");
        const svg = draw();
        expect(blocks()[0].y - before).toBeCloseTo(24);
        const [title, subtitle] = Array.from(svg.querySelectorAll("text"));
        expect(Array.from(title.children, (t) => t.textContent)).toEqual([
            "ABC",
            "",
            "D",
        ]);
        expect(title.getAttribute("aria-label")).toBe("ABC  D");
        const offsets = Array.from(title.children, (t) =>
            Number(t.getAttribute("y"))
        );
        expect(offsets[2] - offsets[0]).toBe(24);
        const y = (/** @type {Element} */ el) =>
            Number(el.getAttribute("transform").split(" ")[1].split(")")[0]);
        expect(y(subtitle) - y(title)).toBeCloseTo(
            12.075 + (baseline === "middle" ? 12 : 0),
            1
        );

        view.paramRuntime.setValue("leading", 2);
        const lines = draw().querySelectorAll("tspan");
        expect(
            Number(lines[2].getAttribute("y")) -
                Number(lines[0].getAttribute("y"))
        ).toBeCloseTo(40);
        expect(blocks()[0].y - before).toBeCloseTo(40);
    }
);

test("adjusts the margin for the subtitle's own spacing", async () => {
    const { view, draw, blocks } = await layout({
        params: [{ name: "leading", value: 1 }],
        vconcat: [
            {
                ...point,
                title: {
                    frame: "margin",
                    text: "Heading",
                    subtitle: "A\nB",
                    subtitleFontSize: 12,
                    subtitleLineHeight: { expr: "leading" },
                },
            },
        ],
    });
    draw();
    const before = blocks()[0].height;
    view.paramRuntime.setValue("leading", 2);
    const svg = draw();
    const spans = svg.querySelectorAll("tspan");
    expect(
        Number(spans[1].getAttribute("y")) - Number(spans[0].getAttribute("y"))
    ).toBeCloseTo(24);
    expect(blocks()[0].height - before).toBeCloseTo(12);
});

test("fits each line and hides the entire subtitle on short tracks", async () => {
    const { draw } = await layout({
        vconcat: [
            {
                ...point,
                height: 30,
                title: {
                    frame: "margin",
                    orient: "left",
                    limit: 48,
                    fontSize: 10,
                    text: "Short\nA very long heading",
                    subtitle: "Detail\nMore",
                },
            },
        ],
    });
    const svg = draw();
    expect(
        Array.from(svg.querySelectorAll("tspan"), (t) => t.textContent)
    ).toEqual(["Short", expect.stringMatching(/\.\.\.$/)]);
    expect(svg.querySelectorAll("text")).toHaveLength(1);
});

test("rejects a title that repeatedly changes its own available height", async () => {
    const { draw } = await layout({
        vconcat: [
            {
                ...point,
                height: { grow: 1 },
                title: {
                    fontSize: 20,
                    text: { expr: "height > 320 ? 'A\\nB' : 'A'" },
                },
            },
        ],
    });
    expect(() => draw()).toThrow(/did not settle/);
});

test("uses the current plot width on the first draw and after each resize", async () => {
    const { draw } = await layout({
        width: "container",
        height: 100,
        data: { values: [{ label: "MMMM MMMM" }] },
        config: { style: { caption: { size: 20 } } },
        transform: [
            {
                type: "wrapText",
                field: "label",
                style: "caption",
                limit: { expr: "width - 16" },
            },
        ],
        mark: { type: "text", style: "caption" },
        encoding: { text: { field: "label" } },
    });
    const lines = () =>
        Array.from(draw(110).querySelectorAll("tspan"), (t) => t.textContent);
    expect(lines()).toEqual(["MMMM", "MMMM"]);
    expect(draw(240).querySelector("text").textContent).toBe("MMMM MMMM");
    expect(draw(12).textContent).not.toContain("MMMM");
    expect(lines()).toEqual(["MMMM", "MMMM"]);
});

test("an overlay fits one background to both lines without reserving space", async () => {
    const background = {
        fill: "#abcdef",
        padding: { expr: "pad" },
        stroke: "black",
        cornerRadius: 2,
    };
    const style = "overlay-title";
    const title = {
        style,
        text: { expr: "label" },
        subtitle: "A longer subtitle",
    };
    const { draw, view } = await layout({
        params: [
            { name: "pad", value: 4 },
            { name: "label", value: "Sample A" },
        ],
        config: { style: { [style]: { background } } },
        vconcat: [
            { ...point, name: "plot", title },
            { ...point, title: { style, text: "Plain", background: null } },
        ],
    });
    const svg = draw();
    const selector = '[fill="#abcdef"] rect';
    expect(svg.querySelectorAll(selector)).toHaveLength(1);
    const box = svg.querySelector(selector);
    expect(box.getAttribute("x")).toBe("10.5");
    expect(box.getAttribute("rx")).toBe("2");
    expect(
        box.compareDocumentPosition(svg.querySelector("text")) &
            Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(headings(svg)).toEqual(["Sample A", "A longer subtitle", "Plain"]);
    const plot = view.getDescendants().find((v) => v.name === "plot");
    expect(plot.placementBounds.y).toBe(0);
    view.paramRuntime.setValue("pad", 8);
    view.paramRuntime.setValue("label", "");
    const revised = draw();
    expect(headings(revised)).toEqual(["A longer subtitle", "Plain"]);
    expect(+revised.querySelector(selector).getAttribute("width")).toBeCloseTo(
        +box.getAttribute("width") + 8
    );
    expect(plot.placementBounds.y).toBe(0);
});

test("a full band reserves its padded height even above a short plot", async () => {
    /** @type {import("../../spec/title.js").Title} */
    const title = {
        text: "Heading",
        subtitle: { expr: "detail" },
        anchor: "start",
        frame: "margin",
        // Moving the band must preserve its reserved height.
        dy: 2,
        offset: 0,
        background: {
            extent: "full",
            fill: "#dceae0",
            padding: 6,
            stroke: "black",
            strokeWidth: { expr: "border" },
        },
    };
    const { view, draw } = await layout({
        params: [
            { name: "border", value: 1 },
            { name: "detail", value: "Extra" },
        ],
        vconcat: [{ ...point, name: "plot", height: 12, title }],
    });
    const plot = view.getDescendants().find((v) => v.name === "plot");
    const svg = draw();
    expect(headings(svg)).toEqual(["Heading", "Extra"]);
    const box = svg.querySelector('[fill="#dceae0"] rect');
    expect(+box.getAttribute("y")).toBe(2.5);
    expect(+box.getAttribute("width")).toBe(519);
    const top = plot.placementBounds.y;
    expect(top).toBe(Math.ceil(+box.getAttribute("height") + 1));
    view.paramRuntime.setValue("border", 3);
    const resized = draw(240);
    expect(
        +resized.querySelector('[fill="#dceae0"] rect').getAttribute("width")
    ).toBe(237);
    expect(plot.placementBounds.y).toBe(top + 4);
    view.paramRuntime.setValue("detail", "");
    expect(headings(draw())).toEqual(["Heading"]);
    expect(plot.placementBounds.y).toBeLessThan(top);
});

test("only facet dimension titles inherit a background", async () => {
    const { draw } = await layout({
        data: { values: [{ group: "A", category: "B" }] },
        config: {
            title: {
                subtitleLayout: "inline",
                background: { fill: "#abcdef" },
            },
        },
        facet: {
            column: { field: "group" },
            row: {
                field: "category",
                header: { angle: -45 },
                title: "Rows",
            },
        },
        spec: { mark: "point", width: 100, height: 100 },
    });
    const svg = draw();
    expect(headings(svg)).toEqual(
        expect.arrayContaining(["A", "B", "group", "Rows"])
    );
    expect(svg.querySelectorAll('[fill="#abcdef"] rect')).toHaveLength(2);
});

test("layout footprints follow a translated title as the frame shrinks", async () => {
    const title = {
        text: "A long heading\nthat needs truncation",
        dx: 25,
        background: { fill: "white" },
    };
    const { draw, view, blocks } = await layout({
        vconcat: [{ ...point, title }],
    });
    const chrome = () =>
        view
            .getLayoutFootprints()
            .filter((f) => f.chrome)
            .map((f) => f.coords);
    // Below the ellipsis width only a newline survives truncation.
    const selector = '[data-mark-type="rect"] rect';
    expect(draw(54).querySelector(selector)).toBeNull();
    expect(chrome()).toEqual([]);
    expect(draw(120).querySelector(selector)).not.toBeNull();
    expect(blocks()[0].x2).toBeLessThanOrEqual(120);
    expect(chrome()).toEqual([blocks()[0]]);
    expect(draw(54).querySelector(selector)).toBeNull();
    expect(chrome()).toEqual([]);
});

test.each(/** @type {const} */ (["left", "right"]))(
    "rotated %s margin stacks face the plot across unequal axes",
    async (orient) => {
        const left = orient === "left";
        const { draw, blocks } = await layout({
            data: { values: [{ n: 100 }] },
            config: {
                title: {
                    orient,
                    frame: "margin",
                    angle: left ? -90 : 90,
                    anchor: "start",
                    dy: left ? -6 : 6,
                    background: {
                        extent: "full",
                        fill: "#abcabc",
                        padding: { left: 3, right: 7, top: 2, bottom: 2 },
                    },
                },
            },
            vconcat: [
                {
                    ...point,
                    height: 120,
                    title: { text: "One\nTwo", subtitle: "Detail" },
                },
                {
                    ...point,
                    height: 120,
                    title: "B",
                    encoding: {
                        y: {
                            field: "n",
                            type: "quantitative",
                            axis: { orient, minExtent: 70, title: null },
                        },
                    },
                },
            ],
        });
        const svg = draw();
        const [a, b] = blocks();
        expect(left ? a.x : a.x2).toBeCloseTo(left ? b.x : b.x2);
        expect(a.height).toBe(120);
        expect(a.width - b.width).toBeCloseTo(
            13 * 1.2 + 3 + (11 * 37.622) / 41.454
        );
        const [heading, detail] = Array.from(svg.querySelectorAll("text"));
        expect(heading.querySelectorAll("tspan")).toHaveLength(2);
        const [x, y] = origin(heading);
        expect(y).toBeCloseTo(left ? a.y2 - 8 : a.y + 8);
        expect((origin(detail)[0] - x) * (left ? 1 : -1)).toBeGreaterThan(0);
    }
);

/** @param {Element} text */
function origin(text) {
    return text
        .getAttribute("transform")
        .split(")")[0]
        .slice("translate(".length)
        .split(" ")
        .map(Number);
}

test("centers inline runs on a shared baseline and limits their combined width", async () => {
    const { draw, blocks, view } = await layout({
        params: [{ name: "heading", value: "Read\r\ndepth" }],
        config: {
            style: {
                compact: { subtitleLayout: "inline", subtitlePadding: 6 },
            },
        },
        vconcat: [
            {
                title: {
                    style: "compact",
                    text: { expr: "heading" },
                    subtitle: "a long description",
                    fontSize: 18,
                    subtitleFontSize: 11,
                    limit: 130,
                },
                ...point,
            },
        ],
    });
    const svg = draw();
    expect(headings(svg)).toEqual([
        "Read depth",
        expect.stringMatching(/\.\.\.$/),
    ]);
    const [main, detail] = Array.from(svg.querySelectorAll("text"));
    const [box] = blocks();
    expect(box.x + box.width / 2).toBeCloseTo(260);
    expect(box.width).toBeLessThanOrEqual(130);
    expect(origin(main)[0]).toBeCloseTo(box.x, 1);
    expect(origin(main)[1]).toBeCloseTo(origin(detail)[1]);
    expect([main, detail].map((t) => t.getAttribute("dy"))).toEqual(["0", "0"]);
    view.paramRuntime.setValue("heading", "");
    const alone = draw();
    expect(headings(alone)).toEqual(["a long description"]);
    expect(origin(alone.querySelector("text"))[0]).toBeCloseTo(
        blocks()[0].x,
        1
    );
});

test("resizing a side title restores its inline subtitle without moving the plot", async () => {
    const { draw, view, blocks } = await layout({
        config: {
            title: {
                subtitleLayout: "inline",
                orient: "left",
                subtitleFontSize: 20,
                background: { fill: "#abcabc", padding: 2 },
            },
        },
        vconcat: [
            {
                ...point,
                name: "plot",
                title: { text: "Signal", subtitle: "Read depth" },
            },
        ],
    });
    const plot = view.getDescendants().find((v) => v.name === "plot");
    const full = draw();
    const [main, detail] = Array.from(full.querySelectorAll("text"), origin);
    expect(main[0]).toBeCloseTo(detail[0]);
    expect(main[1]).toBeGreaterThan(detail[1]);
    const x = plot.placementBounds.x;
    const headingHeight = main[1] - detail[1] - 3 + 4;
    expect(headings(draw(520, 90))).toEqual([
        "Signal",
        expect.stringMatching(/\.\.\.$/),
    ]);
    expect(headings(draw(520, Math.ceil(headingHeight)))).toEqual(["Signal"]);
    expect(blocks()[0].height).toBeCloseTo(headingHeight, 1);
    expect(plot.placementBounds.x).toBe(x);
    expect(headings(draw(520, 28))).toEqual([expect.stringMatching(/\.\.\.$/)]);
    expect(draw(520, 8).querySelector('[fill="#abcabc"] rect')).toBeNull();
    expect(headings(draw())).toEqual(["Signal", "Read depth"]);
});
