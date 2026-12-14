// @vitest-environment jsdom
import histogram from "../../../../examples/core/vertical-tracks/marginal-histograms.json" with { type: "json" };
import refseq from "../../../../examples/docs/examples/genomic-data/scored-refSeq-genes.json" with { type: "json" };
import { expect, test, vi } from "vitest";
import { createHeadlessEngine, createTestViewContext } from "./testUtils.js";
import { createSvg } from "../rendering/svg/index.js";
import { getSpecErrorLocation } from "../utils/specError.js";
import SurroundView from "./surroundView.js";
import ConcatView from "./concatView.js";

import { INTERNAL_DEFAULT_CONFIG } from "../config/defaultConfig.js";
import { resolveBaseConfig } from "../config/resolveConfig.js";
import { DEFAULT_THEME_NAME, resolveThemeSelection } from "../config/themes.js";

const baseConfig = resolveBaseConfig({
    defaultConfig: INTERNAL_DEFAULT_CONFIG,
    builtInTheme: resolveThemeSelection(DEFAULT_THEME_NAME),
});

/** @param {string} field @returns {import("../spec/channel.js").PositionFieldDef} */
const quantitative = (field) => ({
    field,
    type: /** @type {const} */ ("quantitative"),
    axis: null,
});

test("one template follows both matrix scales with independent count baselines", async () => {
    /** @type {import("../spec/view.js").LayerSpec} */
    const track = {
        height: 36,
        encoding: { x: quantitative("start"), x2: { field: "end" } },
        layer: [
            { mark: "rect", encoding: { y: quantitative("count") } },
            { mark: "text", encoding: { text: { field: "label" } } },
            { mark: "rule", encoding: { x2: null } },
        ],
    };
    const { view } = await createHeadlessEngine(
        {
            templates: { track },
            data: { values: [{ start: 1, end: 3, count: 7, label: "band" }] },
            spec: {
                name: "matrix",
                mark: "point",
                encoding: { x: quantitative("start"), y: quantitative("end") },
            },
            scales: { x: { domain: [0, 5] }, y: { domain: [0, 4] } },
            surround: {
                top: [{ name: "columns", import: { template: "track" } }],
                left: [
                    {
                        name: "rows",
                        import: { template: "track", transpose: true },
                    },
                ],
            },
        },
        { contextOptions: { baseConfig } }
    );
    const { svg } = createSvg({
        viewRoot: view,
        logicalWidth: 320,
        logicalHeight: 240,
    });
    if (!(view instanceof SurroundView)) throw new Error("Expected surround");
    const top = view.findDescendantByName("columns");
    const left = view.findDescendantByName("rows");
    const center = view.findDescendantByName("matrix");
    expect(left.coords.width).toBe(36);
    expect(top.coords.height).toBe(36);
    expect(left.getScaleResolution("y")).toBe(center.getScaleResolution("y"));
    expect(top.getScaleResolution("x")).toBe(center.getScaleResolution("x"));
    expect(left.getScaleResolution("x").getScale()(0)).toBe(1);
    expect(top.getScaleResolution("y").getScale()(0)).toBe(0);
    expect(svg.textContent.match(/band/g)).toHaveLength(2);
    const lines = Array.from(svg.querySelectorAll("line"));
    expect(
        lines.some(
            (line) => line.getAttribute("x1") === line.getAttribute("x2")
        )
    ).toBe(true);
    expect(
        lines.some(
            (line) => line.getAttribute("y1") === line.getAttribute("y2")
        )
    ).toBe(true);
    expect(track.height).toBe(36);
});

test("dynamic imports use the live y resolution and reject before changing it", async () => {
    const bad = {
        type: /** @type {const} */ ("formula"),
        expr: "width + datum.width",
        as: "size",
    };
    const context = createTestViewContext();
    context.getSpecOrigin = (source) =>
        source === bad ? "bad formula" : undefined;
    const { view } = await createHeadlessEngine(
        {
            templates: {
                track: {
                    mark: "point",
                    encoding: { x: quantitative("width") },
                    transform: [{ type: "filter", expr: "datum.width > 0" }],
                },
                invalid: {
                    layer: [
                        { mark: "rect" },
                        { mark: "text", transform: [bad] },
                    ],
                },
            },
            data: { values: [{ width: 3 }] },
            hconcat: [
                { mark: "point", encoding: { y: quantitative("width") } },
            ],
        },
        { context }
    );
    if (!(view instanceof ConcatView)) throw new Error("Expected hconcat");
    const shared = view.getScaleResolution("y");
    await expect(
        view.addChildSpec({ import: { template: "invalid", transpose: true } })
    ).rejects.toSatisfy(
        (error) => getSpecErrorLocation(error)?.origin === "bad formula"
    );
    expect(view.children).toHaveLength(1);
    const child = await view.addChildSpec({
        import: { template: "track", transpose: true },
    });
    expect(child.getScaleResolution("y")).toBe(shared);
    await view.removeChildAt(1);
    expect(child.getDataReadout()).toBeUndefined();
    expect(view.getScaleResolution("y")).toBe(shared);
});

