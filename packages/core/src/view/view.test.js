import { describe, expect, onTestFinished, test, vi } from "vitest";
import UnitView from "./unitView.js";

import {
    create,
    createAndInitialize,
    createTestViewContext,
} from "./testUtils.js";
import {
    createHeadlessEngine,
    prepareViewHierarchy,
} from "../genomeSpy/headlessBootstrap.js";
import { toRegularArray as r } from "../utils/domainArray.js";
import ConcatView from "./concatView.js";
import PointMark from "../marks/point.js";
import View from "./view.js";
import LayerView from "./layerView.js";
import Point from "./layout/point.js";
import Interaction from "../utils/interaction.js";
import ColumnarReadout from "../data/columnarReadout.js";
import { snapshot } from "../data/columnar/collector.js";
import { packRows } from "../data/columnar/fromRows.js";

/**
 * @param {...string} lanes
 * @returns {{ lane: string }[]}
 */
function laneRows(...lanes) {
    return lanes.map((lane) => ({ lane }));
}

/**
 * @param {import("../types/viewContext.js").default} context
 * @param {...string} lanes
 */
function updateLaneData(context, ...lanes) {
    const named = context.dataFlow.findNamedDataSource("lanes");
    named.dataSource.updateDynamicData(laneRows(...lanes));
}

