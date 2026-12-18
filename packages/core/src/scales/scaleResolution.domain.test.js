// @ts-nocheck

import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";

import { toRegularArray as r } from "../utils/domainArray.js";
import GenomeStore from "../genome/genomeStore.js";
import InlineSource from "../data/sources/inlineSource.js";
import { initializeColumnarViewData } from "../data/columnarViewBinding.js";
import { registerLazyDataSource } from "../data/sources/dataSourceFactory.js";
import MockLazySource from "../data/sources/lazy/mockLazySource.js";
import LayerView from "../view/layerView.js";
import UnitView from "../view/unitView.js";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import { createTestEmbed } from "../view/embedTestUtils.js";
import { create } from "../view/testUtils.js";
import { createTopLevelDatasetApi } from "../view/viewMutationApi.js";
import {
    getRequiredScaleResolution,
    getScaleDomain,
    initView,
} from "./scaleResolutionTestUtils.js";

afterEach(() => vi.restoreAllMocks());

describe("Scale resolution domain handling", () => {
    test("explicit index scale supports ordinal positional lanes", async () => {
        // Gene tracks use ordinal lane identifiers with an index scale to get
        // index-style positional bands and padding.
        const view = await initView(
            {
                data: { values: [{ lane: 0 }, { lane: 1 }] },
                mark: "point",
                encoding: {
                    y: {
                        field: "lane",
                        type: "ordinal",
                        scale: { type: "index", padding: 0.1 },
                    },
                },
            },
            UnitView
        );

        const resolution = getRequiredScaleResolution(view, "y");

        expect(resolution.getResolvedScaleType()).toBe("index");
    });

    test("index scale can use its data domain as the zoom extent", async () => {
        const view = await initView(
            {
                data: { values: [0, 5, 10] },
                mark: "point",
                encoding: {
                    x: {
                        field: "data",
                        type: "index",
                        scale: {
                            domain: [3, 5],
                            zoom: { extent: "data" },
                        },
                    },
                },
            },
            UnitView
        );

        const resolution = getRequiredScaleResolution(view, "x");

        expect(resolution.scale.domain()).toEqual([3, 6]);
        expect(resolution.zoomExtent).toEqual([0, 11]);
    });

    test("default zoom extent includes every initial shared-scale contributor", async () => {
        const { view } = await createHeadlessEngine({
            resolve: { scale: { x: "shared" } },
            vconcat: [
                {
                    data: { values: [{ position: 100 }] },
                    mark: "point",
                    encoding: {
                        x: {
                            field: "position",
                            type: "index",
                            scale: { domainMin: 1, zoom: true },
                        },
                    },
                },
                {
                    data: {
                        values: [{ start: 850, end: 1050 }],
                    },
                    encoding: {
                        x: { field: "start", type: "index" },
                        x2: { field: "end" },
                    },
                    layer: [
                        {
                            // This constant endpoint is encoded after the first
                            // layer has already supplied a valid partial domain.
                            data: { values: [{ start: 1 }] },
                            mark: "rect",
                            encoding: { x2: { datum: 1068 } },
                        },
                        { mark: "rect" },
                    ],
                },
            ],
        });

        const resolution = getRequiredScaleResolution(view, "x");

        expect(resolution.scale.domain()).toEqual([1, 1069]);
        expect(resolution.zoomExtent).toEqual([1, 1069]);
    });

    test("data publication leaves an explicit shared domain unchanged", async () => {
        const view = await initView(
            {
                data: { values: [{ x: 0 }] },
                resolve: { scale: { x: "shared" } },
                layer: [
                    {
                        mark: "point",
                        encoding: {
                            x: {
                                field: "x",
                                type: "quantitative",
                                scale: { domain: [0, 1] },
                            },
                        },
                    },
                    {
                        mark: "point",
                        encoding: {
                            x: { field: "x", type: "quantitative" },
                        },
                    },
                ],
            },
            LayerView
        );
        const resolution = getRequiredScaleResolution(view, "x");
        const notify = vi.fn();
        resolution.addEventListener("domain", notify);

        view.getDataSource().updateDynamicData([{ x: 2 }]);

        expect(resolution.scale.domain()).toEqual([0, 1]);
        expect(notify).not.toHaveBeenCalled();
    });

    test("Scales are shared and explicit domains merged properly", async () => {
        const view = await initView(
            {
                data: { values: [] },
                resolve: { scale: { default: "independent", y: "shared" } },
                layer: [
                    {
                        mark: "point",
                        encoding: {
                            y: {
                                field: "a",
                                type: "quantitative",
                                scale: { domain: [1, 2] },
                            },
                        },
                    },
                    {
                        mark: "point",
                        encoding: {
                            y: {
                                field: "b",
                                type: "quantitative",
                                scale: { domain: [4, 5] },
                            },
                        },
                    },
                ],
            },
            LayerView
        );

        const d = (member) => getScaleDomain(member, "y");

        expect(r(d(view))).toEqual([1, 5]);
        expect(r(d(view.children[0]))).toEqual([1, 5]);
        expect(r(d(view.children[1]))).toEqual([1, 5]);
    });

    test("Configured domains can be defined by expressions and update reactively", async () => {
        const view = await initView(
            {
                data: { values: [] },
                params: [{ name: "upperBound", value: 2 }],
                resolve: { scale: { default: "independent", y: "shared" } },
                layer: [
                    {
                        mark: "point",
                        encoding: {
                            y: {
                                field: "a",
                                type: "quantitative",
                                scale: {
                                    domain: {
                                        expr: "[0, upperBound]",
                                    },
                                },
                            },
                        },
                    },
                    {
                        mark: "point",
                        encoding: {
                            y: {
                                field: "b",
                                type: "quantitative",
                                scale: {
                                    domain: [4, 5],
                                },
                            },
                        },
                    },
                ],
            },
            LayerView
        );

        const firstChild = view.children[0];
        const resolution = getRequiredScaleResolution(view, "y");

        expect(r(resolution.getDomain())).toEqual([0, 5]);

        // Non-obvious: the child expression reads the root param through the
        // shared view scope, so updating the root must refresh the shared scale.
        view.paramRuntime.setValue("upperBound", 6);
        await view.paramRuntime.whenPropagated();

        expect(r(resolution.getDomain())).toEqual([0, 6]);
        expect(r(getScaleDomain(firstChild, "y"))).toEqual([0, 6]);
    });

    test("Configured domains can contain ExprRefs inside arrays and update reactively", async () => {
        const view = await initView(
            {
                data: { values: [{ y: 1 }] },
                params: [{ name: "upperBound", value: 2 }],
                mark: "point",
                encoding: {
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: {
                            domain: [{ expr: "0" }, { expr: "upperBound" }],
                        },
                    },
                },
            },
            UnitView
        );

        const resolution = getRequiredScaleResolution(view, "y");

        expect(r(resolution.getDomain())).toEqual([0, 2]);
        expect(resolution.getScale().props.domainTransition).toBe(false);

        view.paramRuntime.setValue("upperBound", 6);
        await view.paramRuntime.whenPropagated();

        expect(r(resolution.getDomain())).toEqual([0, 6]);
    });

    test("Configured domains can mix literals and ExprRefs inside arrays", async () => {
        const view = await initView(
            {
                data: { values: [{ y: 1 }] },
                params: [{ name: "upperBound", value: 2 }],
                mark: "point",
                encoding: {
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: {
                            domain: [0, { expr: "upperBound" }],
                        },
                    },
                },
            },
            UnitView
        );

        const resolution = getRequiredScaleResolution(view, "y");

        expect(r(resolution.getDomain())).toEqual([0, 2]);
        expect(resolution.getScale().props.domainTransition).toBe(false);

        view.paramRuntime.setValue("upperBound", 6);
        await view.paramRuntime.whenPropagated();

        expect(r(resolution.getDomain())).toEqual([0, 6]);
    });

    test("domainTransition defaults to true for ordinary domains", async () => {
        const view = await initView(
            {
                data: { values: [{ x: 0 }] },
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { zoom: true },
                    },
                },
            },
            UnitView
        );

        expect(
            getRequiredScaleResolution(view, "x").getScale().props
                .domainTransition
        ).toBe(true);
    });

    test("domainTransition defaults to false for ExprRef-driven domains", async () => {
        const view = await initView(
            {
                data: { values: [{ y: 1 }] },
                params: [{ name: "upperBound", value: 2 }],
                mark: "point",
                encoding: {
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: {
                            domain: { expr: "[0, upperBound]" },
                        },
                    },
                },
            },
            UnitView
        );

        expect(
            getRequiredScaleResolution(view, "y").getScale().props
                .domainTransition
        ).toBe(false);
    });

    test("domainTransition can be enabled explicitly for ExprRef-driven domains", async () => {
        const view = await initView(
            {
                data: { values: [{ y: 1 }] },
                params: [{ name: "upperBound", value: 2 }],
                mark: "point",
                encoding: {
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: {
                            domain: { expr: "[0, upperBound]" },
                            domainTransition: true,
                        },
                    },
                },
            },
            UnitView
        );

        expect(
            getRequiredScaleResolution(view, "y").getScale().props
                .domainTransition
        ).toBe(true);
    });

    test("Scale expressions can reference sibling scale domains regardless of encoding order", async () => {
        const view = await initView(
            {
                data: {
                    values: [
                        { x: -8, y: -2 },
                        { x: 8, y: 2 },
                    ],
                },
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: {
                            domain: {
                                expr: "domain('y')",
                            },
                        },
                    },
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: { zoom: true },
                    },
                },
            },
            UnitView
        );

        const xResolution = getRequiredScaleResolution(view, "x");
        const yResolution = getRequiredScaleResolution(view, "y");

        expect(r(xResolution.getDomain())).toEqual(r(yResolution.getDomain()));

        yResolution.getScale().domain([-4, 4]);
        await view.paramRuntime.whenPropagated();

        expect(r(xResolution.getDomain())).toEqual([-4, 4]);
    });

    test("zoomLevel is available while scale domains are compiled", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const view = await initView(
            {
                data: { values: [{ y: 1 }] },
                mark: "point",
                encoding: {
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: {
                            domain: {
                                expr: "[10 / zoomLevel, 50]",
                            },
                        },
                    },
                },
            },
            UnitView
        );

        expect(r(getRequiredScaleResolution(view, "y").getDomain())).toEqual([
            10, 50,
        ]);
        expect(warn).toHaveBeenCalledExactlyOnceWith(
            expect.stringContaining(
                "The automatic zoomLevel parameter is deprecated"
            )
        );
    });

    test("zoomLevel reacts to scale zoom changes", async () => {
        const view = await initView(
            {
                data: {
                    values: [
                        { x: 0, y: 1 },
                        { x: 10, y: 2 },
                    ],
                },
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { zoom: true },
                    },
                    y: {
                        field: "y",
                        type: "quantitative",
                    },
                },
            },
            UnitView
        );

        const resolution = getRequiredScaleResolution(view, "x");
        const zoomLevel = view.paramRuntime.createExpression("zoomLevel");

        expect(zoomLevel()).toBe(1);

        resolution.getScale().domain([2, 6]);
        await view.paramRuntime.whenPropagated();

        expect(zoomLevel()).toBeGreaterThan(1);
    });

    test("zoomLevel() drives another scale with the legacy 2D normalization", async () => {
        const view = await initView(
            {
                data: {
                    values: [
                        { x: 0, y: 1 },
                        { x: 10, y: 2 },
                    ],
                },
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { domain: [0, 10], zoom: true },
                    },
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: {
                            domain: {
                                expr: "[10 / zoomLevel(), 50]",
                            },
                        },
                    },
                },
            },
            UnitView
        );

        const xResolution = getRequiredScaleResolution(view, "x");
        const yResolution = getRequiredScaleResolution(view, "y");
        expect(r(yResolution.getDomain())).toEqual([10, 50]);

        xResolution.getScale().domain([0, 5]);
        await view.paramRuntime.whenPropagated();

        expect(yResolution.getDomain()[0]).toBeCloseTo(10 / Math.sqrt(2));
        expect(yResolution.getDomain()[1]).toBe(50);
    });

    test("zoomLevel reads explicit channels and returns identity for non-zoomable scales", async () => {
        const view = await initView(
            {
                data: {
                    values: [
                        { x: 0, y: 1 },
                        { x: 10, y: 2 },
                    ],
                },
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { domain: [0, 10], zoom: true },
                    },
                    y: { field: "y", type: "quantitative" },
                },
            },
            UnitView
        );

        const xResolution = getRequiredScaleResolution(view, "x");
        const zoomLevels = view.paramRuntime.createExpression(
            "[zoomLevel('x'), zoomLevel('y')]"
        );

        expect(zoomLevels()).toEqual([1, 1]);

        xResolution.getScale().domain([0, 5]);
        await view.paramRuntime.whenPropagated();

        expect(zoomLevels()).toEqual([2, 1]);
    });

    test("zoomLevel rejects direct and cross-scale domain cycles", async () => {
        await expect(
            initView(
                {
                    data: { values: [] },
                    mark: "point",
                    encoding: {
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: {
                                zoom: true,
                                domain: {
                                    expr: "[0, zoomLevel('x')]",
                                },
                            },
                        },
                    },
                },
                UnitView
            )
        ).rejects.toThrow(/Scale dependency cycle/);

        await expect(
            initView(
                {
                    data: { values: [] },
                    mark: "point",
                    encoding: {
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: {
                                zoom: true,
                                domain: {
                                    expr: "[0, zoomLevel('y')]",
                                },
                            },
                        },
                        y: {
                            field: "y",
                            type: "quantitative",
                            scale: {
                                zoom: true,
                                domain: {
                                    expr: "[0, zoomLevel('x')]",
                                },
                            },
                        },
                    },
                },
                UnitView
            )
        ).rejects.toThrow(/Scale dependency cycle/);
    });

    test("zoomLevel dependency preflight rejects cycles during reconfiguration", async () => {
        const spec = {
            data: { values: [] },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { domain: [0, 10], zoom: true },
                },
                y: {
                    field: "y",
                    type: "quantitative",
                    scale: { domain: [0, 10], zoom: true },
                },
            },
        };
        const view = await initView(spec, UnitView);
        const xResolution = getRequiredScaleResolution(view, "x");
        const yResolution = getRequiredScaleResolution(view, "y");

        spec.encoding.x.scale.domain = {
            expr: "[0, 10 / zoomLevel('y')]",
        };
        xResolution.reconfigure();

        spec.encoding.y.scale.domain = {
            expr: "[0, 10 / zoomLevel('x')]",
        };
        expect(() => yResolution.reconfigure()).toThrow(
            "Scale zoom dependency cycle"
        );

        spec.encoding.x.scale.domain = {
            expr: "[0, 10 / zoomLevel('x')]",
        };
        expect(() => xResolution.reconfigure()).toThrow(
            "Scale zoom dependency cycle"
        );
        view.disposeSubtree();
    });

    test("Scale domain cycles fail fast", async () => {
        await expect(
            initView(
                {
                    data: { values: [] },
                    mark: "point",
                    encoding: {
                        x: {
                            field: "a",
                            type: "quantitative",
                            scale: {
                                domain: {
                                    expr: "domain('x')",
                                },
                            },
                        },
                    },
                },
                UnitView
            )
        ).rejects.toThrow(/Scale dependency cycle.*cannot read its own domain/);
    });

    test("Scales are shared and extracted domains merged properly", async () => {
        const view = await initView(
            {
                resolve: { scale: { default: "independent", y: "shared" } },
                layer: [
                    {
                        data: { values: [1, 2] },
                        mark: "point",
                        encoding: {
                            y: {
                                field: "data",
                                type: "quantitative",
                                scale: { zero: false },
                            },
                        },
                    },
                    {
                        data: { values: [4, 5] },
                        mark: "point",
                        encoding: {
                            y: { field: "data", type: "quantitative" },
                        },
                    },
                ],
            },
            LayerView
        );

        const d = (member) => getScaleDomain(member, "y");

        expect(r(d(view))).toEqual([1, 5]);
        expect(r(d(view.children[0]))).toEqual([1, 5]);
        expect(r(d(view.children[1]))).toEqual([1, 5]);
    });

    test("index scales inferred from data include the last observed index", async () => {
        const view = await initView(
            {
                data: { values: [3, 4, 8, 9] },
                mark: "point",
                encoding: {
                    x: { field: "data", type: "index" },
                },
            },
            UnitView
        );

        expect(r(getScaleDomain(view, "x"))).toEqual([3, 10]);
        expect(
            r(getRequiredScaleResolution(view, "x").getComplexDomain())
        ).toEqual([3, 9]);

        await getRequiredScaleResolution(view, "x").zoomTo([4, 8]);

        expect(r(getScaleDomain(view, "x"))).toEqual([4, 9]);
        expect(
            r(getRequiredScaleResolution(view, "x").getComplexDomain())
        ).toEqual([4, 8]);
    });

    test("pasted and structured intervals share a reset target on the scale assembly", async () => {
        const assembly = {
            contigs: [
                { name: "a", size: 10 },
                { name: "b", size: 2000 },
            ],
        };
        const { view } = await createHeadlessEngine({
            data: { values: [{ x: 10 }] },
            layer: [
                "a:10-b:1,000",
                [
                    { chrom: "a", pos: 2 },
                    { chrom: "a", pos: 5 },
                ],
            ].map((domain) => ({
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "locus",
                        scale: { assembly, domain, zoom: true },
                    },
                },
            })),
        });
        onTestFinished(() => view.disposeSubtree());
        const x = getRequiredScaleResolution(view, "x");
        expect(x.getDomain()).toEqual([2, 1010]);
        await x.zoomTo([30, 50], 0);
        expect(x.getDomain()).toEqual([30, 51]);
        x.resetZoom();
        expect(x.getDomain()).toEqual([2, 1010]);
    });

    test("a literal view-level locus can drive single-base visibility", async () => {
        const { view } = await createHeadlessEngine({
            scales: {
                x: { type: "locus", assembly: "hg38", domain: "chr1:1-1" },
            },
            vconcat: [
                {
                    name: "detail",
                    data: { values: [{}] },
                    visible: { expr: "span(domain('x')) == 1" },
                    mark: "point",
                    encoding: { x: { datum: 0, type: "locus" } },
                },
            ],
        });
        onTestFinished(() => view.disposeSubtree());
        expect(getRequiredScaleResolution(view, "x").getDomain()).toEqual([
            0, 1,
        ]);
        expect(
            view
                .getDescendants()
                .find((child) => child.name === "detail")
                .isConfiguredVisible()
        ).toBe(true);
    });

    test("literal locus bounds initialize the brush and constrain navigation", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{}] },
            params: [
                {
                    name: "brush",
                    value: { type: "interval", intervals: { x: null } },
                },
            ],
            scales: {
                x: {
                    type: "locus",
                    assembly: {
                        contigs: [
                            { name: "a", size: 10 },
                            { name: "b", size: 10 },
                        ],
                    },
                    domain: { param: "brush", initial: "a:10-b:1" },
                    zoom: { extent: "a:8-b:4" },
                },
            },
            mark: "point",
            encoding: { x: { datum: 0, type: "locus" } },
        });
        onTestFinished(() => view.disposeSubtree());
        const x = getRequiredScaleResolution(view, "x");
        expect(x.getDomain()).toEqual([9, 11]);
        expect(view.paramRuntime.getValue("brush").intervals.x).toEqual([
            9, 11,
        ]);
        expect(x.zoomExtent).toEqual([7, 14]);
    });

    test.each([
        ["locus", { domain: "" }, /Invalid locus domain ""/],
        ["locus", { domain: "a:11" }, /a:11.*bounds/],
        [
            "locus",
            { domain: { expr: "'a:1-2'" } },
            /domain expression must return an array/,
        ],
        ["locus", { domain: [0, { expr: "'9'" }] }, /Locus domain endpoints/],
        ["quantitative", { domain: "a:1-2" }, /require a locus scale/],
        [
            "quantitative",
            { zoom: { extent: "a:1-2" } },
            /zoom.extent require a locus scale/,
        ],
        ["locus", { zoom: { extent: "a:11" } }, /zoom.extent.*bounds/],
        ["locus", { zoom: { extent: ["1", "9"] } }, /zoom.extent endpoints/],
        [
            "locus",
            { domain: { param: "brush", initial: { expr: "'a:1-2'" } } },
            /domain.initial must be a literal/,
        ],
        [
            "locus",
            { zoom: { extent: { expr: "'a:1-2'" } } },
            /zoom.extent must be a literal/,
        ],
    ])("rejects invalid %s intervals (%j)", async (type, scale, error) => {
        await expect(
            createHeadlessEngine({
                params: [
                    {
                        name: "brush",
                        value: { type: "interval", intervals: { x: [1, 3] } },
                    },
                ],
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type,
                        scale: {
                            assembly:
                                type === "locus"
                                    ? { contigs: [{ name: "a", size: 10 }] }
                                    : undefined,
                            ...scale,
                        },
                    },
                },
            })
        ).rejects.toThrow(error);
    });

    test("categorical domain expressions can supply string labels", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{ group: "a" }] },
            mark: "point",
            encoding: {
                x: {
                    field: "group",
                    type: "nominal",
                    scale: { domain: ["a", { expr: "'b'" }] },
                },
            },
        });
        onTestFinished(() => view.disposeSubtree());
        expect(getRequiredScaleResolution(view, "x").getDomain()).toEqual([
            "a",
            "b",
        ]);
    });

    test("explicit locus domains use inclusive end positions and keep the genome extent intact", async () => {
        const genomeStore = new GenomeStore(".");
        await genomeStore.initialize({
            name: "test",
            contigs: [{ name: "chr1", size: 50 }],
        });

        const { view } = await createHeadlessEngine(
            {
                data: {
                    values: [{ chrom: "chr1", pos: 5 }],
                },
                mark: "point",
                encoding: {
                    x: {
                        chrom: "chrom",
                        pos: "pos",
                        type: "locus",
                        scale: {
                            domain: [
                                { chrom: "chr1", pos: 3 },
                                { chrom: "chr1", pos: 9 },
                            ],
                        },
                    },
                },
            },
            {
                contextOptions: {
                    genomeStore,
                },
            }
        );

        const resolution = getRequiredScaleResolution(view, "x");

        expect(r(resolution.getDomain())).toEqual([3, 10]);
        expect(resolution.getComplexDomain()).toEqual([
            { chrom: "chr1", pos: 3 },
            { chrom: "chr1", pos: 9 },
        ]);
        expect(resolution.getScale().genome().getExtent()).toEqual([0, 50]);
    });

    test("a shared color domain includes cells and scalar fields from the same collector", async () => {
        const color = /** @type {const} */ ({
            field: "value",
            type: "quantitative",
            scale: { zero: false },
        });
        const tile = {
            value: 100,
            dimensions: { column: { origin: 0, step: 1, count: 2 } },
            fields: { value: [2, 8] },
            row: "a",
        };
        const view = await initView(
            {
                data: { values: [tile] },
                resolve: { scale: { color: "shared" } },
                layer: [
                    { mark: "point", encoding: { color } },
                    {
                        mark: "raster",
                        encoding: {
                            x: { dimension: "column", type: "index" },
                            y: { field: "row", type: "nominal" },
                            color,
                        },
                    },
                ],
            },
            LayerView
        );
        const [points, raster] = view.children;
        // Exercise domain-key isolation on one shared publication.
        vi.spyOn(points, "getDataReadout").mockReturnValue(
            raster.getDataReadout()
        );
        const resolution = getRequiredScaleResolution(points, "color");
        view.getDataSource().updateDynamicData([{ ...tile, value: 120 }]);
        expect(resolution.getDomain()).toEqual([2, 120]);
    });

    test("Scales of primary and secondary channels are shared and extracted domains merged properly", async () => {
        const view = await initView(
            {
                data: {
                    values: [
                        { a: 1, b: 4 },
                        { a: 2, b: 5 },
                    ],
                },
                mark: "rect",
                encoding: {
                    x: { value: 0 },
                    x2: { value: 1 },
                    y: {
                        field: "a",
                        type: "quantitative",
                        scale: { zero: false },
                    },
                    y2: {
                        field: "b",
                    },
                },
            },
            UnitView
        );

        expect(r(getScaleDomain(view, "y"))).toEqual([1, 5]);
    });

    test("resolutionChannel property is respected", async () => {
        const view = await initView(
            {
                data: { values: [] },
                resolve: { scale: { default: "independent", y: "shared" } },
                layer: [
                    {
                        mark: "point",
                        encoding: {
                            y: {
                                field: "a",
                                type: "quantitative",
                                scale: { domain: [1, 2] },
                            },
                        },
                    },
                    {
                        mark: "point",
                        encoding: {
                            x: {
                                field: "b",
                                type: "quantitative",
                                scale: { domain: [4, 5] },
                                resolutionChannel: "y",
                            },
                        },
                    },
                ],
            },
            LayerView
        );

        const d = (member) => getScaleDomain(member, "y");

        expect(r(d(view))).toEqual([1, 5]);
        expect(r(d(view.children[0]))).toEqual([1, 5]);
        expect(r(d(view.children[1]))).toEqual([1, 5]);
    });

    test.each([
        {
            name: "Channels with quantitative fields include zero in their scale domain by default",
            scale: undefined,
            expected: [0, 3],
        },
        {
            name: "Channels with quantitative fields do not include zero in their scale domain if the domain has been defined explicitly",
            scale: { domain: [1, 4] },
            expected: [1, 4],
        },
        {
            name: "Channels with quantitative fields do not include zero in their scale domain if zero is explicitly false",
            scale: { zero: false },
            expected: [2, 3],
        },
    ])("$name", async ({ scale, expected }) => {
        const view = await initView(
            {
                data: { values: [2, 3] },
                mark: "point",
                encoding: {
                    x: {
                        field: "data",
                        type: "quantitative",
                        ...(scale && { scale }),
                    },
                    y: {
                        field: "data",
                        type: "quantitative",
                        ...(scale && { scale }),
                    },
                },
            },
            UnitView
        );

        expect(getScaleDomain(view, "x")).toEqual(expected);
        expect(getScaleDomain(view, "y")).toEqual(expected);
    });

    test("viewport domains retain data-derived defaults", async () => {
        const view = await initView(
            {
                data: {
                    values: [
                        { x: 0, y: 2 },
                        { x: 1, y: 3 },
                    ],
                },
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { zoom: true },
                    },
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: { domain: { source: "viewport" } },
                    },
                },
            },
            UnitView
        );

        const resolution = getRequiredScaleResolution(view, "y");
        expect(resolution.isDomainDefinedExplicitly()).toBe(false);
        expect(getScaleDomain(view, "y")).toEqual([0, 3]);
    });

    test.each([
        ["linear", [0, 4], [0, 0]],
        ["log", [3, 4], [4, 4]],
    ])("raster %s viewport domain", async (type, initial, zeroOnly) => {
        const view = await initView(
            {
                data: {
                    values: [
                        {
                            dimensions: {
                                column: { origin: 0, step: 1, count: 3 },
                                row: { origin: 0, step: 1, count: 3 },
                            },
                            fields: {
                                value: [0, 3, 80, 4, 4, 90, 100, 110, null],
                            },
                        },
                    ],
                },
                mark: "raster",
                encoding: {
                    x: {
                        dimension: "column",
                        type: "quantitative",
                        scale: { domain: [0.5, 2] },
                    },
                    y: {
                        dimension: "row",
                        type: "quantitative",
                        scale: { domain: [0.5, 2], reverse: true },
                    },
                    color: {
                        field: "value",
                        type: "quantitative",
                        scale: {
                            type,
                            domain: { source: "viewport" },
                            zero: false,
                        },
                    },
                },
            },
            UnitView
        );
        view.onBeforeRender();
        const x = getRequiredScaleResolution(view, "x").getScale();
        const y = getRequiredScaleResolution(view, "y").getScale();
        expect(r(getScaleDomain(view, "color"))).toEqual(initial);

        vi.useFakeTimers();
        try {
            x.domain([1, 2]);
            y.domain([1, 2]);
            await vi.advanceTimersByTimeAsync(150);
            expect(r(getScaleDomain(view, "color"))).toEqual([4, 4]);

            x.domain([2, 3]);
            y.domain([2, 3]);
            await vi.advanceTimersByTimeAsync(150);
            expect(r(getScaleDomain(view, "color"))).toEqual([4, 4]);

            x.domain([0, 1]);
            y.domain([0, 1]);
            await vi.advanceTimersByTimeAsync(150);
            expect(r(getScaleDomain(view, "color"))).toEqual(zeroOnly);
        } finally {
            vi.useRealTimers();
        }
    });

    test("shared triangle tiles have distinct cached linear and log domains", async () => {
        const dimension = { origin: 0, step: 1, count: 2 };
        const tile = (value) => ({
            dimensions: { column: dimension, row: dimension },
            fields: { value },
        });
        const view = await initView(
            {
                datasets: { tiles: [tile([0, 2, 4, 8])] },
                data: { name: "tiles" },
                projection: "triangle",
                resolve: { scale: { color: "independent" } },
                encoding: {
                    x: { dimension: "column", type: "locus" },
                    y: { dimension: "row", type: "locus" },
                },
                layer: ["log", "linear"].map((type) => ({
                    mark: { type: "raster", tooltip: null },
                    encoding: {
                        color: {
                            field: "value",
                            type: "quantitative",
                            scale: { type, zero: false },
                        },
                    },
                })),
            },
            LayerView
        );
        try {
            const [log, linear] = view.children;
            // Exercise cache identity with both marks reading the same publication.
            const readout = log.getDataReadout();
            vi.spyOn(linear, "getDataReadout").mockReturnValue(readout);
            expect(getScaleDomain(log, "color")).toEqual([2, 8]);
            expect(getScaleDomain(linear, "color")).toEqual([0, 8]);

            const logResolution = getRequiredScaleResolution(log, "color");
            const linearResolution = getRequiredScaleResolution(
                linear,
                "color"
            );
            expect(r(linearResolution.getDataDomain())).toEqual([0, 8]);
            const readTiles = vi.spyOn(readout, "getData");
            expect(r(logResolution.getDataDomain())).toEqual([2, 8]);
            expect(r(linearResolution.getDataDomain())).toEqual([0, 8]);
            expect(readTiles).not.toHaveBeenCalled();

            createTopLevelDatasetApi({ viewRoot: view }).set("tiles", [
                tile([0, 3, 6, 12]),
            ]);
            expect(getScaleDomain(log, "color")).toEqual([3, 12]);
            expect(getScaleDomain(linear, "color")).toEqual([0, 12]);
        } finally {
            view.disposeSubtree();
        }
    });

    test("triangle rasters reject an inherited viewport color domain", async () => {
        await expect(
            initView(
                {
                    projection: "triangle",
                    scales: { color: { domain: { source: "viewport" } } },
                    layer: [
                        {
                            mark: "raster",
                            encoding: {
                                x: { dimension: "column", type: "locus" },
                                y: { dimension: "row", type: "locus" },
                                color: { field: "value", type: "quantitative" },
                            },
                        },
                    ],
                },
                LayerView
            )
        ).rejects.toThrow(
            "Triangle rasters cannot use a viewport-derived paint domain"
        );
    });

    test("visible y domains use the reversed x viewport", async () => {
        const { root: view } = await createTestEmbed({
            data: {
                values: [
                    { x: 0, y: 2 },
                    { x: 1, y: 3 },
                    { x: 2, y: 100 },
                ],
            },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { zoom: true },
                },
                y: {
                    field: "y",
                    type: "quantitative",
                    scale: { domain: { source: "viewport" }, zero: false },
                },
            },
        });

        const yResolution = getRequiredScaleResolution(view, "y");
        vi.useFakeTimers();
        try {
            getRequiredScaleResolution(view, "x")
                .getScale()
                .domain([1.5, -0.5]);
            await vi.advanceTimersByTimeAsync(150);
            expect(yResolution.getDomain()).toEqual([2, 3]);
        } finally {
            vi.useRealTimers();
        }
    });

    test("viewport domains update once after positional navigation pauses", async () => {
        const view = await initView(
            {
                data: {
                    values: [
                        { x: 0, y: 2 },
                        { x: 1, y: 3 },
                        { x: 2, y: 100 },
                    ],
                },
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { zoom: true },
                    },
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: {
                            domain: { source: "viewport" },
                            zero: false,
                        },
                    },
                },
            },
            UnitView
        );

        const collector = view.getDataReadout();
        const xResolution = getRequiredScaleResolution(view, "x");
        const yResolution = getRequiredScaleResolution(view, "y");
        const query = vi.spyOn(collector, "getViewportDomain");
        view.onBeforeRender();
        const transition = vi.spyOn(view.context.animator, "transition");
        vi.useFakeTimers();
        try {
            xResolution.getScale().domain([0, 1.5]);
            xResolution.getScale().domain([-0.5, 1.5]);

            expect(query).not.toHaveBeenCalled();
            expect(transition).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(149);
            expect(query).not.toHaveBeenCalled();
            expect(transition).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);

            expect(query).toHaveBeenCalledOnce();
            expect(transition).toHaveBeenCalledOnce();
            expect(r(yResolution.getDomain())).toEqual([2, 3]);
        } finally {
            vi.useRealTimers();
            query.mockRestore();
            transition.mockRestore();
        }
    });

    test("viewport domains retain the last nonempty domain", async () => {
        const view = await initView(
            {
                data: {
                    values: [
                        { x: 0, y: 2 },
                        { x: 1, y: 3 },
                    ],
                },
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { zoom: true },
                    },
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: {
                            domain: { source: "viewport" },
                            zero: false,
                        },
                    },
                },
            },
            UnitView
        );

        const yResolution = getRequiredScaleResolution(view, "y");
        expect(r(yResolution.getDomain())).toEqual([2, 3]);

        vi.useFakeTimers();
        try {
            getRequiredScaleResolution(view, "x").getScale().domain([10, 11]);
            await vi.advanceTimersByTimeAsync(150);

            expect(r(yResolution.getDomain())).toEqual([2, 3]);
        } finally {
            vi.useRealTimers();
        }
    });

    test("viewport domains wait for the latest lazy viewport", async () => {
        const unregister = registerLazyDataSource(
            (params) => /** @type {any} */ (params).type == "mockLazy",
            MockLazySource
        );

        try {
            const view = await create(
                {
                    data: {
                        lazy: /** @type {any} */ ({
                            type: "mockLazy",
                            channel: "x",
                            data: [
                                { x: 0, y: 2 },
                                { x: 1, y: 3 },
                            ],
                        }),
                    },
                    mark: "point",
                    encoding: {
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: { domain: [0, 1], zoom: true },
                        },
                        y: {
                            field: "y",
                            type: "quantitative",
                            scale: {
                                domain: { source: "viewport" },
                                zero: false,
                            },
                        },
                    },
                },
                UnitView
            );
            await initializeColumnarViewData(view);

            const source = /** @type {MockLazySource} */ (view.getDataSource());
            source.requestDataForDomain([0, 1]);
            const yResolution = getRequiredScaleResolution(view, "y");
            await vi.waitFor(() =>
                expect(r(yResolution.getDomain())).toEqual([2, 3])
            );

            const collector = view.getDataReadout();
            const query = vi.spyOn(collector, "getViewportDomain");
            source.delay = 250;
            source.params.data = [
                { x: 10, y: 20 },
                { x: 11, y: 30 },
            ];
            getRequiredScaleResolution(view, "x").getScale().domain([10, 11]);
            source.requestDataForDomain([10, 11]);

            await new Promise((resolve) => setTimeout(resolve, 175));
            expect(query).not.toHaveBeenCalled();
            expect(r(yResolution.getDomain())).toEqual([2, 3]);

            await vi.waitFor(() =>
                expect(r(yResolution.getDomain())).toEqual([20, 30])
            );
            expect(query).toHaveBeenCalledOnce();
            query.mockRestore();
        } finally {
            unregister();
        }
    });

    test("visible size domains use both scatter-plot viewports", async () => {
        const view = await initView(
            {
                data: {
                    values: [
                        { x: 0, y: 0, size: 2 },
                        { x: 1, y: 2, size: 100 },
                        { x: 2, y: 0, size: 3 },
                    ],
                },
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { zoom: true },
                    },
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: { zoom: true },
                    },
                    size: {
                        field: "size",
                        type: "quantitative",
                        scale: { domain: { source: "viewport" }, zero: false },
                    },
                },
            },
            UnitView
        );

        const sizeResolution = getRequiredScaleResolution(view, "size");
        vi.useFakeTimers();
        try {
            getRequiredScaleResolution(view, "x")
                .getScale()
                .domain([-0.5, 1.5]);
            getRequiredScaleResolution(view, "y")
                .getScale()
                .domain([-0.5, 0.5]);
            await vi.advanceTimersByTimeAsync(150);
            expect(sizeResolution.getDomain()).toEqual([2, 2]);
        } finally {
            vi.useRealTimers();
        }
    });

    test("viewport domains require an independent positional scale", async () => {
        await expect(
            initView(
                {
                    data: { values: [{ y: 2 }] },
                    mark: "point",
                    encoding: {
                        y: {
                            field: "y",
                            type: "quantitative",
                            scale: { domain: { source: "viewport" } },
                        },
                    },
                },
                UnitView
            )
        ).rejects.toThrow(
            "requires an independent continuous positional scale"
        );
    });

    test("visible positional domains reject dependency cycles", async () => {
        await expect(
            initView(
                {
                    data: { values: [{ x: 1, y: 2 }] },
                    mark: "point",
                    encoding: {
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: { domain: { source: "viewport" } },
                        },
                        y: {
                            field: "y",
                            type: "quantitative",
                            scale: { domain: { source: "viewport" } },
                        },
                    },
                },
                UnitView
            )
        ).rejects.toThrow("form a dependency cycle");
    });

    test.each([
        { mode: "intersect", maximum: 100 },
        { mode: "contain", maximum: 5 },
    ])(
        "implicit members inherit shared viewport mode $mode",
        async ({ mode, maximum }) => {
            const { root: view } = await createTestEmbed({
                resolve: { scale: { y: "shared" } },
                scales: { x: { domain: [0, 2] } },
                layer: [
                    {
                        data: { values: [{ x: 0, x2: 1, y: 2 }] },
                        mark: "rule",
                        encoding: {
                            x: { field: "x", type: "quantitative" },
                            x2: { field: "x2" },
                            y: {
                                field: "y",
                                type: "quantitative",
                                scale: {
                                    domain: { source: "viewport", mode },
                                },
                            },
                        },
                    },
                    {
                        data: {
                            values: [
                                { x: 1, x2: 2, y: 5 },
                                { x: -1, x2: 3, y: 100 },
                                { x: 1, x2: null, y: 200 },
                            ],
                        },
                        mark: "rule",
                        encoding: {
                            x: { field: "x", type: "quantitative" },
                            x2: { field: "x2" },
                            y: { expr: "datum.y", type: "quantitative" },
                        },
                    },
                ],
            });

            expect(getScaleDomain(view, "y")).toEqual([0, maximum]);
        }
    );

    test("shared viewport domains reject conflicting modes", async () => {
        await expect(
            initView(
                {
                    data: { values: [{ x: 0, y: 2 }] },
                    layer: ["contain", undefined].map((mode) => ({
                        mark: "point",
                        encoding: {
                            x: { field: "x", type: "quantitative" },
                            y: {
                                field: "y",
                                type: "quantitative",
                                scale: { domain: { source: "viewport", mode } },
                            },
                        },
                    })),
                },
                LayerView
            )
        ).rejects.toThrow("Cannot mix viewport domain modes");
    });

    test("viewport domains reject discrete scales", async () => {
        await expect(
            initView(
                {
                    data: { values: [{ x: 0, group: "a" }] },
                    mark: "point",
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                        color: {
                            field: "group",
                            type: "nominal",
                            scale: { domain: { source: "viewport" } },
                        },
                    },
                },
                UnitView
            )
        ).rejects.toThrow("Viewport-derived domains require a continuous");
    });

    test("viewport domains reject zoomable positional targets", async () => {
        await expect(
            initView(
                {
                    data: { values: [{ x: 0 }] },
                    mark: "point",
                    encoding: {
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: {
                                domain: { source: "viewport" },
                                zoom: true,
                            },
                        },
                    },
                },
                UnitView
            )
        ).rejects.toThrow(
            "Viewport-derived domains cannot target a zoomable x scale"
        );
    });

    test("categorical data publications notify only when the domain changes", async () => {
        const view = await initView(
            {
                data: { values: ["a", "b"] },
                mark: "point",
                encoding: {
                    color: { field: "data", type: "nominal" },
                },
            },
            UnitView
        );

        const resolution = getRequiredScaleResolution(view, "color");
        const notify = vi.fn();
        resolution.addEventListener("domain", notify);
        const source = view.getDataSource();

        source.updateDynamicData([{ data: "a" }, { data: "b" }, { data: "a" }]);
        expect(notify).not.toHaveBeenCalled();
        expect(resolution.getDomain()).toEqual(["a", "b"]);

        source.updateDynamicData([{ data: "b" }, { data: "c" }]);
        expect(notify).toHaveBeenCalledOnce();
        expect(resolution.getDomain()).toEqual(["b", "c"]);
    });

    test("data publication skips notifications when nice keeps the display stable", async () => {
        const view = await initView(
            {
                data: { values: [1.2, 9.7] },
                mark: "point",
                encoding: {
                    x: {
                        field: "data",
                        type: "quantitative",
                        scale: { nice: true },
                    },
                },
            },
            UnitView
        );

        const resolution = getRequiredScaleResolution(view, "x");
        const notify = vi.fn();
        const initialDomain = resolution.scale.domain();

        resolution.addEventListener("domain", notify);
        view.getDataSource().updateDynamicData([{ data: 1.3 }, { data: 9.8 }]);

        expect(r(resolution.getDataDomain())).toEqual([1.3, 9.8]);
        expect(notify).not.toHaveBeenCalled();
        expect(resolution.scale.domain()).toEqual(initialDomain);
    });

    test("data publication preserves an active zoom", async () => {
        const view = await initView(
            {
                data: { values: [2, 3, 4] },
                mark: "point",
                encoding: {
                    x: {
                        field: "data",
                        type: "quantitative",
                        scale: { zoom: true },
                    },
                },
            },
            UnitView
        );

        const resolution = getRequiredScaleResolution(view, "x");
        await resolution.zoomTo([2, 3]);
        view.getDataSource().updateDynamicData([{ data: 2 }, { data: 10 }]);

        expect(r(resolution.getDataDomain())).toEqual([2, 10]);
        expect(resolution.getDomain()).toEqual([2, 3]);
    });

    test.each([false, true])(
        "data publication animates a continuous domain only after rendering (rendered=%s)",
        async (rendered) => {
            const view = await initView(
                {
                    data: { values: [2, 3] },
                    mark: "point",
                    encoding: {
                        x: { field: "data", type: "quantitative" },
                    },
                },
                UnitView
            );

            const resolution = getRequiredScaleResolution(view, "x");
            const transition = vi.spyOn(view.context.animator, "transition");
            if (rendered) view.onBeforeRender();
            view.getDataSource().updateDynamicData([{ data: 2 }, { data: 4 }]);

            expect(transition).toHaveBeenCalledTimes(rendered ? 1 : 0);
            expect(resolution.getDomain()).toEqual([0, 4]);
        }
    );

    test("shared root data waits for every coordinate lookup initially", async () => {
        const unregister = registerLazyDataSource(
            (params) => /** @type {any} */ (params).type == "mockLazy",
            MockLazySource
        );

        try {
            const view = await create(
                {
                    data: {
                        lazy: /** @type {any} */ ({
                            type: "mockLazy",
                            channel: "x",
                            data: [{ x: 0 }, { x: 1 }],
                        }),
                    },
                    resolve: { scale: { x: "shared", y: "shared" } },
                    layer: [
                        createCoordinateLookupLayer([1, 2], 0),
                        createCoordinateLookupLayer([4, 5], 100),
                    ],
                },
                LayerView
            );
            await initializeColumnarViewData(view);

            const resolution = getRequiredScaleResolution(view, "y");
            const zoomTo = vi.spyOn(view.context.animator, "transition");
            const rootSource = /** @type {MockLazySource} */ (
                view.getDataSource()
            );
            const [firstSideSource, secondSideSource] =
                /** @type {MockLazySource[]} */ (
                    view.context.dataFlow.dataSources.filter(
                        (source) => source !== rootSource
                    )
                );

            for (const child of view.children) {
                child.onBeforeRender();
            }

            rootSource.requestDataForDomain([0, 1]);
            secondSideSource.requestDataForDomain([0, 1]);
            await vi.waitFor(() =>
                expect(r(resolution.scale.domain())).toEqual([0, 5])
            );
            expect(zoomTo).not.toHaveBeenCalled();
            expect(view.children[0].getDataReadout().completed).toBe(false);

            firstSideSource.params.data = [
                { x: 0, score: 6 },
                { x: 1, score: 7 },
            ];
            firstSideSource.requestDataForDomain([0, 1]);
            await vi.waitFor(() => {
                expect(
                    view.children.every(
                        (child) => child.getDataReadout().completed
                    )
                ).toBe(true);
                expect(r(resolution.getDataDomain())).toEqual([0, 7]);
            });

            zoomTo.mockRestore();
        } finally {
            unregister();
        }
    });

    test("lazy reload preserves a zoomed domain when a contributor is empty", async () => {
        const unregister = registerLazyDataSource(
            (params) => /** @type {any} */ (params).type == "mockLazy",
            MockLazySource
        );

        try {
            const view = await create(
                {
                    data: {
                        lazy: /** @type {any} */ ({
                            type: "mockLazy",
                            channel: "x",
                            data: [{ x: 0 }, { x: 1 }],
                        }),
                    },
                    resolve: { scale: { x: "shared" } },
                    layer: [
                        {
                            mark: "point",
                            encoding: {
                                x: {
                                    field: "x",
                                    type: "quantitative",
                                    scale: { zoom: true },
                                },
                            },
                        },
                        {
                            transform: [{ type: "filter", expr: "false" }],
                            mark: "point",
                            encoding: {
                                x: { field: "x", type: "quantitative" },
                            },
                        },
                    ],
                },
                LayerView
            );
            await initializeColumnarViewData(view);

            const resolution = getRequiredScaleResolution(view, "x");
            const source = /** @type {MockLazySource} */ (view.getDataSource());

            source.requestDataForDomain([0, 10]);
            await vi.waitFor(() =>
                expect(resolution.scale.domain()).toEqual([0, 1])
            );

            await resolution.zoomTo([4, 5], 0);
            source.params.data = [{ x: 6 }, { x: 7 }];
            source.requestDataForDomain([4, 5]);
            await vi.waitFor(() =>
                expect(
                    Array.from(view.children[0].getDataReadout().getData())[0].x
                ).toBe(6)
            );

            expect(resolution.scale.domain()).toEqual([4, 5]);
            expect(resolution.zoomExtent).toEqual([0, 1]);
        } finally {
            unregister();
        }
    });

    test("data publication skips animation for non-zoomable index scales", async () => {
        const view = await initView(
            {
                data: { values: [{ lane: 0 }, { lane: 1 }] },
                mark: "point",
                encoding: {
                    y: {
                        field: "lane",
                        type: "index",
                        scale: { zoom: false },
                    },
                },
            },
            UnitView
        );

        const resolution = getRequiredScaleResolution(view, "y");
        const spy = vi.spyOn(view.context.animator, "transition");
        const notify = vi.fn();
        resolution.addEventListener("domain", notify);

        view.onBeforeRender();
        view.getDataSource().updateDynamicData([{ lane: 0 }, { lane: 2 }]);

        expect(spy).not.toHaveBeenCalled();
        expect(notify).toHaveBeenCalledTimes(1);
        expect(resolution.getDomain()).toEqual([0, 3]);
        spy.mockRestore();
    });

    test("categorical indexers preserve stable ordering across domain refreshes", async () => {
        const view = await initView(
            {
                data: { values: [{ data: "a" }, { data: "b" }] },
                mark: "point",
                encoding: {
                    color: { field: "data", type: "nominal" },
                },
            },
            UnitView
        );

        const resolution = getRequiredScaleResolution(view, "color");
        const scale = resolution.getScale();
        const indexer = scale.props.domainIndexer;

        const firstA = indexer("a");
        const firstB = indexer("b");
        const source = view.getDataSource();
        if (!(source instanceof InlineSource))
            throw new Error("Expected inline data.");
        source.updateDynamicData([{ data: "b" }, { data: "a" }, { data: "c" }]);

        expect(indexer("a")).toEqual(firstA);
        expect(indexer("b")).toEqual(firstB);
        expect(indexer("c")).toEqual(2);
        expect(scale.domain()).toEqual(["a", "b", "c"]);
    });

    test("explicit categorical domains define the indexer order", async () => {
        const view = await initView(
            {
                data: { values: [{ data: "b" }, { data: "a" }, { data: "c" }] },
                mark: "point",
                encoding: {
                    color: {
                        field: "data",
                        type: "nominal",
                        scale: { domain: ["a", "b", "c"] },
                    },
                },
            },
            UnitView
        );

        const scale = getRequiredScaleResolution(view, "color").getScale();
        const indexer = scale.props.domainIndexer;

        // Explicit domains should dictate the categorical index order.
        expect(indexer("a")).toEqual(0);
        expect(indexer("b")).toEqual(1);
        expect(indexer("c")).toEqual(2);
        expect(scale.domain()).toEqual(["a", "b", "c"]);
    });
});

/**
 * @param {[number, number]} scores
 * @param {number} delay
 */
function createCoordinateLookupLayer(scores, delay) {
    return {
        transform: [
            {
                type: "coordinateLookup",
                from: {
                    data: {
                        lazy: /** @type {any} */ ({
                            type: "mockLazy",
                            channel: "x",
                            delay,
                            data: [
                                { x: 0, score: scores[0] },
                                { x: 1, score: scores[1] },
                            ],
                        }),
                    },
                },
                key: "x",
                values: ["score"],
            },
        ],
        mark: "rule",
        encoding: {
            x: {
                field: "x",
                type: "quantitative",
                scale: { domain: [0, 1] },
            },
            y: { datum: 0, type: "quantitative" },
            y2: { field: "score" },
        },
    };
}