test("URL imports keep their relative data path and rotate explicit guides", async () => {
    const fetch = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
            Response.json({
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
                        import: { url: "a/track.json", transpose: true },
                    },
                ],
            },
            { context: createTestViewContext({ allowImport: true }) }
        );
        if (!(view instanceof ConcatView)) throw new Error("Expected concat");
        expect(fetch.mock.calls[1][0]).toBe(
            "https://example.org/a/points.json"
        );
        expect(view.findDescendantByName("side").spec).toMatchObject({
            encoding: { y: { axis: { orient: "right" } } },
        });
    } finally {
        fetch.mockRestore();
    }
});

test("parent x scales cannot be reversed by a track", async () => {
    await expect(
        createHeadlessEngine({
            templates: {
                track: { mark: "rect", encoding: { y: quantitative("count") } },
            },
            vconcat: [{ import: { template: "track", transpose: true } }],
        })
    ).rejects.toThrow("local to the track");
});

test("inherits the triangle restriction from the host", async () => {
    await expect(
        createHeadlessEngine({
            templates: { track: { mark: "rect" } },
            projection: "triangle",
            layer: [{ import: { template: "track", transpose: true } }],
        })
    ).rejects.toThrow("inherited triangle");
});

test("rejects scale expressions inside a nested mark", async () => {
    await expect(
        createHeadlessEngine({
            templates: {
                track: {
                    layer: [
                        {
                            mark: {
                                type: "point",
                                size: { expr: "domain('x')[0]" },
                            },
                        },
                    ],
                },
            },
            hconcat: [{ import: { template: "track", transpose: true } }],
        })
    ).rejects.toThrow("domain('x')");
});

test("reversed lanes become forward columns with the authored step", async () => {
    const { view } = await createHeadlessEngine({
        templates: {
            track: {
                height: { step: 29 },
                scales: { y: { type: "index", domain: [0, 3], reverse: true } },
                mark: "rect",
                encoding: { y: { type: "ordinal", field: "lane", axis: null } },
            },
        },
        data: { values: [{ lane: 1 }] },
        hconcat: [{ import: { template: "track", transpose: true } }],
    });
    if (!(view instanceof ConcatView)) throw new Error("Expected concat");
    const track = view.children[0];
    const x = track.getScaleResolution("x").getScale();
    expect(x(0)).toBeLessThan(x(2));
    expect(track.getSize().width.px).toBe(87);
});

