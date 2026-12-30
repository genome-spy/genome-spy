import { createTestEmbed } from "./embedTestUtils.js";
import { expect, test, vi } from "vitest";
import {
    getTopLevelSpecView,
    ViewFactory,
    VIEW_ROOT_NAME,
} from "./viewFactory.js";
import {
    create,
    createTestViewContext,
    createHeadlessEngine,
} from "./testUtils.js";
import { initializeColumnarViewData } from "../data/columnarViewBinding.js";
import HiGlassTileSource from "../data/sources/lazy/hiGlassTileSource.js";
import UnitView from "./unitView.js";
import ConcatView from "./concatView.js";
import ContainerView from "./containerView.js";

test("failed construction releases adopted and late siblings before rejecting", async () => {
    const context = createTestViewContext();
    const host = /** @type {ConcatView} */ (
        await context.createOrImportView(
            { vconcat: [{ name: "survivor", mark: "point" }] },
            null,
            null,
            "host"
        )
    );
    const survivor = host.children[0];
    const error = new Error("Child initialization failed");
    const lateStarted = Promise.withResolvers();
    const releaseLate = Promise.withResolvers();
    /** @type {Set<import("./view.js").default>} */
    const liveResources = new Set();
    const createView = ViewFactory.prototype.createView;
    const factorySpy = vi
        .spyOn(ViewFactory.prototype, "createView")
        .mockImplementation(function (...args) {
            const view = createView.apply(this, args);
            liveResources.add(view);
            view.registerDisposer(() => liveResources.delete(view));

            if (view instanceof ContainerView) {
                const initialize = view.initializeChildren.bind(view);
                view.initializeChildren = async () => {
                    if (view.name === "late") {
                        lateStarted.resolve();
                        await releaseLate.promise;
                    }
                    await initialize();
                    if (view.name === "failure") {
                        throw error;
                    }
                };
            }

            return view;
        });

    try {
        // Both concat and layer construct children in parallel. The failing
        // child already owns descendants while its sibling is still pending.
        const result = host
            .addChildSpec({
                name: "candidate",
                vconcat: [
                    { name: "early", mark: "point" },
                    {
                        layer: [
                            {
                                name: "failure",
                                layer: [{ mark: "point" }],
                            },
                            {
                                name: "late",
                                layer: [{ mark: "point" }],
                            },
                        ],
                    },
                ],
            })
            .catch((failure) => failure);

        await lateStarted.promise;
        expect(liveResources.size).toBeGreaterThan(0);
        releaseLate.resolve();

        expect(await result).toBe(error);
        expect(liveResources.size).toBe(0);
        expect(host.children).toEqual([survivor]);
        expect(host.spec).toMatchObject({ vconcat: [survivor.spec] });
    } finally {
        releaseLate.resolve();
        factorySpy.mockRestore();
        host.disposeSubtree();
    }
});

test("failed UnitView construction releases its parameter scope and subscriptions", async () => {
    const context = createTestViewContext();
    const host = /** @type {ConcatView} */ (
        await context.createOrImportView(
            {
                params: [{ name: "foo", value: 1 }],
                vconcat: [],
                resolve: {
                    scale: { x: "independent" },
                    axis: { x: "shared" },
                },
            },
            null,
            null,
            "host"
        )
    );
    /** @type {import("../paramRuntime/viewParamRuntime.js").default | undefined} */
    let candidateRuntime;
    const observeDerived = vi.fn();
    const resolve = UnitView.prototype.resolve;
    const resolveSpy = vi
        .spyOn(UnitView.prototype, "resolve")
        .mockImplementation(function (type) {
            if (this.name === "bad" && !candidateRuntime) {
                candidateRuntime = this.paramRuntime;
                // Materialize a real dependency before the constructor fails.
                expect(candidateRuntime.getValue("derived")).toBe(2);
                candidateRuntime.subscribe("derived", observeDerived);
            }
            return resolve.call(this, type);
        });

    try {
        await expect(
            host.addChildSpec({
                name: "bad",
                params: [{ name: "derived", expr: "foo + 1" }],
                data: { values: [{ x: 1 }] },
                mark: "point",
                encoding: { x: { field: "x", type: "quantitative" } },
            })
        ).rejects.toThrow("Shared axes must have a shared scale");

        expect(candidateRuntime.getDebugState().disposed).toBe(true);
        host.paramRuntime.setValue("foo", 2);
        await host.paramRuntime.whenPropagated();

        expect(observeDerived).not.toHaveBeenCalled();
        expect(host.children).toEqual([]);
    } finally {
        resolveSpy.mockRestore();
        host.disposeSubtree();
    }
});

