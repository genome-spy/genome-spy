// @vitest-environment jsdom

import { prepareSeries } from "@genome-spy/webgpu-renderer/series";
import { createViewMutationApi } from "../../view/viewMutationApi.js";
import { beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";

const mocks = vi.hoisted(() => {
    const handle = {
        markId: 7,
        batchUpdates: vi.fn((update) => update()),
        series: { replace: vi.fn(), canReplace: vi.fn(() => true) },
        scales: {
            x: {
                default: {
                    setDomain: vi.fn(),
                    setViewport: vi.fn(),
                    setRange: vi.fn(),
                    setPadding: vi.fn(),
                    setGapPositions: vi.fn(),
                    setGapWidth: vi.fn(),
                },
            },
        },
        values: {
            size: { default: { set: vi.fn() } },
        },
        properties: {},
        extraValues: {},
        scalarSlots: {},
        selections: {},
    };
    const placementHandle = {
        placementSetId: 11,
        count: 1,
        replace: vi.fn(),
        destroy: vi.fn(),
    };
    const renderer = {
        seriesLayout: vi.fn(() => ({})),
        createMark: vi.fn(
            (/** @type {unknown} */ _definition, /** @type {any} */ config) =>
                "update" in (config.channels?.x?.scale ?? {})
                    ? { ...handle, scales: {} }
                    : handle
        ),
        createPlacementSet: vi.fn(() => placementHandle),
        createSharedScale: vi.fn(
            /**
             * @param {import("@genome-spy/webgpu-renderer").ChannelScale} _scale
             * @returns {import("@genome-spy/webgpu-renderer").SharedScaleHandle | undefined}
             */
            (_scale) => undefined
        ),
        updateGlobals: vi.fn(),
        destroyMark: vi.fn(),
        destroy: vi.fn(),
        render: vi.fn(),
        renderPicking: vi.fn(),
        pick: vi.fn(async () => 42),
        createDetachedTarget: vi.fn(),
    };
    return {
        handle,
        placementHandle,
        renderer,
        createRenderer: vi.fn(
            async (
                /** @type {HTMLCanvasElement} */ _canvas,
                /** @type {import("@genome-spy/webgpu-renderer").RendererOptions} */ _options
            ) => renderer
        ),
    };
});

vi.mock("@genome-spy/webgpu-renderer/series", async (importOriginal) => ({
    ...(await importOriginal()),
    prepareSeries: vi.fn(() => ({})),
}));

vi.mock("@genome-spy/webgpu-renderer", () => ({
    createRenderer: mocks.createRenderer,
}));

vi.mock("./webGpuMarkAdapter.js", async (importOriginal) => ({
    ...(await importOriginal()),
    /** @param {unknown} _mark @param {string} name */
    getWebGpuCategorySelectionBinding: (_mark, name) =>
        name === "categorySet" ? { param: "chosen", input: "fill" } : undefined,
}));

vi.mock("../canvasSizeHelper.js", () => ({
    default: class {
        invalidate() {}
        getLogicalCanvasSize() {
            return { width: 100, height: 50 };
        }
        getPhysicalCanvasSize() {
            return { width: 200, height: 100 };
        }
        getDevicePixelRatio() {
            return 2;
        }
        finalize() {}
    },
}));

import WebGpuSurface from "./webGpuSurface.js";
import WebGpuViewRenderingContext from "./webGpuViewRenderingContext.js";
import { createWebGpuMarkConfig as translateMark } from "./webGpuMarkAdapter.js";
import { getPackedMarkData } from "./webGpuMarkData.js";

/** @param {Parameters<typeof translateMark>[0]} mark @param {Parameters<typeof translateMark>[1]} coords */
function createWebGpuMarkConfig(mark, coords) {
    return translateMark(mark, coords, getPackedMarkData(mark).data);
}
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import Rectangle from "../../view/layout/rectangle.js";
import UnitView from "../../view/unitView.js";

beforeEach(() => {
    vi.clearAllMocks();
    mocks.handle.values = {
        size: { default: { set: vi.fn() } },
    };
    mocks.handle.properties = {};
    mocks.handle.extraValues = {};
    mocks.handle.scalarSlots = {};
    mocks.handle.selections = {};
    mocks.renderer.createDetachedTarget.mockReset();
    mocks.renderer.createSharedScale.mockReset();
});

/**
 * @param {WebGpuSurface} surface
 * @param {any} mark
 * @param {any} definition
 * @param {any} config
 * @param {any} [options]
 * @param {Record<string, {value: any}>} [properties]
 */
function useMark(surface, mark, definition, config, options, properties) {
    configureMockMark(mark, definition);
    surface.updateMark(mark, { definition, config, properties });
    const { placement, ...drawOptions } = options ?? {};
    const draw = {
        mark: mocks.handle,
        ...drawOptions,
        ...(placement
            ? {
                  placement: {
                      set: { placementSetId: -1 },
                      ...(placement.index === undefined
                          ? {}
                          : { index: placement.index }),
                      ...(placement.clipToPlacement
                          ? {
                                clipToPlacement: placement.clipToPlacement,
                            }
                          : {}),
                  },
              }
            : {}),
    };
    surface.prepareDraw(mark, draw, placement?.source);
    return draw;
}

/** @param {any} mark @param {any} definition */
function configureMockMark(mark, definition) {
    mark.encoders ??= {};
    mark.unitView ??= {};
    mark.unitView.getPathString ??= () => "root/test-view";
    mark.getType ??= () => definition.type;
    mark.getRenderingRevision ??= /** @type {() => undefined} */ (
        () => undefined
    );
}

describe("WebGpuSurface", () => {
    test("reuses prepared fields on redraw and replaces them on publication", async () => {
        const { view } = await createHeadlessEngine({
            mark: "rect",
            datasets: { cells: [{ x: 1, base: "A" }] },
            data: { name: "cells" },
            encoding: {
                x: {
                    field: "x",
                    type: "index",
                    buildIndex: true,
                    axis: null,
                    scale: { domain: [0, 10], zoom: true },
                },
                x2: { field: "x", band: 1 },
                y: { value: 0 },
                y2: { value: 1 },
                fill: {
                    field: "base",
                    type: "nominal",
                    scale: { domain: ["A", "C"] },
                    legend: null,
                },
            },
        });
        const unit = /** @type {UnitView} */ (view);
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => {
            surface.finalize();
            view.disposeSubtree();
        });
        const datasets = createViewMutationApi({ viewRoot: view }).root()
            .datasets;
        const frame = new WebGpuViewRenderingContext({ surface });
        frame.pushView(unit, Rectangle.create(0, 0, 100, 50));
        frame.renderMark(unit.mark, {});
        frame.popView(unit);
        frame.finish();

        const latestSeries = () => vi.mocked(prepareSeries).mock.lastCall[1];
        frame.render();
        expect(mocks.renderer.seriesLayout).toHaveBeenCalledOnce();
        expect(latestSeries().fill).toBeInstanceOf(Uint8Array);
        frame.renderPicking();

        const update = (/** @type {boolean} */ prepare) =>
            surface.updateMark(
                unit.mark,
                translateMark(
                    unit.mark,
                    Rectangle.create(0, 0, 120, 50),
                    getPackedMarkData(unit.mark).data,
                    undefined,
                    prepare
                )
            );
        update(true);
        expect(prepareSeries).toHaveBeenCalledOnce();

        datasets.set("cells", [{ x: 2, base: "C" }]);
        frame.render();
        expect(mocks.handle.series.replace).toHaveBeenCalledOnce();
        expect(mocks.handle.series.replace.mock.lastCall[0]).toBe(
            vi.mocked(prepareSeries).mock.results.at(-1).value
        );
        expect(latestSeries().x).toEqual(Uint32Array.of(2));

        datasets.set("cells", []);
        frame.render();
        expect(frame.renderPicking()).toHaveLength(0);
        expect(prepareSeries).toHaveBeenCalledTimes(2);

        // A wider category changes GPU storage. Switching to ordinary inputs
        // afterwards must preserve the width even for a small ID.
        const indexer = /** @type {any} */ (unit.mark.encoders.fill.scale.props)
            .domainIndexer;
        indexer.addAll(Array.from({ length: 260 }, (_, i) => String(i)));
        mocks.handle.series.canReplace.mockReturnValueOnce(false);
        datasets.set("cells", [{ x: 3, base: "259" }]);
        frame.render();
        expect(latestSeries().fill).toBeInstanceOf(Uint16Array);
        expect(frame.renderPicking()).toHaveLength(1);
        expect(mocks.renderer.createMark).toHaveBeenCalledTimes(2);
        datasets.set("cells", [{ x: 4, base: "A" }]);
        update(false);
        expect(
            mocks.renderer.createMark.mock.lastCall[1].channels.fill.data
        ).toBeInstanceOf(Uint16Array);
        update(true);
        expect(mocks.renderer.createMark).toHaveBeenCalledTimes(4);
        expect(latestSeries().fill).toBeInstanceOf(Uint16Array);
    });

    test("shares cut updates and recompiles borrowers when static gap mode changes", async () => {
        const scale = {
            type: /** @type {const} */ ("index"),
            domain: [0, 16],
            gapPositions: [8],
            gapWidth: 0,
        };
        const { view } = await createHeadlessEngine({
            scales: { x: scale },
            data: { values: [{ start: 0, end: 16 }] },
            encoding: {
                x: { field: "start", type: "index", axis: null },
                x2: { field: "end" },
                fill: { value: "black" },
                stroke: { value: null },
            },
            layer: [{ mark: "rect" }, { mark: "rect" }],
        });
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => {
            view.disposeSubtree();
            surface.finalize();
        });
        /** @type {{update: ReturnType<typeof vi.fn>, destroy: ReturnType<typeof vi.fn>}[]} */
        const handles = [];
        mocks.renderer.createSharedScale.mockImplementation(() => {
            const handle = { update: vi.fn(), destroy: vi.fn() };
            handles.push(handle);
            return handle;
        });
        const units = Array.from(
            view.getDescendants().filter((child) => child instanceof UnitView)
        );
        const resolution = units[0].getScaleResolution("x");
        const frame = new WebGpuViewRenderingContext({ surface });
        for (const unit of units) {
            frame.pushView(unit, Rectangle.create(0, 0, 100, 50));
            frame.renderMark(unit.mark, {});
            frame.popView(unit);
        }
        frame.finish();
        frame.render();
        expect(handles[0].update).toHaveBeenCalledOnce();

        const changeGaps = (
            /** @type {number} */ gapWidth,
            /** @type {number[]} */ gapPositions
        ) =>
            resolution.attachViewLevelScaleProps(view, {
                ...scale,
                gapWidth,
                gapPositions,
            });
        changeGaps(6, [8]);
        frame.render();
        expect(handles.at(-1).update).toHaveBeenLastCalledWith(
            expect.objectContaining({
                gapPositions: [8],
                gapWidth: 6,
            })
        );
        expect(mocks.renderer.createMark).toHaveBeenCalledTimes(4);

        changeGaps(6, [4, 8]);
        frame.renderPicking();
        expect(handles.at(-1).update).toHaveBeenLastCalledWith(
            expect.objectContaining({ gapPositions: [4, 8], gapWidth: 6 })
        );
        expect(
            mocks.handle.scales.x.default.setGapPositions
        ).not.toHaveBeenCalled();
        expect(mocks.renderer.createMark).toHaveBeenCalledTimes(4);

        changeGaps(0, [4, 8]);
        frame.render();
        expect(handles).toHaveLength(3);
        expect(handles[0].destroy).toHaveBeenCalledOnce();
        expect(handles[1].destroy).toHaveBeenCalledOnce();
        expect(mocks.renderer.createSharedScale).toHaveBeenLastCalledWith(
            expect.objectContaining({ gapEnabled: false })
        );
        expect(mocks.renderer.createMark).toHaveBeenCalledTimes(6);
    });

    test("retains old bindings until their marks switch ranges and resumes sharing", async () => {
        const { view } = await createHeadlessEngine({
            resolve: { scale: { x: "shared" } },
            scales: { x: { type: "linear", domain: [0, 10], zoom: true } },
            data: { values: [{ start: 0, end: 8 }] },
            hconcat: Array.from(
                { length: 2 },
                /** @returns {import("../../spec/view.js").UnitSpec} */ () => ({
                    mark: "rect",
                    encoding: {
                        x: { field: "start", type: "quantitative", axis: null },
                        x2: { field: "end" },
                        fill: { value: "black" },
                        stroke: { value: null },
                    },
                })
            ),
        });
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => {
            view.disposeSubtree();
            surface.finalize();
        });
        const original = { update: vi.fn(), destroy: vi.fn() };
        const rejected = { update: vi.fn(), destroy: vi.fn() };
        const resized = { update: vi.fn(), destroy: vi.fn() };
        mocks.renderer.createSharedScale
            .mockReturnValueOnce(original)
            .mockReturnValueOnce(rejected)
            .mockReturnValueOnce(resized);
        const units = Array.from(
            view.getDescendants().filter((child) => child instanceof UnitView)
        );

        /** @param {number[]} widths */
        const render = (widths) => {
            const frame = new WebGpuViewRenderingContext({ surface });
            for (const [i, width] of widths.entries()) {
                const unit = units[i];
                frame.pushView(unit, Rectangle.create(i * 150, 0, width, 50));
                frame.renderMark(unit.mark, {});
                frame.popView(unit);
            }
            frame.finish();
            frame.render();
            return mocks.renderer.createMark.mock.lastCall[1].channels.x.scale;
        };

        expect(render([100, 100])).toBe(original);

        // A failed resize must leave the sibling subscribed to the live scale.
        // Both x and x2 borrow the same new handle.
        vi.mocked(prepareSeries).mockImplementationOnce(() => {
            throw new Error("Cannot prepare series");
        });
        expect(() => render([120])).toThrow("Cannot prepare series");
        await units[1].getScaleResolution("x").zoomTo([1, 8], { duration: 0 });
        surface.updateSharedScales();
        expect(original.update).toHaveBeenLastCalledWith(
            expect.objectContaining({ domain: [1, 8] })
        );
        expect(rejected.destroy).toHaveBeenCalledOnce();
        expect(rejected.update).not.toHaveBeenCalled();

        expect(render([120])).toBe(resized);
        expect(original.destroy).not.toHaveBeenCalled();
        expect(render([120, 100])).toMatchObject({ range: [0, 100] });
        expect(original.destroy).toHaveBeenCalledOnce();
        expect(render([120, 120])).toBe(resized);
        expect(resized.destroy).not.toHaveBeenCalled();
    });

    test("recompiles gap mode on a conditional position with a fixed fallback", async () => {
        const scale = {
            type: /** @type {const} */ ("index"),
            domain: [0, 16],
            gapPositions: [8],
            gapWidth: 0,
        };
        // Core's encoder accepts conditional positions at runtime.
        const x = {
            condition: { param: "chosen", field: "start", type: "index" },
            value: 0,
        };
        const { view } = await createHeadlessEngine({
            scales: { x: scale },
            params: [{ name: "chosen", select: "point" }],
            data: { values: [{ start: 0 }] },
            mark: "rect",
            encoding: {
                x,
                x2: { value: 1 },
                fill: { value: "black" },
            },
        });
        const unit = /** @type {UnitView} */ (view);
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => {
            view.disposeSubtree();
            surface.finalize();
        });
        const frame = new WebGpuViewRenderingContext({ surface });
        frame.pushView(unit, Rectangle.create(0, 0, 100, 50));
        frame.renderMark(unit.mark, {});
        frame.popView(unit);
        frame.finish();
        frame.render();

        unit.getScaleResolution("x").attachViewLevelScaleProps(unit, {
            ...scale,
            gapWidth: 6,
        });
        frame.render();
        expect(mocks.renderer.createMark).toHaveBeenCalledTimes(2);
    });

    test.each([
        { type: /** @type {const} */ ("linear"), shares: true },
        { type: /** @type {const} */ ("null"), shares: false },
    ])(
        "binds layered $type positions according to their source scale",
        async ({ type, shares }) => {
            const { view } = await createHeadlessEngine({
                scales: { x: { type, domain: [0, 4] } },
                data: { values: [{ start: 0.25, end: 0.5 }] },
                encoding: {
                    x: { field: "start", type: "quantitative", axis: null },
                    fill: { value: "black" },
                    stroke: { value: null },
                },
                layer: [
                    { mark: "rect", encoding: { x2: { value: 0.9 } } },
                    { mark: "rect", encoding: { x2: { field: "end" } } },
                ],
            });
            onTestFinished(() => view.disposeSubtree());
            const surface = new WebGpuSurface(
                /** @type {any} */ ({
                    container: document.body,
                    onCanvasResize: vi.fn(),
                })
            );
            await surface.initialize();
            onTestFinished(() => surface.finalize());
            const shared = {
                update: vi.fn(),
                destroy: vi.fn(),
            };
            mocks.renderer.createSharedScale.mockReturnValue(shared);

            for (const unit of view
                .getDescendants()
                .filter((view) => view instanceof UnitView)) {
                const { mark } = unit;
                const { definition, config, properties } =
                    createWebGpuMarkConfig(
                        mark,
                        Rectangle.create(0, 0, 100, 50)
                    );
                surface.updateMark(mark, { definition, config, properties });
            }
            const endpoints = mocks.renderer.createMark.mock.calls.flatMap(
                ([, config]) => {
                    const { x, x2 } = config.channels;
                    return [x, x2];
                }
            );

            expect(mocks.renderer.createSharedScale).toHaveBeenCalledTimes(
                Number(shares)
            );
            for (const [index, endpoint] of endpoints.entries()) {
                if (shares && index !== 1) {
                    expect(endpoint.scale).toBe(shared);
                } else {
                    expect(endpoint.scale).not.toBe(shared);
                }
            }
            surface.updateSharedScales();
            surface.updateSharedScales();
            expect(shared.update).toHaveBeenCalledTimes(Number(shares));
            if (shares) {
                expect(shared.update).toHaveBeenCalledWith(
                    expect.objectContaining({ domain: [0, 4] })
                );
            }
        }
    );

    test("submits export layouts with detached target dimensions", async () => {
        const detachedHandle = {
            render: vi.fn(),
            onSubmittedWorkDone: vi.fn(),
            destroy: vi.fn(),
        };
        mocks.renderer.createDetachedTarget.mockReturnValue(detachedHandle);
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const liveMark = /** @type {any} */ ({});
        const liveDraw = useMark(
            surface,
            liveMark,
            /** @type {any} */ ({ type: "point" }),
            createConfig(0),
            { viewport: { x: 0, y: 0, width: 100, height: 50 } }
        );
        const target = surface.createExportTarget(80, 40, 3);
        /** @type {{width: number, height: number, dpr: number}[]} */
        const observedSizes = [];
        const layoutResult = {
            collectRenderCommands: vi.fn((context) => {
                observedSizes.push({
                    ...surface.getLogicalCanvasSize(),
                    dpr: context.getDevicePixelRatio(),
                });
            }),
        };
        const clearColor = { r: 0, g: 0, b: 0, a: 0 };

        surface.renderLayoutToTarget(
            /** @type {any} */ (layoutResult),
            target,
            clearColor
        );

        expect(target.canvas.width).toBe(240);
        expect(target.canvas.height).toBe(120);
        expect(mocks.renderer.createDetachedTarget).toHaveBeenCalledWith(
            target.canvas,
            { width: 80, height: 40, dpr: 3 }
        );
        expect(observedSizes).toEqual([{ width: 100, height: 50, dpr: 3 }]);
        expect(detachedHandle.render).toHaveBeenCalledWith({
            items: [],
            clearColor,
        });
        expect(surface.getLogicalCanvasSize()).toMatchObject({
            width: 100,
            height: 50,
        });
        expect(surface.getDevicePixelRatio()).toBe(2);
        surface.render([liveDraw]);
        expect(mocks.renderer.render).toHaveBeenCalledWith({
            items: [
                {
                    mark: mocks.handle,
                    viewport: { x: 0, y: 0, width: 100, height: 50 },
                },
            ],
        });
    });

    test("forwards unexpected device loss until the surface is finalized", async () => {
        const container = document.createElement("div");
        const onError = vi.fn();
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
                onError,
            })
        );
        await surface.initialize();
        const onDeviceLoss = mocks.createRenderer.mock.calls[0][1].onDeviceLoss;
        const info = /** @type {GPUDeviceLostInfo} */ (
            /** @type {unknown} */ ({ reason: "unknown", message: "gone" })
        );

        onDeviceLoss(info);

        expect(onError).toHaveBeenCalledOnce();
        expect(onError.mock.calls[0][0]).toMatchObject({
            message: "WebGPU device was lost (unknown): gone",
        });

        surface.finalize();
        onDeviceLoss(info);
        expect(onError).toHaveBeenCalledOnce();
    });

    test("retains repeated mark placement through empty frames until owner disposal", async () => {
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        let dispose = () => {};
        const mark = /** @type {any} */ ({
            unitView: {
                registerDisposer: (/** @type {() => void} */ disposer) => {
                    dispose = disposer;
                },
            },
        });
        const definition = /** @type {any} */ ({ type: "point" });
        const source = surface.updateOccurrencePlacements(
            mark,
            new Float32Array([0, 0, 1, 1])
        );

        useMark(surface, mark, definition, createConfig(0), {
            viewport: { x: 0, y: 0, width: 100, height: 50 },
            placement: { source, index: 0 },
        });

        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();
        expect(mocks.renderer.createMark).toHaveBeenCalledWith(
            definition,
            expect.anything(),
            { label: "root/test-view [point]" }
        );
        expect(mocks.renderer.createPlacementSet).toHaveBeenCalledOnce();
        expect(mocks.renderer.destroyMark).not.toHaveBeenCalled();
        expect(mocks.placementHandle.destroy).not.toHaveBeenCalled();

        dispose();
        expect(mocks.renderer.destroyMark).toHaveBeenCalledWith(7);
        expect(mocks.placementHandle.destroy).toHaveBeenCalledOnce();
    });

    test("updates and reorders a retained mark without recreating it", async () => {
        const container = document.createElement("div");
        const onRenderInvalidated = vi.fn();
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated,
            })
        );
        await surface.initialize();
        const onInvalidate = mocks.createRenderer.mock.calls[0][1].onInvalidate;
        expect(onInvalidate).toEqual(expect.any(Function));
        onInvalidate();
        expect(onRenderInvalidated).toHaveBeenCalledOnce();
        onRenderInvalidated.mockClear();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({})
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "point" })
            );

        const firstDraw = useMark(surface, mark, definition, createConfig(0));
        surface.render([firstDraw]);
        const secondDraw = useMark(surface, mark, definition, createConfig(1));
        surface.render([secondDraw]);

        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();
        expect(mocks.handle.series.replace).toHaveBeenCalledOnce();
        expect(mocks.handle.series.replace).toHaveBeenCalledWith(
            { x: new Float32Array([1, 2]) },
            2
        );
        expect(mocks.handle.scales.x.default.setDomain).toHaveBeenCalledWith([
            1, 11,
        ]);
        expect(mocks.handle.scales.x.default.setRange).not.toHaveBeenCalled();
        expect(mocks.handle.values.size.default.set).toHaveBeenCalledWith(6);
        expect(mocks.renderer.render).toHaveBeenNthCalledWith(1, {
            items: [{ mark: mocks.handle }],
        });
        expect(mocks.renderer.render).toHaveBeenNthCalledWith(2, {
            items: [{ mark: mocks.handle }],
        });
        expect(mocks.renderer.destroyMark).not.toHaveBeenCalled();

        surface.finalize();
        expect(mocks.renderer.destroy).toHaveBeenCalledOnce();
        expect(mocks.renderer.destroyMark).not.toHaveBeenCalled();
        onInvalidate();
        expect(onRenderInvalidated).not.toHaveBeenCalled();
    });

    test("recreates a retained mark when its program key changes", async () => {
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {any} */ ({});
        const getProgramKey = vi.fn(
            (/** @type {any} */ config) => config.shape
        );
        const definition = /** @type {any} */ ({
            type: "point",
            getProgramKey,
        });
        configureMockMark(mark, definition);

        const config = {
            ...createConfig(0),
            shape: "circle",
        };
        surface.updateMark(mark, { definition, config });
        surface.updateMark(mark, { definition, config });
        expect(getProgramKey).toHaveBeenCalledOnce();
        surface.updateMark(mark, {
            definition,
            config: {
                ...createConfig(0),
                shape: "square",
            },
        });

        expect(mocks.renderer.createMark).toHaveBeenCalledTimes(2);
        expect(getProgramKey).toHaveBeenCalledTimes(2);
        expect(mocks.renderer.destroyMark).toHaveBeenCalledWith(7);
    });

    test("replaces a retained program when a categorical input widens", async () => {
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => surface.finalize());
        const mark = /** @type {any} */ ({});
        const definition = /** @type {any} */ ({ type: "point" });
        configureMockMark(mark, definition);
        const config = createConfig(0);
        const update = (/** @type {Uint8Array | Uint16Array} */ data) =>
            surface.updateMark(mark, {
                definition,
                config: {
                    ...config,
                    inputs: { category: { data, type: "u32" } },
                },
            });

        update(new Uint8Array([0, 1]));
        update(new Uint8Array([2, 3]));
        expect(mocks.handle.series.replace).toHaveBeenCalledExactlyOnceWith(
            { x: config.channels.x.data, category: new Uint8Array([2, 3]) },
            2
        );
        update(new Uint16Array([0, 256]));
        expect(mocks.renderer.createMark).toHaveBeenCalledTimes(2);
        expect(mocks.renderer.destroyMark).toHaveBeenCalledExactlyOnceWith(7);
        expect(mocks.handle.series.replace).toHaveBeenCalledOnce();
    });

    test("recreates placement programs when one occurrence becomes many and back", async () => {
        const { view } = await createHeadlessEngine({
            config: { mark: { color: "black" } },
            data: { values: [{ x: 1 }, { x: 2 }] },
            mark: "point",
            encoding: { x: { field: "x", type: "quantitative" } },
        });
        const unit = /** @type {UnitView} */ (view);
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => {
            view.disposeSubtree();
            surface.finalize();
        });
        const coords = Rectangle.create(0, 0, 100, 50);
        const render = (/** @type {number} */ occurrences) => {
            const context = new WebGpuViewRenderingContext({ surface });
            for (let i = 0; i < occurrences; i++) {
                context.pushView(unit, coords);
                context.renderMark(unit.mark, {});
                context.popView(unit);
            }
            context.finish();
            surface.render(context.render());
        };

        render(1);
        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();
        render(2);
        render(2);
        expect(mocks.renderer.createMark).toHaveBeenCalledTimes(2);
        render(1);
        render(1);
        expect(mocks.renderer.createMark).toHaveBeenCalledTimes(3);
        expect(mocks.renderer.destroyMark).toHaveBeenCalledTimes(2);
        expect(
            mocks.renderer.createMark.mock.calls.map(
                (call) => /** @type {any} */ (call)[1].placementIndex
            )
        ).toEqual([undefined, { source: "draw" }, undefined]);
    });

    test("retains placement series updates but recreates different compile modes", async () => {
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => surface.finalize());
        const mark = /** @type {any} */ ({});
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "point" })
            );
        configureMockMark(mark, definition);
        const config = createConfig(0);
        const instance = {
            ...config,
            placementIndex: { data: new Uint32Array([0, 1]), type: "u32" },
        };
        surface.updateMark(mark, {
            definition,
            config: instance,
        });
        const indices = new Uint32Array([1, 0]);
        surface.updateMark(mark, {
            definition,
            config: {
                ...instance,
                placementIndex: { data: indices, type: "u32" },
            },
        });
        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();
        expect(mocks.handle.series.replace).toHaveBeenCalledWith(
            { x: config.channels.x.data, __placementIndex: indices },
            config.count
        );

        surface.updateMark(mark, {
            definition,
            config: {
                ...config,
                placementIndex: { source: "draw" },
            },
        });
        surface.updateMark(mark, {
            definition,
            config: instance,
        });
        surface.updateMark(mark, { definition, config });
        expect(mocks.renderer.createMark).toHaveBeenCalledTimes(4);
        expect(mocks.renderer.destroyMark).toHaveBeenCalledTimes(3);
    });

    test("updates raster tile placement indices without recreating the mark", async () => {
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => surface.finalize());
        const mark = /** @type {any} */ ({});
        const definition = /** @type {any} */ ({ type: "raster" });
        configureMockMark(mark, definition);
        const data = { tiles: {}, cells: {} };
        const config = {
            data,
            placementIndex: { data: new Uint32Array([0]), type: "u32" },
        };
        surface.updateMark(mark, { definition, config });
        surface.updateMark(mark, {
            definition,
            config: { ...config },
        });
        expect(mocks.handle.series.replace).not.toHaveBeenCalled();

        const indices = new Uint32Array([1]);
        surface.updateMark(mark, {
            definition,
            config: {
                ...config,
                placementIndex: { data: indices, type: "u32" },
            },
        });
        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();
        expect(mocks.handle.series.replace).toHaveBeenCalledExactlyOnceWith(
            { ...data, placementIndex: indices },
            undefined
        );
    });

    test("replaces logical text and position series on retained text marks", async () => {
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({})
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "text" })
            );

        useMark(surface, mark, definition, createTextConfig(["0.00000"]));
        useMark(surface, mark, definition, createTextConfig(["-1.0", "1.0"]));

        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();
        expect(mocks.handle.series.replace).toHaveBeenCalledWith(
            {
                text: ["-1.0", "1.0"],
                x: new Float32Array([10, 20]),
            },
            2
        );
    });

    test("retains series when only scales and values change", async () => {
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({})
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "point" })
            );
        const x = new Float32Array([1, 2]);

        useMark(surface, mark, definition, createConfig(0, x));
        useMark(surface, mark, definition, createConfig(1, x));

        expect(mocks.handle.series.replace).not.toHaveBeenCalled();
        expect(mocks.handle.scales.x.default.setDomain).toHaveBeenCalledWith([
            1, 11,
        ]);
        expect(mocks.handle.values.size.default.set).toHaveBeenCalledWith(6);
    });

    test("updates reactive padding alongside a signed index literal without replacing series", async () => {
        const { view } = await createHeadlessEngine({
            params: [{ name: "padding", value: 0 }],
            data: { values: [{ x: 0 }, { x: 1 }] },
            mark: "rect",
            encoding: {
                x: {
                    field: "x",
                    type: "index",
                    scale: {
                        paddingInner: { expr: "padding" },
                        paddingOuter: -0.2,
                    },
                },
                fill: { value: "black" },
                stroke: { value: null },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const { mark } =
            /** @type {import("../../view/unitView.js").default} */ (view);
        mark.initializeData();
        const translated = createWebGpuMarkConfig(
            mark,
            Rectangle.create(0, 0, 100, 50)
        );
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => surface.finalize());

        const { definition, config, properties } = translated;
        surface.updateMark(mark, { definition, config, properties });
        view.paramRuntime.setValue("padding", 0.4);
        await view.paramRuntime.whenPropagated();
        surface.updateMark(mark, { definition, config, properties });

        expect(
            mocks.handle.scales.x.default.setPadding
        ).toHaveBeenCalledExactlyOnceWith(0.4, -0.2);
        expect(mocks.handle.series.replace).not.toHaveBeenCalled();
        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();
    });

    test("reuses owned domains while computed color ranges stay live", async () => {
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {any} */ ({});
        const definition = /** @type {any} */ ({ type: "point" });
        const readDomainEntry = vi.fn();
        const createDomain = () =>
            new Proxy(Object.freeze([200, 5, 900]), {
                get(target, property, receiver) {
                    if (typeof property === "string" && /^\d+$/.test(property))
                        readDomainEntry();
                    return Reflect.get(target, property, receiver);
                },
            });
        let domain = createDomain();
        const range = [
            [0, 0, 0, 1],
            [1, 1, 1, 1],
        ];
        const config = {
            count: 3,
            channels: {
                x: {
                    data: new Uint32Array([200, 5, 900]),
                    type: "u32",
                    scale: {
                        get domain() {
                            return domain;
                        },
                        get range() {
                            return range.map((color) => color.slice());
                        },
                    },
                },
            },
        };
        useMark(surface, mark, definition, config);
        domain = createDomain();
        const replacementConfig = {
            ...config,
            channels: {
                x: {
                    ...config.channels.x,
                    scale: {
                        get domain() {
                            return domain;
                        },
                        get range() {
                            return range.map((color) => color.slice());
                        },
                    },
                },
            },
        };
        useMark(surface, mark, definition, replacementConfig);
        readDomainEntry.mockClear();

        range[0][0] = 0.25;
        useMark(surface, mark, definition, replacementConfig);

        expect(readDomainEntry).not.toHaveBeenCalled();
        expect(mocks.handle.scales.x.default.setDomain).not.toHaveBeenCalled();
        expect(
            mocks.handle.scales.x.default.setRange
        ).toHaveBeenCalledExactlyOnceWith(range);
        domain = Object.freeze([900, 200]);
        useMark(surface, mark, definition, replacementConfig);
        expect(
            mocks.handle.scales.x.default.setDomain
        ).toHaveBeenCalledExactlyOnceWith([900, 200]);
        expect(mocks.handle.series.replace).not.toHaveBeenCalled();
        surface.finalize();
    });

    test("updates categorical gaps without treating category IDs as index camera ranks", async () => {
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {any} */ ({});
        const definition = /** @type {any} */ ({ type: "point" });
        const scale = {
            type: "band",
            viewport:
                /** @type {import("../../scales/scaleBand.js").CategoricalViewport | null} */ (
                    Object.freeze({
                        interval: Object.freeze([0, 3]),
                        gapRanks: Object.freeze([0, 1]),
                    })
                ),
            domain: [200, 5, 900],
            range: [0, 100],
            gapEnabled: true,
            gapPositions: [2],
            gapWidth: 8,
        };
        const config = {
            count: 3,
            channels: {
                x: { data: new Uint32Array([200, 5, 900]), type: "u32", scale },
            },
        };
        useMark(surface, mark, definition, config);
        scale.viewport = { interval: [1, 3], gapRanks: [0.5, 1] };
        useMark(surface, mark, definition, config);
        expect(
            mocks.handle.scales.x.default.setViewport
        ).toHaveBeenCalledExactlyOnceWith(scale.viewport);
        expect(mocks.handle.scales.x.default.setDomain).not.toHaveBeenCalled();
        useMark(surface, mark, definition, config);
        expect(
            mocks.handle.scales.x.default.setViewport
        ).toHaveBeenCalledOnce();
        scale.viewport = { interval: [1.25, 3], gapRanks: [0.75, 1] };
        useMark(surface, mark, definition, config);
        scale.viewport = { interval: [1.25, 3] };
        useMark(surface, mark, definition, config);
        scale.viewport = null;
        useMark(surface, mark, definition, config);
        expect(mocks.handle.scales.x.default.setViewport).toHaveBeenCalledTimes(
            4
        );
        expect(
            mocks.handle.scales.x.default.setViewport
        ).toHaveBeenLastCalledWith(null);
        scale.domain = [900, 200];
        scale.gapPositions = [1];
        scale.gapWidth = 0;
        useMark(surface, mark, definition, config);

        const slot = mocks.handle.scales.x.default;
        expect(slot.setDomain).toHaveBeenCalledExactlyOnceWith([900, 200]);
        expect(slot.setGapPositions).toHaveBeenCalledExactlyOnceWith([1]);
        expect(slot.setGapWidth).toHaveBeenCalledExactlyOnceWith(0);
        expect(mocks.handle.series.replace).not.toHaveBeenCalled();
        surface.finalize();
    });

    test("copies native packed datums and mutable link vectors into renderer storage", async () => {
        const start = 2 ** 32;
        const { view } = await createHeadlessEngine({
            config: { mark: { color: "black" } },
            data: { values: [{}] },
            params: [
                { name: "position", value: start + 4 },
                { name: "distance", value: [10, 20] },
                { name: "revision", value: 0 },
            ],
            layer: [
                {
                    mark: "point",
                    encoding: {
                        x: {
                            datum: { expr: "position" },
                            type: "index",
                            scale: { domain: [start, start + 20] },
                            axis: null,
                        },
                        y: { value: 0.5 },
                    },
                },
                {
                    mark: {
                        type: "link",
                        arcFadingDistance: {
                            expr: "revision >= 0 ? distance : null",
                        },
                    },
                    encoding: {
                        x: { value: 0 },
                        x2: { value: 1 },
                        y: { value: 0 },
                        y2: { value: 1 },
                    },
                },
            ],
        });
        onTestFinished(() => view.disposeSubtree());
        const encodedPosition = new Uint32Array(2);
        const encodedDistance = new Float32Array(2);
        mocks.renderer.createMark
            .mockReturnValueOnce({
                ...mocks.handle,
                values: Object.assign(
                    {
                        x: {
                            default: {
                                set: (/** @type {ArrayLike<number>} */ value) =>
                                    encodedPosition.set(value),
                            },
                        },
                    },
                    mocks.handle.values
                ),
            })
            .mockReturnValueOnce({
                ...mocks.handle,
                markId: 8,
                properties: {
                    arcFadingDistance: {
                        set: (/** @type {ArrayLike<number>} */ value) =>
                            encodedDistance.set(value),
                    },
                },
            });
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => surface.finalize());
        const translations = view
            .getDescendants()
            .filter((child) => child instanceof UnitView)
            .map((unit) => ({
                mark: unit.mark,
                ...createWebGpuMarkConfig(unit.mark, Rectangle.ZERO),
            }));
        const synchronize = () => {
            for (const { mark, definition, config, properties } of translations)
                surface.updateMark(mark, { definition, config, properties });
        };
        synchronize();
        expect(encodedPosition).toEqual(new Uint32Array([1048576, 4]));
        expect(encodedDistance).toEqual(new Float32Array([10, 20]));

        // Another dependency can notify while the expression returns the same array.
        const distance = view.paramRuntime.getValue("distance");
        distance[0] = 15;
        distance[1] = 25;
        view.paramRuntime.runInTransaction(() => {
            view.paramRuntime.setValue("position", start + 9);
            view.paramRuntime.setValue("revision", 1);
        });
        await view.paramRuntime.whenPropagated();

        synchronize();
        expect(encodedPosition).toEqual(new Uint32Array([1048576, 9]));
        expect(encodedDistance).toEqual(new Float32Array([15, 25]));
    });

    test("scale-only updates retain unrelated values while style transactions and replacements stay live", async () => {
        const { view } = await createHeadlessEngine({
            params: [
                { name: "dotSize", value: 4 },
                { name: "baseFraction", value: 0.25 },
                { name: "selectedFraction", value: 0.25 },
                {
                    name: "brush",
                    select: { type: "interval", encodings: ["x"] },
                },
            ],
            data: {
                values: [
                    { x: 0, score: 0.25 },
                    { x: 4, score: 0.75 },
                ],
            },
            mark: {
                type: "point",
                semanticZoomFraction: {
                    base: { expr: "baseFraction" },
                    selected: { expr: "selectedFraction" },
                },
            },
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 4], zoom: true },
                    axis: null,
                },
                y: { value: 0.5 },
                fill: {
                    condition: { param: "brush", value: "red" },
                    value: "black",
                },
                stroke: { value: null },
                size: { value: { expr: "dotSize" } },
                semanticScore: {
                    field: "score",
                    type: "quantitative",
                },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const point = /** @type {import("../../view/unitView.js").default} */ (
            view
        );
        point.mark.initializeData();
        const coords = Rectangle.create(0, 0, 100, 50);
        const translated = createWebGpuMarkConfig(point.mark, coords);
        const config = /** @type {any} */ (translated.config);
        const thresholdSet = vi.fn();
        const selectedThresholdSet = vi.fn();
        const ySet = vi.fn();
        Object.assign(mocks.handle.values, { y: { default: { set: ySet } } });
        mocks.handle.scalarSlots = {
            semanticThreshold: { set: thresholdSet },
            selectedSemanticThreshold: { set: selectedThresholdSet },
        };
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => surface.finalize());
        surface.updateMark(point.mark, translated);
        thresholdSet.mockClear();
        ySet.mockClear();
        const readSize = vi.spyOn(config.channels.size, "value", "get");
        const resolution = point.getScaleResolution("x");

        // Exercise native Mark revisions and adapter getters together, rather
        // than synthesizing a scale-only revision in the surface mock.
        await resolution.zoomTo([0, 2]);
        surface.updateMark(point.mark, translated);
        expect(readSize).not.toHaveBeenCalled();
        expect(ySet).not.toHaveBeenCalled();
        expect(mocks.handle.scales.x.default.setDomain).toHaveBeenCalledWith([
            0, 2,
        ]);
        expect(thresholdSet).toHaveBeenCalledExactlyOnceWith(0.5);
        expect(selectedThresholdSet).toHaveBeenLastCalledWith(0.5);

        const revision = point.mark.getRenderingRevision("resources");
        view.paramRuntime.setValue("selectedFraction", 0.375);
        await view.paramRuntime.whenPropagated();
        expect(point.mark.getRenderingRevision("resources")).toBeGreaterThan(
            revision
        );
        surface.updateMark(point.mark, translated);
        expect(selectedThresholdSet).toHaveBeenLastCalledWith(0.375);

        view.paramRuntime.setValue("baseFraction", 0.375);
        await view.paramRuntime.whenPropagated();
        surface.updateMark(point.mark, translated);
        expect(thresholdSet).toHaveBeenLastCalledWith(0.375);

        view.paramRuntime.runInTransaction(() => {
            view.paramRuntime.setValue("dotSize", 8);
            resolution.getScale().domain([0, 1]);
        });
        await view.paramRuntime.whenPropagated();
        surface.updateMark(point.mark, translated);
        expect(readSize).toHaveBeenCalled();
        expect(mocks.handle.values.size.default.set).toHaveBeenCalledWith(8);

        const replacement = createWebGpuMarkConfig(point.mark, coords);
        const readReplacementSize = vi.spyOn(
            /** @type {any} */ (replacement.config).channels.size,
            "value",
            "get"
        );
        surface.updateMark(point.mark, {
            definition: replacement.definition,
            config: replacement.config,
            properties: translated.properties,
        });
        expect(readReplacementSize).toHaveBeenCalled();
        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();
        expect(mocks.handle.series.replace).not.toHaveBeenCalled();
    });

    test("scale-only synchronization re-evaluates conditional constant branches", async () => {
        const { view } = await createHeadlessEngine({
            params: [{ name: "picked", select: "point" }],
            data: { values: [{}] },
            mark: "point",
            encoding: {
                fill: { value: "black" },
                stroke: { value: null },
                size: {
                    condition: {
                        param: "picked",
                        datum: 0.5,
                        type: "quantitative",
                        scale: { domain: [0, 1], range: [0, 100] },
                    },
                    value: 7,
                },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        const point = /** @type {import("../../view/unitView.js").default} */ (
            view
        );
        const translated = createWebGpuMarkConfig(
            point.mark,
            Rectangle.create(0, 0, 100, 50)
        );
        const config = /** @type {any} */ (translated.config);
        const conditionalSet = vi.fn();
        /** @type {any} */ (mocks.handle.values.size).conditions = [
            { set: conditionalSet },
        ];
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        onTestFinished(() => surface.finalize());
        surface.updateMark(point.mark, translated);

        // Constant appearance branches can depend on a scale without exposing
        // a renderer scale object; their live value getter must still run.
        const branch = config.channels.size.conditions[0].channel;
        expect(branch.scale).toBeUndefined();
        const readBranch = vi.spyOn(branch, "value", "get");
        const readFallback = vi.spyOn(config.channels.size, "value", "get");
        point.getScaleResolution("size").getScale().domain([0, 2]);
        surface.updateMark(point.mark, translated);
        expect(readBranch).toHaveBeenCalledOnce();
        expect(readFallback).not.toHaveBeenCalled();
        expect(mocks.handle.series.replace).not.toHaveBeenCalled();
    });

    test("does not inspect config structure again when identity is stable", async () => {
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({})
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "point" })
            );
        const series = new Float32Array([1, 2]);
        const readSeries = vi.fn(() => series);
        const inspectChannels = vi.fn();
        const config = {
            count: 2,
            channels: new Proxy(
                {
                    x: {
                        get data() {
                            return readSeries();
                        },
                        type: "f32",
                        scale: { domain: [0, 1], range: [0, 100] },
                    },
                },
                {
                    ownKeys: (target) => {
                        inspectChannels();
                        return Reflect.ownKeys(target);
                    },
                }
            ),
        };

        configureMockMark(mark, definition);
        surface.updateMark(mark, { definition, config });
        readSeries.mockClear();
        inspectChannels.mockClear();
        surface.updateMark(mark, { definition, config });

        expect(readSeries).not.toHaveBeenCalled();
        expect(inspectChannels).not.toHaveBeenCalled();
        expect(mocks.handle.series.replace).not.toHaveBeenCalled();
    });

    test("skips semantically unchanged nested scale ranges", async () => {
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({})
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "point" })
            );
        const x = new Float32Array([1, 2]);
        /** @param {number[][]} range */
        const config = (range) => ({
            count: 2,
            channels: {
                x: {
                    data: x,
                    type: "f32",
                    scale: { domain: [0, 1], range },
                },
            },
        });

        configureMockMark(mark, definition);
        surface.updateMark(mark, {
            definition,
            config: config([
                [0, 0, 0, 1],
                [1, 1, 1, 1],
            ]),
        });
        surface.updateMark(mark, {
            definition,
            config: config([
                [0, 0, 0, 1],
                [1, 1, 1, 1],
            ]),
        });

        expect(mocks.handle.scales.x.default.setDomain).not.toHaveBeenCalled();
        expect(mocks.handle.scales.x.default.setRange).not.toHaveBeenCalled();
        expect(mocks.handle.series.replace).not.toHaveBeenCalled();

        surface.updateMark(mark, {
            definition,
            config: config([
                [0, 0, 0, 1],
                [1, 0, 0, 1],
            ]),
        });
        expect(mocks.handle.scales.x.default.setRange).toHaveBeenCalledOnce();
    });

    test("updates selection slots and conditional series through retention", async () => {
        const selectionSet = vi.fn();
        mocks.handle.selections = {
            chosen: { type: "single", set: selectionSet },
        };
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({
                unitView: {
                    paramRuntime: {
                        findValue: () => ({ type: "single", uniqueId: 42 }),
                    },
                },
            })
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "point" })
            );
        const first = new Float32Array([1, 2]);
        const second = new Float32Array([3, 4]);
        /** @param {Float32Array} data */
        const config = (data) => ({
            count: 2,
            channels: {
                fill: {
                    value: [0, 0, 0, 1],
                    conditions: [
                        {
                            when: { selection: "chosen", type: "single" },
                            channel: { data, type: "f32", components: 4 },
                        },
                    ],
                },
            },
        });

        useMark(surface, mark, definition, config(first));
        expect(selectionSet).toHaveBeenCalledWith(42);
        selectionSet.mockClear();

        mark.unitView.paramRuntime.findValue = () => ({
            type: "single",
            uniqueId: 43,
        });
        useMark(surface, mark, definition, config(second));

        expect(selectionSet).toHaveBeenCalledWith(43);
        expect(mocks.handle.series.replace).toHaveBeenCalledWith(
            { fill: second },
            2
        );
    });

    test("updates all interval targets atomically and preserves inactive targets", async () => {
        const selectionSet = vi.fn();
        let selection = {
            type: "interval",
            intervals: { x: [1, 2], y: [3, 4] },
        };
        mocks.handle.selections = {
            brush: {
                type: "interval",
                components: ["x", "y"],
                set: selectionSet,
            },
        };
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({
                unitView: {
                    paramRuntime: {
                        findValue: () => selection,
                    },
                },
            })
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "point" })
            );

        useMark(surface, mark, definition, createConfig(0));
        expect(selectionSet).toHaveBeenCalledWith({
            x: [1, 2],
            y: [3, 4],
        });
        selectionSet.mockClear();

        useMark(surface, mark, definition, createConfig(0));
        expect(selectionSet).not.toHaveBeenCalled();
        selection = { type: "interval", intervals: { x: [1, 2], y: [3, 4] } };
        useMark(surface, mark, definition, createConfig(0));
        expect(selectionSet).not.toHaveBeenCalled();

        selection = /** @type {any} */ ({
            type: "interval",
            intervals: { x: [5, 6] },
        });
        useMark(surface, mark, definition, createConfig(0));

        expect(selectionSet).toHaveBeenCalledOnce();
        expect(selectionSet).toHaveBeenCalledWith({ x: [5, 6], y: null });
        selectionSet.mockClear();

        selection = /** @type {any} */ ({
            type: "interval",
            intervals: { x: null, y: null },
        });
        useMark(surface, mark, definition, createConfig(0));

        expect(selectionSet).toHaveBeenCalledOnce();
        expect(selectionSet).toHaveBeenCalledWith({ x: null, y: null });
    });

    test("retains literal conditional channels without creating a series", async () => {
        const selectionSet = vi.fn();
        const selection = {
            type: "interval",
            intervals: { x: [1, 2], y: [3, 4] },
        };
        mocks.handle.selections = {
            brush: {
                type: "interval",
                components: ["x", "y"],
                set: selectionSet,
            },
        };
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({
                unitView: {
                    paramRuntime: {
                        findValue: () => selection,
                    },
                },
            })
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "point" })
            );
        const config = {
            count: 1,
            channels: {
                fill: {
                    value: [0, 0, 0, 1],
                    conditions: [
                        {
                            when: {
                                selection: "brush",
                                type: "interval",
                                projections: [
                                    { component: "x", input: "x" },
                                    { component: "y", input: "y" },
                                ],
                            },
                            value: [1, 0, 0, 1],
                        },
                    ],
                },
            },
        };

        useMark(surface, mark, definition, config);
        useMark(surface, mark, definition, config);

        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();
        expect(mocks.handle.series.replace).not.toHaveBeenCalled();
        expect(selectionSet).toHaveBeenCalledOnce();
    });

    test("updates an explicitly dynamic conditional value", async () => {
        const conditionalSet = vi.fn();
        /** @type {any} */ (mocks.handle.values).fill = {
            conditions: { 0: { set: conditionalSet } },
        };
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({})
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "point" })
            );
        let value = 0.25;
        const config = {
            count: 1,
            channels: {
                fill: {
                    value: 0,
                    conditions: [
                        {
                            when: { selection: "chosen", type: "single" },
                            channel: {
                                dynamic: true,
                                get value() {
                                    return value;
                                },
                            },
                        },
                    ],
                },
            },
        };

        useMark(surface, mark, definition, config);
        conditionalSet.mockClear();
        value = 0.75;
        useMark(surface, mark, definition, config);

        const rendererConfig = /** @type {any[][]} */ (
            mocks.renderer.createMark.mock.calls
        )[0][1];
        expect(rendererConfig.channels.fill.conditions[0].channel.dynamic).toBe(
            true
        );
        expect(conditionalSet).toHaveBeenCalledOnce();
        expect(conditionalSet).toHaveBeenCalledWith(0.75);
    });

    test("updates semantic properties without recreating a mark", async () => {
        const headWidthSet = vi.fn((/** @type {unknown} */ value) => {
            if (value === undefined) throw new Error("Missing head width");
        });
        mocks.handle.properties = {
            headWidth: { set: headWidthSet },
        };
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        let expressionRevision = 0;
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({
                getRenderingRevision: () => expressionRevision,
            })
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "arrow" })
            );
        const config = {
            count: 1,
            channels: {},
        };

        /** @type {number | undefined} */
        let headWidth = 3;
        const readHeadWidth = vi.fn(() => headWidth);
        const properties = {
            headWidth: {
                get value() {
                    return readHeadWidth();
                },
            },
        };
        useMark(surface, mark, definition, config, undefined, properties);
        readHeadWidth.mockClear();
        useMark(surface, mark, definition, config, undefined, properties);
        expect(readHeadWidth).not.toHaveBeenCalled();

        headWidth = 5;
        expressionRevision++;
        useMark(surface, mark, definition, config, undefined, properties);

        expect(readHeadWidth).toHaveBeenCalledOnce();
        expect(headWidthSet).toHaveBeenCalledWith(5);
        useMark(surface, mark, definition, config, undefined, {
            headWidth: { value: 7 },
        });
        expect(headWidthSet).toHaveBeenLastCalledWith(7);
        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();

        headWidth = undefined;
        expressionRevision++;
        // A failed setter must not publish comparison state or mask validation.
        for (let attempt = 0; attempt < 2; attempt++)
            expect(() =>
                useMark(
                    surface,
                    mark,
                    definition,
                    config,
                    undefined,
                    properties
                )
            ).toThrow("Missing head width");
    });

    test("updates retained semantic arrays when their values change", async () => {
        const viewportSet = vi.fn();
        mocks.handle.properties = { viewport: { set: viewportSet } };
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({})
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "text" })
            );
        const config = {
            count: 1,
            channels: {},
        };

        useMark(surface, mark, definition, config, undefined, {
            viewport: { value: [10, 20, 110, 220] },
        });
        useMark(surface, mark, definition, config, undefined, {
            viewport: { value: [48, 16, 110, 220] },
        });

        expect(viewportSet).toHaveBeenCalledWith([48, 16, 110, 220]);
        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();
    });

    test("updates retained scalar slots without recreating a mark", async () => {
        const thresholdSet = vi.fn();
        mocks.handle.scalarSlots = {
            threshold: { set: thresholdSet },
        };
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({})
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "point" })
            );
        const x = new Float32Array([0, 1]);
        /** @param {number} value */
        const config = (value) => ({
            count: 2,
            channels: {
                x: { data: x, type: "f32" },
            },
            scalarSlots: {
                threshold: { value, type: "f32" },
            },
        });

        useMark(surface, mark, definition, config(0.5));
        useMark(surface, mark, definition, config(0.5));
        useMark(surface, mark, definition, config(0.75));

        expect(thresholdSet).toHaveBeenLastCalledWith(0.75);
        expect(mocks.renderer.createMark).toHaveBeenCalledOnce();
        expect(mocks.handle.series.replace).not.toHaveBeenCalled();
    });

    test("keeps picking draws separate from the visible frame", async () => {
        const container = document.createElement("div");
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container,
                sizeSource: {},
                onCanvasResize: vi.fn(),
                onRenderInvalidated: vi.fn(),
            })
        );
        await surface.initialize();
        const mark = /** @type {import("../../marks/mark.js").default} */ (
            /** @type {unknown} */ ({})
        );
        const definition =
            /** @type {import("@genome-spy/webgpu-renderer").MarkDefinition<any, any>} */ (
                /** @type {unknown} */ ({ type: "point" })
            );

        const visibleDraw = useMark(surface, mark, definition, createConfig(0));
        surface.render([visibleDraw]);
        const pickingDraw = useMark(surface, mark, definition, createConfig(0));
        surface.renderPicking([pickingDraw]);

        expect(mocks.renderer.render).toHaveBeenCalledWith({
            items: [{ mark: mocks.handle }],
        });
        expect(mocks.renderer.renderPicking).toHaveBeenCalledWith({
            draws: [{ mark: mocks.handle }],
        });
        await expect(surface.pick(10, 20)).resolves.toBe(42);
        expect(mocks.renderer.pick).toHaveBeenCalledWith(10, 20);
    });
});