test("RefSeq uses the locus for scored labels, strand offsets and semantic zoom", async () => {
    // Keep the published dataflow and tune the same source for both placements.
    const track = structuredClone(refseq);
    track.height.step = 29;
    Object.assign(track.encoding.y.scale, {
        paddingInner: 0.58,
        paddingOuter: 0.45,
    });
    const symbols = track.layer.find((layer) => layer.name === "symbols");
    symbols.transform.find((t) => t.type === "filterScoredLabels").padding = 8;
    for (const layer of symbols.layer)
        Object.assign(layer.mark, { yOffset: 12 });
    const values = ["-", "+"].map((strand, i) => ({
        chrom: "chr1",
        start: 1000 + 5000 * i,
        length: 1500,
        exons: "0,500,500,500",
        strand,
        symbol: "Gene" + i,
        score: 1,
    }));
    const genes = /** @type {import("../spec/view.js").LayerSpec} */ (
        /** @type {unknown} */ ({ ...track, data: { values } })
    );
    const { view } = await createHeadlessEngine(
        {
            assembly: "hg38",
            templates: { genes },
            scales: { y: { type: "locus", domain: [0, 10000] } },
            hconcat: [{ import: { template: "genes", transpose: true } }],
        },
        { contextOptions: { baseConfig } }
    );
    if (!(view instanceof ConcatView)) throw new Error("Expected concat");
    const render = () =>
        createSvg({ viewRoot: view, logicalWidth: 280, logicalHeight: 600 })
            .svg;
    render();
    view.visit((child) => {
        child.handleBroadcast({ type: "layoutComputed" });
    });
    await view.paramRuntime.whenPropagated();
    const svg = render();
    const arrows = view.findDescendantByName("arrows");
    expect(arrows.getOpacity()).toBe(1);
    expect(svg.querySelectorAll('[data-name="exons"] rect')).toHaveLength(4);
    expect(svg.querySelector('[data-name="labels"]').textContent).toContain(
        "Gene0"
    );
    // The negative strand sits below its label and the positive one above.
    const labels = svg.querySelectorAll('[data-name="labels"] text');
    const glyphs = svg.querySelectorAll('[data-name="arrows"] path');
    const offsets = Array.from(glyphs, (glyph, i) => {
        const [, angle, x, y] = glyph
            .getAttribute("transform")
            .match(/rotate\(([-.0-9]+) ([.0-9]+) ([.0-9]+)\)/);
        const [, labelX, labelY] = labels[i]
            .getAttribute("transform")
            .match(/translate\(([.0-9]+) ([.0-9]+)\)/);
        expect(+angle).toBe(-90);
        expect(+x).toBeCloseTo(+labelX, 0);
        return +y - +labelY;
    });
    expect(offsets[0]).toBeGreaterThan(0);
    expect(offsets[1]).toBeLessThan(0);

    await arrows.getScaleResolution("y").zoomTo([0, 200000000], false);
    await view.paramRuntime.whenPropagated();
    render();
    expect(arrows.getOpacity()).toBe(0);
});

test("both histogram orientations filter on both original brush fields before binning", async () => {
    // Only the first two rows fall inside both intervals.
    const values = [
        [39, 17.1],
        [39.5, 18.3],
        [39, 21],
        [51, 17.4],
    ].map(([length, depth]) => ({
        "Beak Length (mm)": length,
        "Beak Depth (mm)": depth,
    }));
    const spec = /** @type {import("../spec/root.js").RootSpec} */ (
        /** @type {unknown} */ ({ ...histogram, data: { values } })
    );
    const { view } = await createHeadlessEngine(spec, {
        contextOptions: { baseConfig },
    });
    if (!(view instanceof SurroundView)) throw new Error("Expected surround");
    /** @param {string} name */
    const bins = (name) => {
        const selected = view
            .findDescendantByName(name)
            .getDescendants()
            .find((child) => child.name === "selected");
        return Array.from(selected.getDataReadout().getData(), (row) => [
            row.start,
            row.count,
        ]);
    };
    expect(bins("length-histogram")).toEqual([[38, 2]]);
    expect(bins("depth-histogram")).toEqual([
        [17, 1],
        [18, 1],
    ]);
});

test("the parent controls genomic direction even on the opposite side", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{ pos: 2, count: 5 }] },
        templates: {
            track: {
                height: 20,
                mark: "rect",
                encoding: { x: quantitative("pos"), y: quantitative("count") },
            },
        },
        scales: { y: { domain: [0, 10], reverse: true } },
        spec: { mark: "point", encoding: { y: quantitative("pos") } },
        surround: {
            right: [
                {
                    name: "opposite",
                    import: { template: "track", transpose: true },
                },
            ],
        },
    });
    if (!(view instanceof SurroundView)) throw new Error("Expected surround");
    const side = view.findDescendantByName("opposite");
    expect(side.getScaleResolution("y").getScale()(0)).toBe(1);
    // Placement does not mirror a quarter turn. Zero is still at the right edge.
    expect(side.getScaleResolution("x").getScale()(0)).toBe(1);
});

test.each([
    [{ mark: "link" }, "link"],
    [
        { mark: "point", encoding: { xOffset: quantitative("value") } },
        "direct pixel offset",
    ],
    [
        {
            mark: "rule",
            encoding: { x: quantitative("start"), y: quantitative("end") },
        },
        "rule endpoint",
    ],
    [{ mark: { type: "rect", cornerRadiusTopLeft: 2 } }, "cornerRadiusTopLeft"],
    [
        { mark: "point", params: [{ name: "brush", select: "interval" }] },
        "import site",
    ],
    [{ import: { template: "another" } }, "import"],
])("rejects unsupported track declarations (%s)", async (track, reason) => {
    await expect(
        createHeadlessEngine({
            templates: {
                track: /** @type {import("../spec/view.js").ViewSpec} */ (
                    track
                ),
            },
            hconcat: [{ import: { template: "track", transpose: true } }],
        })
    ).rejects.toThrow(reason);
});