test("isViewSpec", () => {
    const factory = new ViewFactory();

    // @ts-ignore
    expect(factory.isViewSpec({})).toBeFalsy();

    expect(factory.isViewSpec({ mark: "rect" })).toBeTruthy();
    expect(factory.isViewSpec({ layer: [] })).toBeTruthy();
    expect(
        factory.isViewSpec({ multiscale: [{ mark: "point" }], stops: [] })
    ).toBeTruthy();
    expect(factory.isViewSpec({ hconcat: [] })).toBeTruthy();
    expect(factory.isViewSpec({ vconcat: [] })).toBeTruthy();
    expect(factory.isViewSpec({ concat: [], columns: 1 })).toBeTruthy();

    expect(() => factory.isViewSpec({ mark: "rect", layer: [] })).toThrow();
    expect(() =>
        factory.isViewSpec({
            mark: "rect",
            multiscale: [{ mark: "point" }],
            stops: [],
        })
    ).toThrow();
});

test("Throws if importing is not allowed", async () => {
    const factory = new ViewFactory({ allowImport: false });

    await expect(() =>
        factory.createOrImportView({ import: { url: "" } }, undefined)
    ).rejects.toThrow();
});

test("prepares the deferred HiGlass source declared by an imported view", async () => {
    const root = await create(
        {
            assembly: "hg19",
            templates: {
                contactMap: {
                    projection: "triangle",
                    data: {
                        lazy: {
                            type: "higlass",
                            url: "https://example.test/",
                            tileset: "matrix",
                        },
                    },
                    mark: "raster",
                    encoding: {
                        x: { dimension: "column", type: "locus" },
                        y: { dimension: "row", type: "locus" },
                        color: { field: "value", type: "quantitative" },
                    },
                },
            },
            vconcat: [{ import: { template: "contactMap" } }],
        },
        ConcatView
    );
    const load = vi
        .spyOn(HiGlassTileSource.prototype, "load")
        .mockResolvedValue();
    try {
        await initializeColumnarViewData(root);
        expect(
            Array.from(
                root.context.dataFlow.dataSources,
                (source) => source.label
            )
        ).toContain("hiGlassSource");
        expect(load).toHaveBeenCalledOnce();
    } finally {
        load.mockRestore();
        root.disposeSubtree();
    }
});

test("inserted import resolves visibility in its own scope on a live shared scale", async () => {
    const { root, views } = await createTestEmbed({
        params: [{ name: "show", value: false }],
        templates: {
            panel: {
                mark: "point",
                params: [{ name: "show", value: true }],
                visible: true,
                data: { values: [{ x: 1 }] },
                encoding: { x: { field: "x", type: "quantitative" } },
            },
        },
        scales: { x: { type: "linear", domain: [0, 100000], zoom: true } },
        vconcat: [{ import: { template: "panel" }, name: "original" }],
    });
    await root.getScaleResolution("x").zoomTo([0, 9000], 0);

    const insertDetail = (/** @type {string} */ name) =>
        views.insert(views.root(), {
            import: { template: "panel" },
            name,
            visible: { expr: "show && span(domain('x')) < 10000" },
            params: { show: true },
        });
    await insertDetail("detail");
    const detail = root.getDescendants().find((view) => view.name === "detail");
    expect(detail.isConfiguredVisible()).toBe(true);
    expect(detail.getDataReadout().getItemCount()).toBe(1);
    await root.getScaleResolution("x").zoomTo([0, 20000], 0);
    await detail.paramRuntime.whenPropagated();
    expect(detail.isConfiguredVisible()).toBe(false);
    await insertDetail("wide");
    expect(
        root
            .getDescendants()
            .find((view) => view.name === "wide")
            .getDataReadout()
    ).toBeUndefined();
});

test("ImportSpec.zindex overrides imported view zindex", async () => {
    const context = createTestViewContext({
        allowImport: true,
        wrapRoot: false,
    });

    /** @type {import("../spec/view.js").VConcatSpec} */
    const spec = {
        templates: {
            panel: {
                mark: "point",
                zindex: 5,
            },
        },
        vconcat: [
            {
                import: { template: "panel" },
                zindex: 0,
            },
        ],
    };

    const root = /** @type {import("./containerView.js").default} */ (
        await context.createOrImportView(spec, null, null, "root")
    );

    expect([...root][0].getZindex()).toBe(0);
});