describe("Trivial creations and initializations", () => {
    test("separates local opacity from inherited effective opacity", () => {
        const view = Object.create(View.prototype);
        view.opacityFunction = (/** @type {number} */ parentOpacity) =>
            parentOpacity * 0.4;
        view.layoutParent = { getEffectiveOpacity: () => 0.5 };

        expect(view.getOpacity()).toBe(0.4);
        expect(view.getEffectiveOpacity()).toBe(0.2);
        expect(view.hasLocalOpacity()).toBe(true);
    });

    test("identifies configured opacity without evaluating it", async () => {
        const opaque = await createAndInitialize(
            { data: { values: [{}] }, mark: "point" },
            View
        );
        const translucent = await createAndInitialize(
            {
                data: { values: [{}] },
                mark: "point",
                opacity: { expr: "0.5" },
            },
            View
        );
        opaque.configureViewOpacity();
        translucent.configureViewOpacity();

        expect(opaque.hasLocalOpacity()).toBe(false);
        expect(translucent.hasLocalOpacity()).toBe(true);
    });

    test("Fails on empty spec", async () => {
        // @ts-expect-error
        await expect(create({}, View)).rejects.toThrow();
    });

    test("Parses a trivial spec", async () => {
        await expect(create({ mark: "point" }, View)).resolves.toBeInstanceOf(
            UnitView
        );
        await expect(
            create({ mark: { type: "tick", orient: "vertical" } }, View)
        ).resolves.toBeInstanceOf(UnitView);
        await expect(create({ layer: [] }, View)).resolves.toBeInstanceOf(
            LayerView
        );
        await expect(
            create(
                {
                    multiscale: [{ mark: "point" }, { mark: "rect" }],
                    stops: [1000],
                },
                View
            )
        ).resolves.toBeInstanceOf(LayerView);
    });

    test("Wraps root multiscale into implicit grid root", async () => {
        const view = await create(
            {
                multiscale: [{ mark: "point" }, { mark: "rect" }],
                stops: [1000],
            },
            ConcatView,
            { wrapRoot: true }
        );

        expect(view).toBeInstanceOf(ConcatView);
        expect(view.children[0]).toBeInstanceOf(LayerView);
    });

    test("Parses a more comples spec", async () => {
        const view = await create(
            {
                hconcat: [
                    {
                        layer: [{ mark: "point" }, { mark: "rect" }],
                    },
                    { mark: "rect" },
                ],
            },
            ConcatView
        );

        expect(view).toBeInstanceOf(ConcatView);
        expect(view.children[0]).toBeInstanceOf(LayerView);
        // @ts-ignore
        expect(view.children[0].children[0]).toBeInstanceOf(UnitView);
        // @ts-ignore
        expect(view.children[0].children[0].mark).toBeInstanceOf(PointMark);
        expect(view.children[1]).toBeInstanceOf(UnitView);
        expect(view.children[2]).toBeUndefined();
    });

    test("Parses and initializes a trivial spec", () =>
        expect(
            createAndInitialize(
                {
                    data: { values: [1] },
                    mark: "point",
                    encoding: {
                        x: { field: "data", type: "quantitative" },
                        y: { field: "data", type: "quantitative" },
                    },
                },
                View
            )
        ).resolves.toBeInstanceOf(UnitView));

    test("evaluates ExprRef-backed view cursor", async () => {
        const view = await create(
            {
                params: [
                    {
                        name: "cursorMode",
                        value: "move",
                    },
                ],
                cursor: { expr: "cursorMode" },
                mark: "point",
            },
            UnitView
        );

        expect(view.getCursor()).toBe("move");

        view.paramRuntime.setValue("cursorMode", "grabbing");

        expect(view.getCursor()).toBe("grabbing");
    });

    test.each([true, false])(
        "local expressions follow the nearest input in either order (parent: %s)",
        async (parent) => {
            const input = { name: "accent", value: "blue" };
            const label = { name: "label", expr: "accent" };
            const { view } = await createHeadlessEngine({
                params: parent ? [{ name: "accent", value: "red" }] : [],
                vconcat: [
                    [input, label],
                    [label, input],
                ].map((params) => ({
                    params,
                    data: { values: [{}] },
                    mark: "point",
                })),
            });
            onTestFinished(() => view.disposeSubtree());

            const children = /** @type {ConcatView} */ (view).children;
            for (const child of children) {
                expect(child.paramRuntime.getValue("label")).toBe("blue");
            }
            if (parent) view.paramRuntime.setValue("accent", "green");
            for (const child of children) {
                const runtime = child.paramRuntime;
                expect(runtime.getValue("label")).toBe("blue");
                runtime.setValue("accent", "purple");
                expect(runtime.getValue("label")).toBe("purple");
            }
        }
    );

    test("outer aliases keep the ancestor ref even with an ignored expression", async () => {
        const { view } = await createHeadlessEngine({
            params: [{ name: "enabled", value: true }],
            vconcat: [
                {
                    params: [
                        { name: "show", expr: "enabled" },
                        { name: "enabled", push: "outer", expr: "domain('x')" },
                    ],
                    visible: { expr: "show" },
                    mark: "point",
                    data: { values: [{}] },
                },
            ],
        });
        onTestFinished(() => view.disposeSubtree());
        const child = /** @type {ConcatView} */ (view).children[0];
        const runtime = child.paramRuntime;
        expect(runtime.getParamRef("enabled")).toBe(
            view.paramRuntime.getParamRef("enabled")
        );
        expect(child.isConfiguredVisible()).toBe(true);
        runtime.setValue("enabled", false);
        expect(view.paramRuntime.getValue("enabled")).toBe(false);
        expect(runtime.getValue("show")).toBe(false);
        view.paramRuntime.setValue("enabled", true);
        expect(runtime.getValue("show")).toBe(true);
    });

    test("initializes temporal expressions immediately and preserves control order", async () => {
        const { view } = await createHeadlessEngine({
            params: [
                {
                    name: "smooth",
                    expr: "settled * 2",
                    transition: { type: "lerp" },
                },
                { name: "first", value: 3, bind: { input: "range" } },
                { name: "settled", expr: "first + second", debounce: 50 },
                { name: "second", value: 4, bind: { input: "range" } },
            ],
            mark: "point",
            data: { values: [{}] },
        });
        onTestFinished(() => view.disposeSubtree());
        const runtime = view.paramRuntime;
        expect(runtime.getValue("smooth")).toBe(14);
        expect(
            Array.from(runtime.paramConfigs.values())
                .filter((p) => "bind" in p)
                .map((p) => p.name)
        ).toEqual(["first", "second"]);
    });

    test("initializes scale-dependent params after scale resolution", async () => {
        const { view } = await createHeadlessEngine({
            params: [
                {
                    name: "pixelsPerUnit",
                    expr: "scale('x', 1) - scale('x', 0)",
                },
                {
                    name: "twoPixelsPerUnit",
                    expr: "pixelsPerUnit * 2",
                },
            ],
            vconcat: [
                {
                    data: { values: [{ x: 0 }, { x: 10 }] },
                    mark: "point",
                    encoding: {
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: {
                                domain: [0, 10],
                                nice: false,
                                zoom: true,
                            },
                        },
                    },
                },
            ],
        });

        expect(view.paramRuntime.getValue("pixelsPerUnit")).toBeCloseTo(0.1);
        expect(view.paramRuntime.getValue("twoPixelsPerUnit")).toBeCloseTo(0.2);

        const zoomPromise = view.getScaleResolution("x").zoomTo([0, 5], 0);

        expect(view.paramRuntime.getValue("pixelsPerUnit")).toBeCloseTo(0.2);
        expect(view.paramRuntime.getValue("twoPixelsPerUnit")).toBeCloseTo(0.4);

        await zoomPromise;
    });

    test("materializes the deprecated zoomLevel parameter lazily", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const { view } = await createHeadlessEngine({
            params: [{ name: "legacyZoom", expr: "zoomLevel" }],
            data: { values: [{ x: 0 }, { x: 10 }] },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 10], zoom: true },
                },
            },
        });

        expect(view.paramRuntime.getValue("legacyZoom")).toBe(1);
        expect(warn).toHaveBeenCalledOnce();

        await view.getScaleResolution("x").zoomTo([0, 5]);

        expect(view.paramRuntime.getValue("legacyZoom")).toBeCloseTo(
            Math.sqrt(2)
        );
        expect(warn).toHaveBeenCalledOnce();
        warn.mockRestore();
    });

    test("reserves the automatic zoomLevel parameter name", async () => {
        await expect(
            create(
                {
                    params: [{ name: "zoomLevel", value: 2 }],
                    mark: "point",
                },
                UnitView
            )
        ).rejects.toThrow(
            'Parameter "zoomLevel" already registered in this scope.'
        );
    });

    test("evaluates ExprRef-backed mark cursor", async () => {
        const view = await create(
            {
                params: [
                    {
                        name: "cursorMode",
                        value: "pointer",
                    },
                ],
                mark: {
                    type: "point",
                    cursor: { expr: "cursorMode" },
                },
            },
            UnitView
        );

        expect(view.mark.getCursor()).toBe("pointer");

        view.paramRuntime.setValue("cursorMode", "crosshair");

        expect(view.mark.getCursor()).toBe("crosshair");
    });

    test("Infers a vertical tick for a locus within an ordinal band", async () => {
        const view = await create(
            {
                mark: "tick",
                encoding: {
                    x: { field: "position", type: "locus" },
                    y: { field: "sample", type: "ordinal" },
                    size: { value: 10 },
                },
            },
            UnitView
        );

        expect(view.mark.encoding.x2).toEqual(view.mark.encoding.x);
        expect(view.mark.encoding.y).toEqual({
            field: "sample",
            type: "ordinal",
            band: 0,
        });
        expect(view.mark.encoding.y2).toEqual({
            field: "sample",
            type: "ordinal",
            band: 1,
        });
        expect(view.mark.encoding.size).toEqual({ value: 1 });
    });

    test("Uses band like rect marks when shortening tick span", async () => {
        const view = await create(
            {
                mark: "tick",
                encoding: {
                    x: { field: "category", type: "nominal", band: 0.3 },
                    y: { field: "value", type: "quantitative" },
                },
            },
            UnitView
        );

        expect(view.mark.encoding.x).toEqual({
            field: "category",
            type: "nominal",
            band: 0.35,
            buildIndex: true,
        });
        expect(view.mark.encoding.x2).toEqual({
            field: "category",
            type: "nominal",
            band: 0.65,
        });
    });

    test("Requires an explicit orient when tick orientation is ambiguous", () =>
        expect(
            create(
                {
                    mark: "tick",
                    encoding: {
                        x: { field: "foo", type: "ordinal" },
                        y: { field: "bar", type: "ordinal" },
                    },
                },
                UnitView
            )
        ).rejects.toThrow("Cannot infer tick orientation from the encoding."));

    test("Broadcast handler disposer unregisters listener", async () => {
        const view = await create({ mark: "point" }, View);

        let calls = 0;
        const disposer = view._addBroadcastHandler("layoutComputed", () => {
            calls += 1;
        });

        view.handleBroadcast({ type: "layoutComputed" });
        expect(calls).toBe(1);

        disposer();
        view.handleBroadcast({ type: "layoutComputed" });
        expect(calls).toBe(1);
    });

    test("dispatches and unregisters internal interaction listeners", async () => {
        const view = await create({ mark: "point" }, View);

        /** @type {string[]} */
        const calls = [];

        /** @type {import("./view.js").InteractionListener} */
        const firstListener = (event) => {
            expect(event.type).toBe("mousemove");
            calls.push("first");
        };
        /** @type {import("./view.js").InteractionListener} */
        const secondListener = (event) => {
            expect(event.type).toBe("mousemove");
            calls.push("second");
        };

        view.addInteractionListener("mousemove", firstListener);
        view.addInteractionListener("mousemove", secondListener);

        view.handleInteraction(
            new Interaction(
                new Point(1, 2),
                /** @type {any} */ ({ type: "mousemove" })
            ),
            false
        );

        expect(calls).toEqual(["first", "second"]);

        view.removeInteractionListener("mousemove", secondListener);
        view.removeInteractionListener("mousemove", firstListener);

        view.handleInteraction(
            new Interaction(
                new Point(3, 4),
                /** @type {any} */ ({ type: "mousemove" })
            ),
            false
        );

        expect(calls).toEqual(["first", "second"]);
    });

    test("Preserves inherited key channel in unit views", async () => {
        const view = await create(
            {
                encoding: { key: { field: "id" } },
                layer: [{ mark: "point" }],
            },
            LayerView
        );

        const unitView = view.children[0];
        expect(unitView).toBeInstanceOf(UnitView);
        expect(unitView.getEncoding().key).toEqual({ field: "id" });
    });

    test("Preserves inherited composite key channel in unit views", async () => {
        const view = await create(
            {
                encoding: {
                    key: [
                        { field: "sampleId" },
                        { field: "chrom" },
                        { field: "pos" },
                    ],
                },
                layer: [{ mark: "point" }],
            },
            LayerView
        );

        const unitView = view.children[0];
        expect(unitView).toBeInstanceOf(UnitView);
        expect(unitView.getEncoding().key).toEqual([
            { field: "sampleId" },
            { field: "chrom" },
            { field: "pos" },
        ]);
    });

    test("Preserves inherited positional channels in layer children", async () => {
        const view = await create(
            {
                encoding: {
                    key: { field: "id" },
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
                layer: [{ mark: "point" }],
            },
            LayerView
        );

        const unitView = view.children[0];
        expect(unitView).toBeInstanceOf(UnitView);
        expect(unitView.getEncoding()).toEqual({
            key: { field: "id" },
            x: { field: "x", type: "quantitative", buildIndex: true },
            y: { field: "y", type: "quantitative" },
        });
    });

    test("Preserves inherited positional channels in concat children", async () => {
        const view = await create(
            {
                encoding: {
                    key: { field: "id" },
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
                vconcat: [{ mark: "point" }],
            },
            ConcatView
        );

        const unitView = view.children[0];
        expect(unitView).toBeInstanceOf(UnitView);
        expect(unitView.getEncoding()).toEqual({
            key: { field: "id" },
            x: { field: "x", type: "quantitative", buildIndex: true },
            y: { field: "y", type: "quantitative" },
        });
    });

    test("Preserves inherited positional channels in multiscale children", async () => {
        const view = await create(
            {
                encoding: {
                    key: { field: "id" },
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
                multiscale: [{ mark: "point" }],
                stops: [],
            },
            LayerView
        );

        const unitView = view.children[0];
        expect(unitView).toBeInstanceOf(UnitView);
        expect(unitView.getEncoding()).toEqual({
            key: { field: "id" },
            x: { field: "x", type: "quantitative", buildIndex: true },
            y: { field: "y", type: "quantitative" },
        });
    });

    test("Does not inherit encoding from dataParent by default", async () => {
        const context = createTestViewContext();
        const parent = /** @type {LayerView} */ (
            await context.createOrImportView(
                {
                    encoding: {
                        key: { field: "id" },
                        x: { field: "x", type: "quantitative" },
                        y: { field: "y", type: "quantitative" },
                    },
                    layer: [],
                },
                null,
                null,
                "parent"
            )
        );

        const child = await context.createOrImportView(
            { mark: "point" },
            parent,
            parent,
            "child"
        );

        expect(child.getEncoding()).toEqual({});
    });

    test("Inherits encoding from dataParent when explicitly requested", async () => {
        const context = createTestViewContext();
        const parent = /** @type {LayerView} */ (
            await context.createOrImportView(
                {
                    encoding: {
                        key: { field: "id" },
                        x: { field: "x", type: "quantitative" },
                        y: { field: "y", type: "quantitative" },
                    },
                    layer: [],
                },
                null,
                null,
                "parent"
            )
        );

        const child = await context.createOrImportView(
            { mark: "point" },
            parent,
            parent,
            "child",
            undefined,
            { inheritEncoding: true }
        );

        expect(child.getEncoding()).toEqual({
            key: { field: "id" },
            x: { field: "x", type: "quantitative", buildIndex: true },
            y: { field: "y", type: "quantitative" },
        });
    });

    test("Initializes a unit view with a composite key channel", () =>
        expect(
            createAndInitialize(
                {
                    data: {
                        values: [
                            {
                                sampleId: "S1",
                                chrom: "chr1",
                                pos: 10,
                                value: 1,
                            },
                        ],
                    },
                    mark: "point",
                    encoding: {
                        key: [
                            { field: "sampleId" },
                            { field: "chrom" },
                            { field: "pos" },
                        ],
                        x: { field: "pos", type: "quantitative" },
                        y: { field: "value", type: "quantitative" },
                    },
                },
                UnitView
            )
        ).resolves.toBeInstanceOf(UnitView));

    test("Dynamic opacity channel auto averages x and y metrics", async () => {
        const view = await createAndInitialize(
            {
                data: {
                    values: [
                        { x: 0, y: 0 },
                        { x: 100, y: 900 },
                    ],
                },
                mark: "point",
                opacity: {
                    channel: "auto",
                    unitsPerPixel: [1, 0.01],
                    values: [0, 1],
                },
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
            },
            UnitView
        );

        view.configureViewOpacity();

        expect(view.getEffectiveOpacity()).toBeCloseTo(0.1505, 3);
    });

    test("Dynamic opacity accepts ascending unitsPerPixel by reordering pairs", async () => {
        const view = await createAndInitialize(
            {
                data: {
                    values: [
                        { x: 0, y: 0 },
                        { x: 100, y: 900 },
                    ],
                },
                mark: "point",
                opacity: {
                    channel: "auto",
                    unitsPerPixel: [0.01, 1],
                    values: [1, 0],
                },
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
            },
            UnitView
        );

        view.configureViewOpacity();

        expect(view.getEffectiveOpacity()).toBeCloseTo(0.1505, 3);
    });

    test("Dynamic opacity reorders shuffled stop-value pairs consistently", async () => {
        const canonical = await createAndInitialize(
            {
                data: {
                    values: [
                        { x: 0, y: 0 },
                        { x: 100, y: 900 },
                    ],
                },
                mark: "point",
                opacity: {
                    channel: "auto",
                    unitsPerPixel: [1, 0.1, 0.01],
                    values: [0, 0.5, 1],
                },
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
            },
            UnitView
        );
        canonical.configureViewOpacity();

        const shuffled = await createAndInitialize(
            {
                data: {
                    values: [
                        { x: 0, y: 0 },
                        { x: 100, y: 900 },
                    ],
                },
                mark: "point",
                opacity: {
                    channel: "auto",
                    unitsPerPixel: [0.01, 1, 0.1],
                    values: [1, 0, 0.5],
                },
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
            },
            UnitView
        );
        shuffled.configureViewOpacity();

        expect(shuffled.getEffectiveOpacity()).toBeCloseTo(
            canonical.getEffectiveOpacity(),
            6
        );
    });

    test("Dynamic opacity channel auto fails if no positional scales exist", async () => {
        const view = await create(
            {
                mark: "point",
                opacity: {
                    channel: "auto",
                    unitsPerPixel: [1000, 100],
                    values: [0, 1],
                },
            },
            UnitView
        );

        expect(() => view.configureViewOpacity()).toThrow(
            "Cannot find a resolved quantitative x or y scale for dynamic opacity!"
        );
    });

    test("Dynamic opacity still fails on duplicate unitsPerPixel stops", async () => {
        const view = await createAndInitialize(
            {
                data: {
                    values: [{ x: 0, y: 0 }],
                },
                mark: "point",
                opacity: {
                    unitsPerPixel: [1, 1],
                    values: [0, 1],
                },
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
            },
            UnitView
        );

        expect(() => view.configureViewOpacity()).toThrow(
            '"opacity.unitsPerPixel" must be strictly decreasing.'
        );
    });

    test("Dynamic opacity updates when unitsPerPixel is expression-driven", async () => {
        const view = await createAndInitialize(
            {
                params: [{ name: "stop", value: 1 }],
                data: {
                    values: [
                        { x: 0, y: 0 },
                        { x: 100, y: 900 },
                    ],
                },
                mark: "point",
                opacity: {
                    channel: "auto",
                    unitsPerPixel: [{ expr: "stop" }, { expr: "stop / 100" }],
                    values: [0, 1],
                },
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
            },
            UnitView
        );

        view.configureViewOpacity();

        const initialOpacity = view.getEffectiveOpacity();
        view.paramRuntime.setValue("stop", 10);
        const updatedOpacity = view.getEffectiveOpacity();

        expect(updatedOpacity).toBeGreaterThan(initialOpacity);
    });

    test("Dynamic opacity fails if unitsPerPixel is not an array", async () => {
        const view = await createAndInitialize(
            {
                params: [{ name: "stop", value: 1 }],
                data: {
                    values: [{ x: 0, y: 0 }],
                },
                mark: "point",
                opacity: {
                    unitsPerPixel: /** @type {any} */ ({ expr: "stop" }),
                    values: [1],
                },
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
            },
            UnitView
        );

        expect(() => view.configureViewOpacity()).toThrow(
            '"opacity.unitsPerPixel" must be an array.'
        );
    });

    test("Dynamic opacity supports mixed constant and ExprRef stops", async () => {
        const view = await createAndInitialize(
            {
                params: [{ name: "stop", value: 0.01 }],
                data: {
                    // Keep a non-trivial auto metric from both x and y scales.
                    values: [
                        { x: 0, y: 0 },
                        { x: 100, y: 900 },
                    ],
                },
                mark: "point",
                opacity: {
                    channel: "auto",
                    unitsPerPixel: [1, { expr: "stop" }],
                    values: [0, 1],
                },
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
            },
            UnitView
        );

        view.configureViewOpacity();

        const initialOpacity = view.getEffectiveOpacity();
        view.paramRuntime.setValue("stop", 0.1);
        const updatedOpacity = view.getEffectiveOpacity();

        expect(updatedOpacity).not.toBeCloseTo(initialOpacity, 6);
    });

    test("Dynamic opacity fails if unitsPerPixel ExprRef resolves to a non-number", async () => {
        const view = await createAndInitialize(
            {
                data: {
                    values: [{ x: 0, y: 0 }],
                },
                mark: "point",
                opacity: {
                    unitsPerPixel: [1, { expr: '"invalid"' }],
                    values: [0, 1],
                },
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
            },
            UnitView
        );

        expect(() => view.configureViewOpacity()).toThrow(
            "Invalid opacity.unitsPerPixel value at index 1. Expected a finite number."
        );
    });
});

describe("Test domain handling", () => {
    const dataSpec = {
        values: [
            { a: 1, b: 3 },
            { a: 2, b: 4 },
            { a: 3, b: 5 },
        ],
    };

    /** -- This should be moved to ScaleResolution's test
    test("Uses domain from the scale properties", () => {
        const spec = {
            data: dataSpec,
            mark: "point",
            encoding: {
                x: { field: "a", type: "quantitative" },
                y: {
                    field: "a",
                    type: "quantitative",
                    scale: { domain: [0, 1000] },
                },
            },
        };

        return createAndInitialize(spec, UnitView).then((view) =>
            expect(r(view.getConfiguredDomain("y"))).toEqual([0, 1000])
        );
    });
    */

    test("Includes a constant in the data domain", () =>
        createAndInitialize(
            {
                data: dataSpec,
                mark: "point",
                encoding: {
                    x: { datum: 123, type: "quantitative" },
                    y: { field: "a", type: "quantitative" },
                },
            },
            UnitView
        ).then((view) =>
            expect(r(view.getScaleResolution("x").getDataDomain())).toEqual([
                123, 123,
            ])
        ));

    test("Extracts domain from the data", () =>
        createAndInitialize(
            {
                data: dataSpec,
                mark: "point",
                encoding: {
                    x: { field: "a", type: "quantitative" },
                    y: { field: "a", type: "quantitative" },
                },
            },
            UnitView
        ).then((view) =>
            expect(r(view.getScaleResolution("y").getDataDomain())).toEqual([
                1, 3,
            ])
        ));

    test("Extracts domain from conditional encoding", () =>
        createAndInitialize(
            {
                params: [{ name: "p", select: "point" }],
                data: dataSpec,
                mark: "point",
                encoding: {
                    size: {
                        field: "a",
                        type: "quantitative",
                        condition: {
                            param: "p",
                            datum: 123,
                        },
                    },
                },
            },
            UnitView
        ).then((view) =>
            expect(r(view.getScaleResolution("size").getDataDomain())).toEqual([
                1, 123,
            ])
        ));

    test("domainInert views do not contribute to shared domains", () =>
        createAndInitialize(
            {
                data: dataSpec,
                resolve: {
                    scale: { x: "shared" },
                },
                layer: [
                    {
                        mark: "point",
                        encoding: {
                            x: { field: "a", type: "quantitative" },
                        },
                    },
                    {
                        domainInert: true,
                        mark: "point",
                        encoding: {
                            x: { field: "b", type: "quantitative" },
                        },
                    },
                ],
            },
            LayerView
        ).then((view) =>
            expect(
                r(view.children[0].getScaleResolution("x").getDataDomain())
            ).toEqual([1, 3])
        ));

    test("domainInert is inherited by child views", () =>
        createAndInitialize(
            {
                domainInert: true,
                layer: [
                    {
                        data: dataSpec,
                        mark: "point",
                        encoding: {
                            x: { field: "a", type: "quantitative" },
                        },
                    },
                ],
            },
            LayerView
        ).then((view) => expect(view.children[0].isDomainInert()).toBe(true)));

    test("domain-sensitive upstream publication does not change its inferred scale domain", async () => {
        const view = await create(
            {
                data: { values: [{ a: 1 }] },
                mark: "point",
                encoding: {
                    x: { field: "a", type: "quantitative" },
                    y: { value: 0 },
                },
            },
            UnitView
        );

        view.mark.initializeEncoders();

        const collector = new ColumnarReadout();
        vi.spyOn(view, "getDataReadout").mockReturnValue(collector);
        vi.spyOn(view, "getDomainSensitiveScaleChannels").mockReturnValue(
            new Set(["x"])
        );

        const resolution = view.getScaleResolution("x");
        resolution.bindDomainInputs();
        const initialDomain = resolution.getDomain();
        collector.install({
            status: "ready",
            snapshot: snapshot(
                [{ key: null, blocks: [packRows([{ a: 1 }, { a: 9 }])] }],
                1
            ),
        });
        collector.notify();
        expect(resolution.getDomain()).toEqual(initialDomain);
        view.disposeSubtree();
    });

    test("domain-sensitive upstream publication updates an explicit scale data extent", async () => {
        const view = await create(
            {
                data: { values: [{ a: 1 }] },
                mark: "point",
                encoding: {
                    x: {
                        field: "a",
                        type: "quantitative",
                        scale: { domain: [0, 10], zoom: { extent: "data" } },
                    },
                    y: { value: 0 },
                },
            },
            UnitView
        );

        view.mark.initializeEncoders();

        const collector = new ColumnarReadout();
        vi.spyOn(view, "getDataReadout").mockReturnValue(collector);
        vi.spyOn(view, "getDomainSensitiveScaleChannels").mockReturnValue(
            new Set(["x"])
        );

        const resolution = view.getScaleResolution("x");
        resolution.bindDomainInputs();
        collector.install({
            status: "ready",
            snapshot: snapshot(
                [{ key: null, blocks: [packRows([{ a: 1 }, { a: 9 }])] }],
                1
            ),
        });
        collector.notify();
        expect(resolution.getDomain()).toEqual([0, 10]);
        expect(resolution.zoomExtent).toEqual([1, 9]);
        view.disposeSubtree();
    });
});

describe("Step sizing and domain updates", () => {
    test("Implicit width and height use container sizing by default", async () => {
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            data: { values: [{ x: 1, y: 2 }] },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        };

        const { view } = await createHeadlessEngine(spec);

        expect(view.getSize().width).toEqual({ px: 0, grow: 1 });
        expect(view.getSize().height).toEqual({ px: 0, grow: 1 });
    });

    test("named plot sizes override generic defaults and yield to explicit dimensions", async () => {
        const { view } = await createHeadlessEngine({
            params: [{ name: "rowHeight", value: 30 }],
            config: [
                {
                    view: { discreteHeight: 100 },
                    style: {
                        row: { style: "dimensions" },
                        dimensions: { height: 15, width: 90 },
                    },
                },
                { style: { dimensions: { height: { expr: "rowHeight" } } } },
            ],
            data: { values: [{}] },
            vconcat: [
                { name: "styled", view: { style: "row" }, mark: "point" },
                {
                    name: "fixed",
                    config: [{ style: { dimensions: { width: 60 } } }],
                    view: { style: "row" },
                    height: 12,
                    mark: "point",
                },
            ],
        });
        try {
            const styled = view
                .getDescendants()
                .find((child) => child.name === "styled");
            const fixed = view
                .getDescendants()
                .find((child) => child.name === "fixed");
            expect(styled.getSize().width.px).toBe(90);
            expect(styled.getSize().height.px).toBe(30);
            view.paramRuntime.setValue("rowHeight", 45);
            await view.paramRuntime.whenPropagated();
            expect(styled.getSize().height.px).toBe(45);
            expect(fixed.getSize().width.px).toBe(60);
            expect(fixed.getSize().height.px).toBe(12);
        } finally {
            view.disposeSubtree();
        }
    });

    test("Implicit continuous view size uses configured continuous defaults", async () => {
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            config: {
                view: {
                    continuousWidth: 123,
                    continuousHeight: 456,
                },
            },
            data: { values: [{ x: 1, y: 2 }] },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        };

        const { view } = await createHeadlessEngine(spec);

        expect(view.getSize().width).toEqual({ px: 123, grow: 0 });
        expect(view.getSize().height).toEqual({ px: 456, grow: 0 });
    });

    test("Implicit discrete view size uses configured fixed discrete defaults", async () => {
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            config: {
                view: {
                    discreteWidth: 123,
                    discreteHeight: 456,
                },
            },
            data: { values: [{ x: "a", y: "b" }] },
            mark: "point",
            encoding: {
                x: { field: "x", type: "nominal" },
                y: { field: "y", type: "nominal" },
            },
        };

        const { view } = await createHeadlessEngine(spec);

        expect(view.getSize().width).toEqual({ px: 123, grow: 0 });
        expect(view.getSize().height).toEqual({ px: 456, grow: 0 });
    });

    test("Implicit discrete view size merges scoped step defaults", async () => {
        /** @type {import("../spec/view.js").VConcatSpec} */
        const spec = {
            config: {
                view: {
                    discreteWidth: { step: 10 },
                    discreteHeight: { step: 40 },
                },
            },
            vconcat: [
                {
                    name: "plot",
                    config: { view: { discreteHeight: { step: 20 } } },
                    data: {
                        values: [
                            { x: "a", y: "d" },
                            { x: "b", y: "e" },
                            { x: "c", y: "f" },
                        ],
                    },
                    mark: "point",
                    encoding: {
                        x: { field: "x", type: "nominal" },
                        y: { field: "y", type: "nominal" },
                    },
                },
            ],
        };

        const { view } = await createHeadlessEngine(spec);
        const plot = view
            .getDescendants()
            .find((descendant) => descendant.name === "plot");
        const size = plot.getSize();

        expect(size.width.px).toBeCloseTo(30);
        expect(size.height.px).toBeCloseTo(60);
        expect(size.width.grow).toBe(0);
        expect(size.height.grow).toBe(0);
    });

    test("Implicit discrete view size uses configured default step", async () => {
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            config: {
                view: {
                    step: 12,
                },
            },
            data: {
                values: [{ x: "a" }, { x: "b" }],
            },
            mark: "point",
            encoding: {
                x: { field: "x", type: "nominal" },
                y: { value: 0 },
            },
        };

        const { view } = await createHeadlessEngine(spec);

        expect(view.getSize().width.px).toBeCloseTo(24);
        expect(view.getSize().width.grow).toBe(0);
        expect(view.getSize().height).toEqual({ px: 12, grow: 0 });
    });

    test("Direct ExprRef view size updates when the parameter changes", async () => {
        const requestLayoutReflow = vi.fn();
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            params: [{ name: "trackHeight", value: 40 }],
            width: 100,
            height: { expr: "trackHeight" },
            data: { values: [{ x: 1 }] },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { value: 0 },
            },
        };

        const { view } = await createHeadlessEngine(spec, {
            contextOptions: { requestLayoutReflow },
        });
        requestLayoutReflow.mockClear();

        expect(view.getSize().height).toEqual({ px: 40, grow: 0 });

        view.paramRuntime.runInTransaction(() => {
            view.paramRuntime.setValue("trackHeight", 80);
            expect(view.getSize().height).toEqual({ px: 80, grow: 0 });
            expect(requestLayoutReflow).not.toHaveBeenCalled();
        });
        view.paramRuntime.flushNow();

        expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
    });

    test("Direct ExprRef view size may resolve to container", async () => {
        const requestLayoutReflow = vi.fn();
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            params: [{ name: "sizing", value: "container" }],
            width: { expr: "sizing" },
            height: 100,
            data: { values: [{ x: 1 }] },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { value: 0 },
            },
        };

        const { view } = await createHeadlessEngine(spec, {
            contextOptions: { requestLayoutReflow },
        });
        requestLayoutReflow.mockClear();

        expect(view.getSize().width).toEqual({ px: 0, grow: 1 });

        view.paramRuntime.setValue("sizing", 120);

        expect(view.getSize().width).toEqual({ px: 120, grow: 0 });
        expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
    });

    test.each([
        [
            "width",
            { px: 100, anchor: "end" },
            "Anchors are supported only on viewport sizes.",
        ],
        [
            "height",
            { px: 100, anchor: "end" },
            "Anchors are supported only on viewport sizes.",
        ],
        [
            "viewportWidth",
            { anchor: "end" },
            "An anchored viewport must define a size.",
        ],
        [
            "viewportHeight",
            { anchor: "end" },
            "An anchored viewport must define a size.",
        ],
    ])("rejects invalid anchors in %s", async (dimension, size, message) => {
        const spec = {
            data: { values: [{}] },
            mark: "point",
            [dimension]: size,
        };

        const { view } = await createHeadlessEngine(/** @type {any} */ (spec));

        expect(() => view.getViewportSize()).toThrow(message);
    });

    test("ExprRef viewport size updates when the parameter changes", async () => {
        const requestLayoutReflow = vi.fn();
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            params: [{ name: "clipHeight", value: 50 }],
            width: 100,
            height: 200,
            viewportHeight: { expr: "clipHeight" },
            data: { values: [{ x: 1 }] },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { value: 0 },
            },
        };

        const { view } = await createHeadlessEngine(spec, {
            contextOptions: { requestLayoutReflow },
        });
        requestLayoutReflow.mockClear();

        expect(view.getViewportSize().height).toEqual({ px: 50, grow: 0 });

        view.paramRuntime.setValue("clipHeight", 75);

        expect(view.getViewportSize().height).toEqual({ px: 75, grow: 0 });
        expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
    });

    test("Direct ExprRef size updates on composed views", async () => {
        const requestLayoutReflow = vi.fn();
        /** @type {import("../spec/view.js").VConcatSpec} */
        const spec = {
            params: [{ name: "panelHeight", value: 60 }],
            width: 100,
            height: { expr: "panelHeight" },
            vconcat: [
                {
                    data: { values: [{ x: 1 }] },
                    mark: "point",
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                        y: { value: 0 },
                    },
                },
            ],
        };

        const { view } = await createHeadlessEngine(spec, {
            contextOptions: { requestLayoutReflow },
        });
        requestLayoutReflow.mockClear();

        const initialHeight = view.getSize().height.px;

        view.paramRuntime.setValue("panelHeight", 90);

        expect(view.getSize().height.px).toBeCloseTo(initialHeight + 30);
        expect(view.getSize().height.grow).toBe(0);
        expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
    });

    test("Composed view size queries reuse registered ExprRef readers", async () => {
        /** @type {import("../spec/view.js").VConcatSpec} */
        const spec = {
            params: [{ name: "panelHeight", value: 60 }],
            width: 100,
            height: { expr: "panelHeight" },
            vconcat: [
                {
                    data: { values: [{ x: 1 }] },
                    mark: "point",
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                        y: { value: 0 },
                    },
                },
            ],
        };

        const { view } = await createHeadlessEngine(spec);
        const createExpression = vi.spyOn(
            view.paramRuntime,
            "createExpression"
        );

        view.getSize();
        view.getSize();

        expect(createExpression).not.toHaveBeenCalled();
    });

    test("ExprRef step size updates when the parameter changes", async () => {
        const requestLayoutReflow = vi.fn();
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            params: [{ name: "laneHeight", value: 10 }],
            width: 100,
            height: { step: { expr: "laneHeight" } },
            data: {
                values: [{ y: "a" }, { y: "b" }, { y: "c" }],
            },
            mark: "point",
            encoding: {
                x: { value: 0 },
                y: { field: "y", type: "nominal" },
            },
        };

        const { view } = await createHeadlessEngine(spec, {
            contextOptions: { requestLayoutReflow },
        });
        requestLayoutReflow.mockClear();

        expect(view.getSize().height.px).toBeCloseTo(30);

        view.paramRuntime.setValue("laneHeight", 20);

        expect(view.getSize().height.px).toBeCloseTo(60);
        expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
    });

    test("hidden sizing reestablishes demand on activation", async ({
        onTestFinished,
    }) => {
        const requestLayoutReflow = vi.fn();
        const { view } = await createHeadlessEngine(
            {
                data: { values: [{}] },
                vconcat: [
                    {
                        name: "hiddenSizing",
                        mark: "rect",
                        visible: { expr: "dataReady" },
                        params: [
                            { name: "sample", value: null },
                            { name: "dataReady", value: false },
                        ],
                        width: { expr: "sample.width" },
                        height: 20,
                    },
                    { mark: "rect", width: 100, height: 20 },
                ],
            },
            { contextOptions: { requestLayoutReflow } }
        );
        onTestFinished(() => view.disposeSubtree());
        expect(view.getSize().width.px).toBe(100);
        const child = view
            .getDescendants()
            .find((descendant) => descendant.name === "hiddenSizing");
        child.paramRuntime.setValue("sample", { width: 120 });
        child.paramRuntime.setValue("sample", null);
        child.paramRuntime.flushNow();
        expect(view.getSize().width.px).toBe(100);

        child.paramRuntime.runInTransaction(() => {
            child.paramRuntime.setValue("sample", { width: 120 });
            child.paramRuntime.setValue("dataReady", true);
        });
        child.paramRuntime.flushNow();
        expect(view.getSize().width.px).toBe(120);

        child.paramRuntime.setValue("dataReady", false);
        child.paramRuntime.setValue("sample", { width: 140 });
        child.paramRuntime.setValue("dataReady", true);
        expect(view.getSize().width.px).toBe(140);

        requestLayoutReflow.mockClear();
        child.paramRuntime.setValue("sample", { width: 120 });
        expect(requestLayoutReflow).toHaveBeenCalledOnce();
    });

    test("a settled size skips reflow when publication jobs restore its demand", async ({
        onTestFinished,
    }) => {
        const requestLayoutReflow = vi.fn();
        const { view } = await createHeadlessEngine(
            {
                params: [{ name: "laneHeight", value: 10 }],
                width: 100,
                height: { step: { expr: "laneHeight" } },
                data: { values: laneRows("a", "b") },
                mark: "point",
                encoding: {
                    y: { field: "lane", type: "nominal" },
                },
            },
            { contextOptions: { requestLayoutReflow } }
        );
        onTestFinished(() => view.disposeSubtree());
        const runtime = view.paramRuntime;
        expect(view.getSize().height.px).toBe(20);
        requestLayoutReflow.mockClear();

        runtime.runInTransaction(() => {
            runtime.setValue("laneHeight", 30);
            runtime.requestUpdate(() => {
                runtime.setValue("laneHeight", 20);
                runtime.requestUpdate(() => runtime.setValue("laneHeight", 10));
            });
        });
        runtime.flushNow();

        expect(view.getSize().height.px).toBe(20);
        expect(requestLayoutReflow).not.toHaveBeenCalled();
    });

    test("disposing a measured child cancels its pending size update", async ({
        onTestFinished,
    }) => {
        const requestLayoutReflow = vi.fn();
        const view = await create(
            {
                params: [{ name: "trackWidth", value: 100 }],
                vconcat: [
                    { mark: "rect", width: { expr: "trackWidth" }, height: 20 },
                ],
            },
            ConcatView,
            {},
            { requestLayoutReflow }
        );
        onTestFinished(() => view.disposeSubtree());
        prepareViewHierarchy(view);
        expect(view.children[0].getSize().width.px).toBe(100);
        requestLayoutReflow.mockClear();

        const runtime = view.paramRuntime;
        runtime.runInTransaction(() => {
            runtime.setValue("trackWidth", 120);
            view.removeChildAt(0);
        });
        runtime.flushNow();

        // The size dependency outlives the removed view.
        runtime.setValue("trackWidth", 140);
        expect(requestLayoutReflow).not.toHaveBeenCalled();
    });

    test("Step-sized view requests layout reflow when domain grows", async () => {
        const requestLayoutReflow = vi.fn();
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            width: 100,
            height: { step: 10 },
            data: { name: "lanes" },
            mark: "point",
            encoding: {
                x: { value: 0 },
                y: { field: "lane", type: "nominal" },
            },
        };

        const { view, context } = await createHeadlessEngine(spec, {
            contextOptions: {
                getNamedDataFromProvider: () => laneRows("a", "b"),
                requestLayoutReflow,
            },
        });

        expect(view.getSize().height.px).toBeCloseTo(20);
        requestLayoutReflow.mockClear();

        updateLaneData(context, "a", "b", "c");

        expect(view.getSize().height.px).toBeCloseTo(30);
        expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
    });

    /**
     * @param {import("../spec/view.js").Step} width
     * @param {import("../spec/scale.js").Scale} [xScale]
     * @param {import("../spec/scale.js").Scale} [offsetScale]
     * @returns {import("../spec/view.js").UnitSpec}
     */
    function createGroupedBarStepSpec(width, xScale, offsetScale) {
        return {
            width,
            height: 100,
            data: {
                values: [
                    { category: "A", group: "first", value: 1 },
                    { category: "A", group: "second", value: 2 },
                    { category: "B", group: "first", value: 3 },
                    { category: "B", group: "second", value: 4 },
                ],
            },
            mark: "rect",
            encoding: {
                x: {
                    field: "category",
                    type: "nominal",
                    scale: xScale,
                },
                xOffset: {
                    field: "group",
                    type: "nominal",
                    scale: offsetScale,
                },
                y: { field: "value", type: "quantitative" },
            },
        };
    }

    test("rejects padding that depends on the width of its step-sized axis", async () => {
        const spec = createGroupedBarStepSpec(
            { step: 10, for: "position" },
            { padding: { expr: "width < 22 ? 0.5 : 0" } }
        );
        await expect(createHeadlessEngine(spec)).rejects.toThrow(
            "Reactive padding on a step-sized axis cannot depend on its allocated width."
        );
    });

    test("offset padding depends on allocated width only with position-step sizing", async () => {
        const padding = { padding: { expr: "width < 22 ? 0.5 : 0" } };
        await expect(
            createHeadlessEngine(
                createGroupedBarStepSpec({ step: 10 }, undefined, padding)
            )
        ).rejects.toThrow(
            "Reactive padding on a step-sized axis cannot depend on its allocated width."
        );
        const { view } = await createHeadlessEngine(
            createGroupedBarStepSpec(
                { step: 10, for: "position" },
                undefined,
                padding
            )
        );
        try {
            expect(view.getSize().width.px).toBeCloseTo(22);
        } finally {
            view.disposeSubtree();
        }
    });

    test("Offset padding resizes a step-sized view", async () => {
        const spec = createGroupedBarStepSpec(
            { step: 10 },
            { padding: 0 },
            { padding: { expr: "gap" } }
        );
        spec.params = [{ name: "gap", value: 0 }];
        const { view } = await createHeadlessEngine(spec);
        try {
            expect(view.getSize().width.px).toBeCloseTo(40);
            view.paramRuntime.setValue("gap", 0.5);
            await view.paramRuntime.whenPropagated();
            expect(view.getSize().width.px).toBeCloseTo(50);
        } finally {
            view.disposeSubtree();
        }
    });

    test("Step size defaults to nested offset groups", async () => {
        const spec = createGroupedBarStepSpec(
            { step: 10 },
            { paddingInner: 0.2, paddingOuter: 0.1 },
            { paddingInner: 0.1, paddingOuter: 0.05 }
        );

        const { view } = await createHeadlessEngine(spec);

        expect(view.getSize().width.px).toBeCloseTo(50);
    });

    test("Step.for position sizes primary categories", async () => {
        const spec = createGroupedBarStepSpec({
            step: 10,
            for: "position",
        });

        const { view } = await createHeadlessEngine(spec);

        // Two 10 px category steps plus the nested-offset primary padding:
        // 10 * bandspace(2, 0.2, 0.2) = 22.
        expect(view.getSize().width.px).toBeCloseTo(22);
    });

    test("Offset-step size updates when the subgroup domain grows", async () => {
        const requestLayoutReflow = vi.fn();
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            width: { step: 10, for: "offset" },
            height: 100,
            data: { name: "groups" },
            mark: "rect",
            encoding: {
                x: { field: "category", type: "nominal" },
                xOffset: { field: "group", type: "nominal" },
                y: { field: "value", type: "quantitative" },
            },
        };

        const initial = [
            { category: "A", group: "first", value: 1 },
            { category: "A", group: "second", value: 2 },
        ];
        const { view, context } = await createHeadlessEngine(spec, {
            contextOptions: {
                getNamedDataFromProvider: () => initial,
                requestLayoutReflow,
            },
        });

        // Primary padding leaves 2/3 of the view for its only category band,
        // which must contain two 10 px offset steps: 20 / (2/3) = 30.
        expect(view.getSize().width.px).toBeCloseTo(30);
        requestLayoutReflow.mockClear();

        context.dataFlow
            .findNamedDataSource("groups")
            .dataSource.updateDynamicData([
                ...initial,
                { category: "A", group: "third", value: 3 },
            ]);

        // Three offset steps need a 30 px primary band: 30 / (2/3) = 45.
        expect(view.getSize().width.px).toBeCloseTo(45);
        expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
    });

    test("Step-sized domain updates propagate size resolution errors", async () => {
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            params: [{ name: "panelWidth", value: 100 }],
            width: { expr: "panelWidth" },
            height: { step: 10 },
            data: { name: "lanes" },
            mark: "point",
            encoding: {
                x: { value: 0 },
                y: { field: "lane", type: "nominal" },
            },
        };

        const { view, context } = await createHeadlessEngine(spec, {
            contextOptions: {
                getNamedDataFromProvider: () => laneRows("a", "b"),
            },
        });

        expect(view.getSize().height.px).toBeCloseTo(20);
        // Start from a measured view, then make another dimension invalid
        // before the step-sizing observer runs.
        view.paramRuntime.setValue("panelWidth", Infinity);

        expect(() => updateLaneData(context, "a", "b", "c")).toThrow(
            '"width" ExprRef must resolve'
        );
    });

    test("Step-sized view does not request layout reflow when domain size is unchanged", async () => {
        const requestLayoutReflow = vi.fn();
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            width: 100,
            height: { step: 10 },
            data: {
                values: laneRows("a", "b"),
            },
            mark: "point",
            encoding: {
                x: { value: 0 },
                y: { field: "lane", type: "nominal" },
            },
        };

        const { view } = await createHeadlessEngine(spec, {
            contextOptions: { requestLayoutReflow },
        });

        expect(view.getSize().height.px).toBeCloseTo(20);
        requestLayoutReflow.mockClear();

        const scale = view.getScaleResolution("y").getScale();
        scale.domain(scale.domain());

        expect(view.getSize().height.px).toBeCloseTo(20);
        expect(requestLayoutReflow).not.toHaveBeenCalled();
    });

    test("Direct ExprRef view size must resolve to a finite number or container", async () => {
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            width: 100,
            height: { expr: "1 / 0" },
            data: { values: [{ x: 1 }] },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { value: 0 },
            },
        };

        const { view } = await createHeadlessEngine(spec);

        expect(() => view.getSize()).toThrow(
            '"height" ExprRef must resolve to a finite number or "container"!'
        );
    });

    test("ExprRef step size must resolve to a finite number", async () => {
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            width: 100,
            height: { step: { expr: "1 / 0" } },
            data: { values: [{ y: "a" }] },
            mark: "point",
            encoding: {
                x: { value: 0 },
                y: { field: "y", type: "nominal" },
            },
        };

        await expect(createHeadlessEngine(spec)).rejects.toThrow(
            '"height.step" ExprRef must resolve to a finite number!'
        );
    });

    test("Layer view width updates when discrete domain grows", async () => {
        // Non-obvious: step sizing depends on the x-scale domain, which is owned
        // by a child unit view. Ensure the parent layer size updates on data changes.
        /** @type {import("../spec/view.js").LayerSpec} */
        const spec = {
            width: { step: 10 },
            height: 10,
            data: { name: "data" },
            layer: [
                {
                    mark: "rect",
                    encoding: {
                        x: { field: "x", type: "nominal" },
                        y: { value: 0 },
                        y2: { value: 1 },
                    },
                },
            ],
        };

        const { view, context } = await createHeadlessEngine(spec, {
            contextOptions: {
                getNamedDataFromProvider: () => [{ x: "a" }, { x: "b" }],
            },
        });
        expect(view).toBeInstanceOf(LayerView);

        const initialWidth = view.getSize().width.px;
        const named = context.dataFlow.findNamedDataSource("data");
        named.dataSource.updateDynamicData([
            { x: "a" },
            { x: "b" },
            { x: "c" },
        ]);

        const updatedWidth = view.getSize().width.px;
        expect(updatedWidth).toBeGreaterThan(initialWidth);
    });

    test("Layer view width updates when group depth changes", async () => {
        // Non-obvious: mirrors SampleGroupView (encoding on LayerView, data via named source).
        /** @type {import("../spec/view.js").LayerSpec} */
        const spec = {
            width: { step: 22 },
            height: 10,
            data: { name: "groups" },
            transform: [
                { type: "filter", expr: "datum._depth > 0" },
                { type: "formula", as: "_y1", expr: "datum._index * 2" },
                { type: "formula", as: "_y2", expr: "datum._index * 2 + 1" },
                {
                    type: "formula",
                    as: "_title",
                    expr: "datum.title || datum.name",
                },
                { type: "formula", as: "_NA", expr: "datum._title === null" },
                {
                    type: "formula",
                    as: "_title",
                    expr: "datum._title !== null ? datum._title: 'NA'",
                },
            ],
            encoding: {
                x: {
                    field: "_depth",
                    type: "ordinal",
                    scale: { align: 0, padding: 0.2272727 },
                    axis: null,
                },
                y: {
                    field: "_y1",
                    type: "nominal",
                    scale: { type: "ordinal", domain: [0, 1, 2, 3] },
                    axis: null,
                },
                y2: { field: "_y2" },
            },
            layer: [
                { mark: { type: "rect" } },
                {
                    mark: { type: "text" },
                    encoding: { text: { field: "_title" } },
                },
            ],
        };

        const { view, context } = await createHeadlessEngine(spec, {
            contextOptions: {
                getNamedDataFromProvider: () => [
                    { _index: 0, _depth: 1, name: "A", title: "A" },
                    { _index: 1, _depth: 2, name: "B", title: "B" },
                ],
            },
        });
        expect(view).toBeInstanceOf(LayerView);

        const initialWidth = view.getSize().width.px;

        const named = context.dataFlow.findNamedDataSource("groups");
        named.dataSource.updateDynamicData([
            { _index: 0, _depth: 1, name: "A", title: "A" },
            { _index: 1, _depth: 2, name: "B", title: "B" },
            { _index: 2, _depth: 3, name: "C", title: "C" },
        ]);

        const updatedWidth = view.getSize().width.px;
        expect(updatedWidth).toBeGreaterThan(initialWidth);
    });
});

