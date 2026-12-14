// @vitest-environment jsdom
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