test("import-site config overrides only the requested defaults for one instance", async () => {
    const context = createTestViewContext(
        { wrapRoot: false },
        {
            configs: {
                defaults: { point: { size: 42 } },
                highlight: { style: { series: { color: "blue" } } },
            },
        }
    );
    /** @type {import("../spec/view.js").VConcatSpec} */
    const spec = {
        config: { point: { size: 10 } },
        templates: {
            panel: {
                config: [
                    "defaults",
                    { style: { series: { color: "red", opacity: 0.6 } } },
                ],
                mark: { type: "point", style: "series", filled: false },
            },
        },
        vconcat: [
            {
                import: { template: "panel" },
                config: [{ point: { size: 80, filled: true } }, "highlight"],
            },
            { import: { template: "panel" } },
        ],
    };

    const root = /** @type {ConcatView} */ (
        await context.createOrImportView(spec, null, null, "root")
    );
    const [custom, original] = /** @type {UnitView[]} */ (root.children);

    expect(custom.mark.properties).toMatchObject({
        color: "blue",
        opacity: 0.6,
        size: 80,
        filled: false,
    });
    expect(original.mark.properties).toMatchObject({ color: "red", size: 42 });
});

test("throws if theme is used in a non-root subtree", async () => {
    const context = createTestViewContext({
        allowImport: true,
        wrapRoot: false,
    });

    await expect(() =>
        context.createOrImportView(
            {
                vconcat: [
                    {
                        mark: "rect",
                        // @ts-expect-error Theme is root-only.
                        theme: "vegalite",
                    },
                ],
            },
            null,
            null,
            "root"
        )
    ).rejects.toThrow('"theme" is only supported at the root specification');
});

test("wraps a registered custom root in an implicit grid", async () => {
    const factory = new ViewFactory();
    factory.addViewType(
        (spec) => "customRoot" in spec,
        (spec, context, layoutParent, dataParent, defaultName, options) =>
            new UnitView(
                { ...spec, mark: "point" },
                context,
                layoutParent,
                dataParent,
                defaultName,
                options
            )
    );

    const context = createTestViewContext();
    context.createOrImportView = (
        spec,
        layoutParent,
        dataParent,
        defaultName,
        validator,
        options
    ) =>
        factory.createOrImportView(
            spec,
            context,
            layoutParent,
            dataParent,
            defaultName,
            validator,
            options
        );

    const root = await context.createOrImportView(
        // @ts-expect-error Custom view specs are registered at runtime.
        { customRoot: true },
        null,
        null,
        VIEW_ROOT_NAME
    );

    const implicitRoot = /** @type {ConcatView} */ (root);
    expect(root).toBeInstanceOf(ConcatView);
    expect(root.name).toBe("implicitRoot");
    expect(getTopLevelSpecView(root)).toBe(implicitRoot.children[0]);
    expect(getTopLevelSpecView(root)).toBeInstanceOf(UnitView);
});

test("does not wrap an authored concat root", async () => {
    const context = createTestViewContext({ wrapRoot: true });
    const root = await context.createOrImportView(
        { vconcat: [] },
        null,
        null,
        VIEW_ROOT_NAME
    );

    expect(root).toBeInstanceOf(ConcatView);
    expect(root.name).toBe(VIEW_ROOT_NAME);
    expect(getTopLevelSpecView(root)).toBe(root);
});

test("named styles in generated views resolve reactive sizes in each instance", async () => {
    const context = createTestViewContext(
        {
            generators: {
                panel: () => ({
                    config: "panel",
                    view: { style: "row" },
                    params: [{ name: "rowHeight", value: 20 }],
                    mark: "point",
                }),
            },
        },
        {
            configs: {
                defaults: { style: { row: { width: 70 } } },
                panel: { style: { row: { height: { expr: "rowHeight" } } } },
                narrow: { style: { row: { width: 30 } } },
            },
        }
    );
    const source = { generator: "panel" };
    const { view } = await createHeadlessEngine(
        {
            config: ["defaults", { style: { row: { width: 80 } } }],
            data: { values: [{}] },
            vconcat: [{ name: "a", import: source }],
        },
        { context }
    );
    const root = /** @type {ConcatView} */ (view);
    try {
        const first = root.children[0];
        const second = await root.addChildSpec({
            name: "b",
            import: source,
            config: "narrow",
            params: { rowHeight: 40 },
        });
        expect(first.getSize().width.px).toBe(80);
        expect(second.getSize().width.px).toBe(30);
        expect(second.getSize().height.px).toBe(40);
        second.paramRuntime.setValue("rowHeight", 55);
        await second.paramRuntime.whenPropagated();
        expect(second.getSize().height.px).toBe(55);
        expect(first.getSize().height.px).toBe(20);
    } finally {
        root.disposeSubtree();
    }
});