describe("Utility methods", () => {
    test("BaseUrl is handled correctly", async () => {
        createAndInitialize(
            {
                layer: [],
            },
            LayerView
        ).then((view) => expect(view.getBaseUrl()).toBeUndefined());

        await createAndInitialize(
            {
                baseUrl: "blaa",
                layer: [],
            },
            LayerView
        ).then((view) => expect(view.getBaseUrl()).toEqual("blaa/"));

        await createAndInitialize(
            {
                baseUrl: "blaa/",
                layer: [],
            },
            LayerView
        ).then((view) => expect(view.getBaseUrl()).toEqual("blaa/"));

        await createAndInitialize(
            {
                baseUrl: "https://site.com",
                layer: [],
            },
            LayerView
        ).then((view) =>
            expect(view.getBaseUrl()).toEqual("https://site.com/")
        );

        await createAndInitialize(
            {
                baseUrl: "https://site.com",
                layer: [
                    {
                        baseUrl: "blaa",
                        layer: [],
                    },
                ],
            },
            LayerView
        ).then((view) =>
            expect(view.children[0].getBaseUrl()).toEqual(
                "https://site.com/blaa/"
            )
        );

        await createAndInitialize(
            {
                baseUrl: "https://site.com",
                layer: [
                    {
                        baseUrl: "https://another-site.com",
                        layer: [],
                    },
                ],
            },
            LayerView
        ).then((view) =>
            expect(view.children[0].getBaseUrl()).toEqual(
                "https://another-site.com/"
            )
        );

        await createAndInitialize(
            {
                baseUrl: "https://site.com",
                layer: [
                    {
                        layer: [
                            {
                                baseUrl: "blaa",
                                layer: [],
                            },
                        ],
                    },
                ],
            },
            LayerView
        ).then((view) =>
            // @ts-ignore
            expect(view.children[0].children[0].getBaseUrl()).toEqual(
                "https://site.com/blaa/"
            )
        );
    });
});