/**
 * @param {number} offset
 * @param {Float32Array} [x]
 */
function createConfig(offset, x = new Float32Array([offset, offset + 1])) {
    return {
        count: 2,
        channels: {
            x: {
                data: x,
                type: "f32",
                scale: {
                    domain: [offset, offset + 10],
                    range: [0, 100],
                },
            },
            size: { value: 5 + offset },
        },
    };
}

/** @param {string[]} text */
function createTextConfig(text) {
    return {
        count: text.length,
        channels: {
            text: { data: text },
            x: {
                data: new Float32Array([10, 20].slice(0, text.length)),
                type: "f32",
            },
            size: { value: 10 },
        },
    };
}

test.each([false, true])(
    "updates retained membership without redundant writes (categories=%s)",
    async (categories) => {
        const set = vi.fn();
        const slot = categories ? "categorySet" : "chosen";
        mocks.handle.selections = { [slot]: { type: "multi", set } };
        const surface = new WebGpuSurface(
            /** @type {any} */ ({
                container: document.body,
                onCanvasResize: vi.fn(),
            })
        );
        await surface.initialize();
        let selection = categories
            ? { type: "categories", values: new Set(["A"]) }
            : { type: "multi", data: new Map([[0, {}]]) };
        /** @type {{props: {domainIndexer: (value: string) => number}}} */
        const scale = {
            props: { domainIndexer: (value) => (value === "A" ? 0 : 1) },
        };
        const mark = {
            encoders: { fill: { scale } },
            unitView: { paramRuntime: { findValue: () => selection } },
        };
        const definition = { type: "point" };
        const config = createConfig(0);
        useMark(surface, mark, definition, config);
        expect(set).toHaveBeenLastCalledWith(new Uint32Array([0]));
        set.mockClear();
        useMark(surface, mark, definition, config);
        expect(set).not.toHaveBeenCalled();
        if (categories) {
            selection = { type: "categories", values: new Set(["B"]) };
        } else {
            // Record selections reuse their map but publish a new wrapper.
            const data = selection.data;
            data.clear();
            data.set(1, {});
            selection = { type: "multi", data };
        }
        useMark(surface, mark, definition, config);
        expect(set).toHaveBeenLastCalledWith(new Uint32Array([1]));
        if (categories) {
            scale.props.domainIndexer = () => 42;
            useMark(surface, mark, definition, config);
            expect(set).toHaveBeenLastCalledWith(new Uint32Array([42]));
        }
        selection = categories
            ? { type: "categories", values: new Set() }
            : { type: "multi", data: new Map() };
        useMark(surface, mark, definition, config);
        expect(set).toHaveBeenLastCalledWith(new Uint32Array());
        surface.finalize();
    }
);