test.each(["band", "index"])(
    "reactive %s padding updates step size before an immediate draw",
    async (type) => {
        const requestLayoutReflow = vi.fn();
        const { view } = await createHeadlessEngine(
            {
                params: [{ name: "gap", value: 0 }],
                width: { step: 10, for: "position" },
                data: { values: [{ x: 0 }, { x: 1 }] },
                mark: "rect",
                encoding: {
                    x: {
                        field: "x",
                        type: type === "band" ? "nominal" : "index",
                        scale: {
                            type: /** @type {"band" | "index"} */ (type),
                            zoom: true,
                            padding: { expr: "gap" },
                        },
                    },
                },
            },
            { contextOptions: { requestLayoutReflow } }
        );
        try {
            expect(view.getSize().width.px).toBeCloseTo(20);
            requestLayoutReflow.mockClear();
            const render = vi
                .spyOn(view.context, "renderImmediately")
                .mockImplementation(() => {
                    expect(requestLayoutReflow).toHaveBeenCalledOnce();
                    expect(view.getSize().width.px).toBeCloseTo(25);
                });
            const scale = view.getScaleResolution("x");
            let zoom = Promise.resolve();
            view.paramRuntime.runInTransaction(() => {
                view.paramRuntime.setValue("gap", 0.5);
                zoom =
                    type === "band"
                        ? scale.zoomToViewport([0, 2], {
                              renderImmediately: true,
                          })
                        : scale.zoomTo([0, 1], { renderImmediately: true });
            });
            expect(render).toHaveBeenCalledOnce();
            await zoom;
            expect(requestLayoutReflow).toHaveBeenCalledTimes(1);
            requestLayoutReflow.mockClear();
            view.paramRuntime.setValue("gap", 0.5);
            await view.paramRuntime.whenPropagated();
            expect(requestLayoutReflow).not.toHaveBeenCalled();
        } finally {
            view.disposeSubtree();
        }
    }
);
