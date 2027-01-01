import { beforeAll, describe, expect, test } from "vitest";
import { generateSpecSchema } from "../../../../scripts/generateSpecSchema.mjs";
import Ajv from "ajv";

import {
    collectSharedExamplePaths,
    loadSharedExampleSpec,
} from "./exampleFiles.js";

describe("generated core schema", () => {
    /** @type {import("ts-json-schema-generator").Schema} */
    let schema;

    /** @type {import("ajv").ValidateFunction} */
    let validate;

    // Generate and compile once; the tests only read the shared schema.
    beforeAll(() => {
        schema = generateSpecSchema("core", { skipTypeCheck: true });
        validate = new Ajv.default({
            allErrors: true,
            strict: false,
            allowUnionTypes: true,
        }).compile(schema);
    }, 30000);

    test("content basis is exclusive to viewport bounds and anchors", () => {
        const view = { mark: "point", height: 100 };
        const viewportHeight = { basis: "content", maxPx: 60 };
        expect(validate({ ...view, viewportHeight })).toBe(true);
        expect(validate({ ...view, height: viewportHeight })).toBe(false);
        for (const extra of [
            { basis: "other" },
            { px: 0 },
            { grow: 1 },
            { expr: "1" },
            { step: 1 },
            { minPx: -1 },
        ]) {
            expect(
                validate({
                    ...view,
                    viewportHeight: { ...viewportHeight, ...extra },
                })
            ).toBe(false);
        }
    });

    test("config accepts names and objects in a flat list", () => {
        const view = { config: "base", mark: "point" };
        expect(
            validate({
                config: ["base", { point: { size: 5 } }],
                vconcat: [view],
            })
        ).toBe(true);
        expect(validate({ ...view, config: [["base"]] })).toBe(false);
    });

    test("generator imports accept an options object inside import", () => {
        const generator = "example.range";
        expect(
            validate({
                vconcat: [{ import: { generator, args: { start: 5 } } }],
            })
        ).toBe(true);
        expect(
            validate({ vconcat: [{ import: { generator, args: [5] } }] })
        ).toBe(false);
    });

    test("retain accepts only field definitions, a wildcard or cancellation", () => {
        const field = { field: "_id" };
        for (const retain of [field, [field, { field: "name" }], "*", null]) {
            expect(validate({ mark: "point", encoding: { retain } })).toBe(
                true
            );
        }
        for (const retain of [
            [],
            {},
            "name",
            { expr: "datum.x" },
            [field, "*"],
            { field: "x", scale: {} },
        ]) {
            expect(validate({ mark: "point", encoding: { retain } })).toBe(
                false
            );
        }
    });

    test("only direct units of linear concats can map navigation", () => {
        const connector = { mark: "link", mapNavigation: true };
        expect(validate({ vconcat: [connector] })).toBe(true);
        expect(validate({ hconcat: [{ vconcat: [connector] }] })).toBe(true);
        expect(validate(connector)).toBe(false);
        expect(validate({ vconcat: [{ layer: [connector] }] })).toBe(false);
        expect(validate({ concat: [connector] })).toBe(false);
    });

    test("ribbon end channels inherit their attachment scale", () => {
        const xEnd = { field: "end" };
        const spec = { mark: "ribbon", encoding: { xEnd } };
        expect(validate(spec)).toBe(true);
        expect(
            validate({
                ...spec,
                encoding: { xEnd: { ...xEnd, scale: { neighbor: "above" } } },
            })
        ).toBe(false);
    });

    test("ribbon boundaries cannot declare scales or map brush fields", () => {
        const scales = { xEnd: { type: "linear" } };
        expect(validate({ mark: "ribbon", scales })).toBe(false);

        const filter = {
            type: "filter",
            param: "brush",
            fields: { x: "a", x2: "b" },
        };
        expect(validate({ mark: "ribbon", transform: [filter] })).toBe(true);
        const invalid = { ...filter, fields: { x: "a", xEnd: "b" } };
        expect(validate({ mark: "ribbon", transform: [invalid] })).toBe(false);
    });

    test("neighbor references belong to positional data encodings", () => {
        const scale = { neighbor: "right" };
        const y2 = { field: "end", scale };
        expect(validate({ mark: "rule", encoding: { y2 } })).toBe(true);
        for (const encoding of [
            { yOffset: y2 },
            { color: y2 },
            { y: { value: 1, scale } },
            { y2: { field: "end", scale: { ...scale, zoom: true } } },
        ]) {
            expect(validate({ mark: "rule", encoding })).toBe(false);
        }
    });

    test.each(collectSharedExamplePaths())("validates %s", (examplePath) => {
        expect(
            validate(loadSharedExampleSpec(examplePath)),
            JSON.stringify(validate.errors, null, 2)
        ).toBe(true);
    });

    test("direct encodings can omit the data type", () => {
        expect(
            validate({
                mark: "point",
                encoding: {
                    x: { datum: 0.5, scale: null },
                    xOffset: { field: "jitterPx", scale: null },
                    size: { expr: "datum.symbolArea", scale: null },
                    fill: {
                        condition: {
                            param: "picked",
                            field: "cssColor",
                            scale: null,
                        },
                        value: "gray",
                    },
                },
            }),
            JSON.stringify(validate.errors)
        ).toBe(true);

        for (const encoding of /** @type {unknown[]} */ ([
            { xOffset: { field: "jitterPx" } },
            { size: { expr: "datum.symbolArea", scale: { type: "linear" } } },
            { shape: { field: "symbol", scale: null } },
        ])) {
            expect(validate({ mark: "point", encoding })).toBe(false);
        }
    });

    test("gradient interval bindings require one color component and encode open initial bounds", () => {
        const parameter = {
            name: "range",
            select: {
                type: "interval",
                encodings: ["color"],
                mark: {
                    opacity: { expr: "0.9" },
                    fillOpacity: { expr: "0.1" },
                    strokeWidth: { expr: "2" },
                    strokeOpacity: { expr: "1" },
                    cornerRadius: 3,
                    hatch: "diagonal",
                    shadowColor: "white",
                    shadowOpacity: 1,
                    shadowBlur: 6,
                    clip: false,
                },
            },
            bind: "legend",
            value: { color: [0.3, "Infinity"] },
        };
        const spec = (/** @type {any} */ param) => ({
            params: [param],
            mark: "point",
        });
        expect(validate(spec(parameter)), JSON.stringify(validate.errors)).toBe(
            true
        );
        for (const select of [
            { type: "interval", encodings: ["color", "fill"] },
            { type: "interval", encodings: ["x"] },
            { type: "interval", encodings: ["shape"] },
        ]) {
            expect(validate(spec({ ...parameter, select }))).toBe(false);
        }
        expect(validate(spec({ ...parameter, bind: undefined }))).toBe(false);
        expect(
            validate(
                spec({
                    ...parameter,
                    select: {
                        ...parameter.select,
                        mark: { ...parameter.select.mark, x: 0 },
                    },
                })
            )
        ).toBe(false);
    });

    test("accepts Figwig track selections and rejects invalid track and URL shapes", () => {
        const lazy = { type: "figwig", url: "signals.fw" };

        for (const selection of [
            {},
            { tracks: ["A", "B"], indexUrl: "signals.fw.fwi" },
            { tracks: [] },
            { mode: "exact" },
            { mode: "fast" },
            { maxSummaryPixels: 0 },
            { maxSummaryPixels: 4 },
            {
                tracks: { expr: "visibleSamples" },
                indexUrl: { expr: "viewIndex" },
                pixelsPerBin: { expr: "binWidth" },
                maxSummaryPixels: { expr: "summaryWidth" },
                mode: { expr: "signalMode" },
            },
        ]) {
            expect(
                validate({
                    mark: "rect",
                    data: { lazy: { ...lazy, ...selection } },
                }),
                JSON.stringify(validate.errors)
            ).toBe(true);
        }

        for (const invalid of [
            { tracks: "A" },
            { indexUrl: ["a.fwi"] },
            { tracks: [1] },
            { url: ["a.fw", "b.fw"] },
            { channel: "color" },
            { mode: "approximate" },
            { maxSummaryPixels: "4" },
        ]) {
            expect(
                validate({
                    mark: "rect",
                    data: { lazy: { ...lazy, ...invalid } },
                })
            ).toBe(false);
        }
    });

    test("categorical point projections and channel-keyed initializers have precise shapes", () => {
        const param = {
            name: "focus",
            select: { type: "point", encodings: ["color"] },
            bind: "legend",
            value: [{ color: "A" }],
        };
        const spec = { mark: "point", params: [param] };
        expect(validate(spec), JSON.stringify(validate.errors)).toBe(true);
        for (const channel of ["x", "y"]) {
            expect(
                validate({
                    ...spec,
                    params: [
                        {
                            ...param,
                            select: { type: "point", encodings: [channel] },
                            value: [{ [channel]: "A" }],
                        },
                    ],
                })
            ).toBe(true);
        }
        for (const project of [
            { color: "shape" },
            { color: { field: "state" } },
            { fill: "color" },
            { x: "x2" },
            { color: "x" },
            { x: "shape" },
            { x: "y" },
            { y: "color" },
        ]) {
            expect(
                validate({
                    ...spec,
                    encoding: {
                        opacity: {
                            condition: { param: "focus", project, value: 1 },
                            value: 0.1,
                        },
                    },
                })
            ).toBe(true);
        }
        for (const project of [
            { color: { field: 1 } },
            { encoding: "color" },
            { color: "x2" },
            { x: "size" },
        ]) {
            expect(
                validate({
                    ...spec,
                    encoding: {
                        opacity: {
                            condition: { param: "focus", project, value: 1 },
                            value: 0.1,
                        },
                    },
                })
            ).toBe(false);
        }
        for (const invalid of [
            { ...param, bind: { legend: "color" } },
            { name: "focus", select: "point", bind: "legend" },
            {
                name: "focus",
                select: { type: "interval", encodings: ["x"] },
                bind: "legend",
            },
            { ...param, select: { type: "point", encodings: [] } },
            {
                ...param,
                select: { type: "point", encodings: ["color", "shape"] },
            },
            { ...param, select: { type: "point", encodings: ["x2"] } },
            // Positional initializers must use the declared component key.
            { ...param, select: { type: "point", encodings: ["x"] } },
            { ...param, select: { type: "point", encoding: "color" } },
            { ...param, select: { type: "point", fields: ["state"] } },
            { ...param, value: [["A"]] },
            { ...param, value: [{ state: "A" }] },
            { ...param, value: [{ color: "A", shape: "B" }] },
            { ...param, value: [{ color: null }] },
        ])
            expect(validate({ ...spec, params: [invalid] })).toBe(false);
    });

    test("surround restricts plot kinds while accepting scoped and nested sides", () => {
        const spec = {
            spec: { mark: "rect" },
            surround: {
                top: [{ layer: [{ mark: "point" }] }],
                right: {
                    data: { values: [{ row: 0 }] },
                    encoding: { y: { field: "row", type: "index" } },
                    spacing: 4,
                    views: [{ import: { template: "annotation" } }],
                },
            },
            templates: { annotation: { mark: "rect" } },
        };
        expect(validate(spec), JSON.stringify(validate.errors)).toBe(true);

        for (const plot of /** @type {import("./view.js").SurroundPlotSpec[]} */ ([
            { mark: "rect" },
            { layer: [{ mark: "point" }] },
            { multiscale: [{ mark: "point" }], stops: [] },
            // Imported plot kinds are checked after expansion at runtime.
            { import: { template: "annotation" } },
        ])) {
            expect(validate({ ...spec, spec: plot })).toBe(true);
            expect(validate({ ...spec, surround: { top: [plot] } })).toBe(true);
            expect(
                validate({ ...spec, surround: { right: { views: [plot] } } })
            ).toBe(true);
        }

        const nested = { spec: { mark: "rect" }, surround: spec.surround };
        expect(validate({ ...spec, surround: { right: [nested] } })).toBe(true);
        expect(
            validate({ ...spec, surround: { right: { views: [nested] } } })
        ).toBe(true);

        for (const plot of /** @type {import("./view.js").CoreViewSpec[]} */ ([
            { hconcat: [] },
            { vconcat: [] },
            { concat: [], columns: 2 },
            { facet: { field: "row" }, spec: { mark: "rect" } },
        ])) {
            expect(validate({ ...spec, spec: plot })).toBe(false);
            expect(validate({ ...spec, surround: { top: [plot] } })).toBe(
                false
            );
            expect(
                validate({ ...spec, surround: { right: { views: [plot] } } })
            ).toBe(false);
        }

        for (const invalid of [
            { ...spec, spec: nested },
            {
                ...spec,
                surround: { right: { data: { values: [{ row: 0 }] } } },
            },
            { ...spec, surround: { top: { mark: "point" } } },
            {
                ...spec,
                surround: { right: { width: 20, views: [{ mark: "point" }] } },
            },
            { ...spec, axes: { x: {} } },
            { ...spec, viewportWidth: 100 },
        ]) {
            expect(validate(invalid)).toBe(false);
        }
    });

    test("facet options accept supported forms and reject unsupported forms", () => {
        const spec = {
            facet: { field: "group" },
            spec: { mark: "point" },
        };

        expect(validate(spec)).toBe(true);
        for (const header of /** @type {unknown[]} */ ([
            null,
            {},
            { labels: false },
            { labels: true },
            { format: ".1f" },
        ])) {
            expect(
                validate({ ...spec, facet: { field: "group", header } })
            ).toBe(true);
        }
        for (const header of [
            false,
            "none",
            { labels: "false" },
            { title: "Group" },
            { format: 1 },
        ]) {
            expect(
                validate({ ...spec, facet: { field: "group", header } })
            ).toBe(false);
        }
        for (const sort of [
            "ascending",
            "descending",
            ["B", "A"],
            [2, true],
            [],
        ]) {
            expect(validate({ ...spec, facet: { field: "group", sort } })).toBe(
                true
            );
        }
        for (const sort of /** @type {unknown[]} */ ([
            null,
            "invalid",
            { field: "x" },
            [null],
        ])) {
            expect(validate({ ...spec, facet: { field: "group", sort } })).toBe(
                false
            );
        }
        expect(
            validate({ ...spec, facet: { field: "group", title: "Group" } })
        ).toBe(true);
        expect(
            validate({
                ...spec,
                facet: { row: { field: "group", title: null } },
            })
        ).toBe(true);
        expect(
            validate({
                ...spec,
                facet: {
                    field: "group",
                    title: {
                        text: "Group",
                        orient: "bottom",
                        style: "group-title",
                    },
                },
            })
        ).toBe(true);
        expect(
            validate({ ...spec, facet: { field: "group", title: 42 } })
        ).toBe(false);
        expect(validate({ ...spec, columns: 1 })).toBe(true);
        expect(validate({ ...spec, columns: 2 })).toBe(true);
        for (const columns of [0, -1, 1.5]) {
            expect(validate({ ...spec, columns })).toBe(false);
        }
        for (const spacing of [
            0,
            10,
            {},
            { row: 0 },
            { column: 20 },
            { row: 3, column: 17 },
        ]) {
            expect(validate({ ...spec, spacing })).toBe(true);
        }
        for (const spacing of /** @type {unknown[]} */ ([
            -1,
            null,
            [],
            { row: -1 },
            { column: null },
            { row: "3" },
            { extra: 10 },
        ])) {
            expect(validate({ ...spec, spacing })).toBe(false);
        }
    });

    test("accepts viewport scale domains and rejects unknown sources and modes", () => {
        const spec = {
            data: { values: [{ x: 1, y: 2 }] },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: {
                    field: "y",
                    type: "quantitative",
                    scale: {
                        domain: {
                            source: "viewport",
                            mode: /** @type {string | undefined} */ (undefined),
                        },
                    },
                },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
        for (const mode of ["intersect", "contain"]) {
            spec.encoding.y.scale.domain.mode = mode;
            expect(validate(spec)).toBe(true);
        }
        spec.encoding.y.scale.domain.mode = "unknown";
        expect(validate(spec)).toBe(false);
        delete spec.encoding.y.scale.domain.mode;
        spec.encoding.y.scale.domain.source = "visible";
        expect(validate(spec)).toBe(false);
    });

    test("accepts zindex on views and imports", () => {
        const spec = {
            templates: {
                panel: { mark: "point", zindex: 3 },
            },
            vconcat: [
                { mark: "point", zindex: -1.5 },
                { import: { template: "panel" }, zindex: 0 },
            ],
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts collected only as a legend resolution behavior", () => {
        const baseSpec = {
            data: { values: [{ group: "A" }] },
            mark: /** @type {const} */ ("point"),
            encoding: {
                color: {
                    field: "group",
                    type: /** @type {const} */ ("nominal"),
                },
            },
        };

        expect(
            validate({
                ...baseSpec,
                resolve: { legend: { color: "collected" } },
            }),
            JSON.stringify(validate.errors, null, 2)
        ).toBe(true);
        expect(
            validate({
                ...baseSpec,
                resolve: { scale: { color: "collected" } },
            })
        ).toBe(false);
        expect(
            validate({
                ...baseSpec,
                resolve: { axis: { x: "collected" } },
            })
        ).toBe(false);
    });

    test("accepts primary offset channels and secondary offset properties", () => {
        const spec = {
            data: {
                values: [
                    { x: 1, y: 2, group: "a" },
                    { x: 2, y: 3, group: "b" },
                ],
            },
            mark: {
                type: "rule",
                x2Offset: 0,
                y2Offset: { expr: "offset" },
            },
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
                xOffset: {
                    field: "group",
                    type: "nominal",
                    scale: {
                        type: "ordinal",
                        domain: ["a", "b"],
                        range: [-4, 4],
                    },
                },
                yOffset: { value: 3 },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts structured selection predicates and rejects malformed forms", () => {
        const base = /** @type {any} */ ({
            data: { values: [{ id: 1 }] },
            mark: "point",
            encoding: {
                color: {
                    condition: {
                        test: {
                            param: { or: ["selected", "brush"] },
                            empty: false,
                        },
                        value: "blue",
                    },
                    value: "gray",
                },
            },
        });
        expect(validate(base), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );

        const condition = /** @type {any} */ (base.encoding.color.condition);
        condition.test.param.or = [];
        expect(validate(base)).toBe(false);
        condition.test.param.or = ["selected", 1];
        expect(validate(base)).toBe(false);
        condition.test.param.or = ["selected"];
        condition.empty = false;
        expect(validate(base)).toBe(false);
        delete condition.empty;
        condition.test.param = "selected";
        expect(validate(base)).toBe(true);
        condition.test.param = { or: ["selected"] };
        condition.param = "selected";
        expect(validate(base)).toBe(false);
        delete condition.param;
        condition.test = {
            selection: { or: ["selected"] },
            empty: false,
        };
        expect(validate(base)).toBe(false);
        condition.test = {
            param: { or: ["selected"] },
            empty: false,
        };
        expect(validate(base)).toBe(true);
        condition.test = {
            and: [
                { param: "selected", empty: false },
                { not: { param: "brush", project: { x: "x2" } } },
            ],
        };
        expect(validate(base), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
        condition.test.and = [];
        expect(validate(base)).toBe(false);
        condition.test.and = [{ param: "selected" }];
        condition.test.or = [{ param: "brush" }];
        expect(validate(base)).toBe(false);
        delete condition.test.or;
        condition.test.and[0].project = { x: "size" };
        expect(validate(base)).toBe(false);
        delete condition.test;
        condition.param = { or: ["selected"] };
        expect(validate(base)).toBe(false);

        delete condition.param;
        condition.test = { param: "selected" };
        base.params = [
            {
                name: "brush",
                select: { type: "interval", encodings: ["x"], fields: ["id"] },
            },
        ];
        expect(validate(base)).toBe(false);
        delete base.params[0].select.fields;
        expect(validate(base), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts restricted conditional order and rejects unsupported forms", () => {
        const base = /** @type {any} */ ({
            data: { values: [{ id: 1 }] },
            mark: "point",
            encoding: {
                order: {
                    condition: {
                        test: {
                            param: { or: ["picked", "brush"] },
                            empty: false,
                        },
                        value: 20,
                    },
                    value: 10,
                },
            },
        });

        expect(validate(base), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );

        base.encoding.order.condition = {
            param: "picked",
            value: 20,
        };
        expect(validate(base)).toBe(true);

        base.encoding.order.condition = {
            field: "id",
            value: 20,
        };
        expect(validate(base)).toBe(false);
        base.encoding.order.condition = [{ param: "picked", value: 20 }];
        expect(validate(base)).toBe(false);
        base.encoding.order = { value: { expr: "level" } };
        expect(validate(base)).toBe(false);
    });

    test("accepts unit predicates referenced by conditional encodings", () => {
        const spec = /** @type {any} */ ({
            mark: "point",
            predicates: {
                highlighted: {
                    or: [{ param: "hover", empty: false }, { param: "brush" }],
                },
            },
            encoding: {
                color: {
                    condition: { test: { ref: "highlighted" }, value: "red" },
                    value: "gray",
                },
            },
        });

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );

        spec.predicates.highlighted = { ref: "other" };
        expect(validate(spec)).toBe(false);

        spec.predicates.highlighted = { param: "hover" };
        spec.encoding.color.condition.test.empty = false;
        expect(validate(spec)).toBe(false);
    });

    test("accepts eager cross data and rejects lazy cross data", () => {
        const baseSpec = {
            data: { values: [{ x: 1 }] },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        };

        const eagerSpec = {
            ...baseSpec,
            transform: [
                {
                    type: "cross",
                    from: {
                        data: {
                            sequence: { start: 0, stop: 2, as: "y" },
                        },
                    },
                },
            ],
        };
        expect(
            validate(eagerSpec),
            JSON.stringify(validate.errors, null, 2)
        ).toBe(true);

        const lazySpec = {
            ...baseSpec,
            transform: [
                {
                    type: "cross",
                    from: {
                        data: {
                            lazy: { type: "axisTicks", channel: "x" },
                        },
                    },
                },
            ],
        };
        expect(validate(lazySpec)).toBe(false);
    });

    test("includes transform descriptions in the generated schema", () => {
        const aggregateParams =
            /** @type {{ properties: Record<string, { description?: string }> }} */ (
                schema.definitions.AggregateParams
            );
        const selectionFilterParams =
            /** @type {{ properties: Record<string, { description?: string }> }} */ (
                schema.definitions.SelectionFilterParams
            );

        // Non-obvious: the shared base interface should surface on concrete
        // transform definitions so docs and agents can describe the step.
        expect(aggregateParams.properties.description).toBeTruthy();
        expect(selectionFilterParams.properties.description).toBeTruthy();
    });

    test("accepts debounce only on reactive transforms", () => {
        const spec = /** @type {any} */ ({
            data: { values: [{ x: 1 }] },
            transform: [
                {
                    type: "formula",
                    expr: "datum.x * factor",
                    as: "y",
                    debounce: 50,
                },
            ],
            mark: "point",
            encoding: { x: { field: "y", type: "quantitative" } },
        });

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
        spec.transform[0].debounce = -1;
        expect(validate(spec)).toBe(false);
        spec.transform[0] = {
            type: "pileup",
            start: "start",
            end: "end",
            debounce: 50,
        };
        expect(validate(spec)).toBe(false);
    });

    test("accepts expression-based scaled mark property encodings", () => {
        /** @type {import("./coreSchemaRoot.js").CoreRootSpec} */
        const spec = {
            data: { values: [{ active: true }] },
            mark: "point",
            encoding: {
                color: {
                    expr: "datum.active",
                    type: "nominal",
                    scale: {
                        type: "ordinal",
                        domain: [false, true],
                        range: ["#ddd", "#333"],
                    },
                    legend: null,
                },
                opacity: {
                    expr: "datum.active",
                    type: "nominal",
                    scale: {
                        type: "ordinal",
                        domain: [false, true],
                        range: [0.2, 1],
                    },
                    legend: null,
                },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts null primary positional encodings", () => {
        /** @type {import("./coreSchemaRoot.js").CoreRootSpec} */
        const spec = {
            data: { values: [{ category: "A" }] },
            mark: "rect",
            encoding: {
                x: null,
                y: null,
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts setIntersection transform parameters", () => {
        const spec = {
            data: { values: [{ element: "A", set: "S" }] },
            transform: [
                {
                    type: "setIntersection",
                    element: "element",
                    set: "set",
                },
            ],
            mark: "point",
            encoding: {
                x: { field: "profileSize", type: "quantitative" },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts two-dimensional displacement transform parameters", () => {
        /** @type {import("./coreSchemaRoot.js").CoreRootSpec} */
        const spec = {
            data: { values: [{ x: 1, y: 2, width: 20 }] },
            transform: [
                {
                    type: "displace2d",
                    key: "x",
                    x: "x",
                    y: "y",
                    width: "width",
                    height: { expr: "fontSize" },
                    as: ["dx", "dy"],
                },
            ],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
                xOffset: { field: "dx", type: "quantitative", scale: null },
                yOffset: { field: "dy", type: "quantitative", scale: null },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("includes shared lookup options in concrete transform schemas", () => {
        const lookupParams =
            /** @type {{ properties: Record<string, unknown> }} */ (
                schema.definitions.LookupParams
            );
        const coordinateLookupParams =
            /** @type {{ properties: Record<string, unknown> }} */ (
                schema.definitions.CoordinateLookupParams
            );

        // These inherited options are part of both public transform contracts.
        for (const params of [lookupParams, coordinateLookupParams]) {
            expect(params.properties).toMatchObject({
                key: expect.any(Object),
                fields: expect.any(Object),
                values: expect.any(Object),
                as: expect.any(Object),
                default: expect.any(Object),
            });
        }
    });

    test("accepts lookup from the current input batch", () => {
        const spec = {
            data: {
                values: [
                    { id: "a", mate: "b" },
                    { id: "b", mate: "a" },
                ],
            },
            transform: [
                {
                    type: "lookup",
                    from: { source: "input" },
                    key: "id",
                    fields: "mate",
                    values: ["id"],
                    as: ["mateId"],
                },
            ],
            mark: "point",
            encoding: {
                x: { field: "id", type: "nominal" },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts initial legend configuration and channel legend properties", () => {
        const spec = {
            data: { values: [{ category: "A", value: 1 }] },
            config: {
                legend: {
                    disable: false,
                    orient: "right",
                    labelLimit: 160,
                    selectionLabel: false,
                    layout: {
                        anchor: "middle",
                        top: { direction: "horizontal" },
                    },
                },
                legendTrack: {
                    style: "track-bottom-legend",
                },
            },
            mark: "point",
            encoding: {
                x: { field: "value", type: "quantitative" },
                color: {
                    field: "category",
                    type: "nominal",
                    legend: {
                        title: "Category",
                        selectionLabel: true,
                        orient: "right",
                        style: /** @type {null} */ (null),
                    },
                },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts ruler parameter configuration", () => {
        const spec = {
            data: { values: [{ x: 1, y: 2 }] },
            params: [
                {
                    name: "cursor",
                    persist: false,
                    ruler: {
                        encodings: ["x"],
                        on: {
                            type: "mousedown",
                            filter: "event.shiftKey",
                        },
                        clear: "mouseleave",
                        disabled: false,
                        extent: "auto",
                        snap: "auto",
                        display: "center",
                        mark: {
                            stroke: "black",
                            strokeWidth: 1,
                            strokeDash: [4, 2],
                            opacity: 0.8,
                            fill: "black",
                            fillOpacity: 0.05,
                            zindex: 1,
                        },
                    },
                    value: { x: 1 },
                },
            ],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts reactive ruler styling but keeps dash patterns static", () => {
        const mark = {
            stroke: { expr: "color" },
            strokeWidth: { expr: "width" },
            opacity: { expr: "showRuler ? 0.8 : 0" },
            fill: { expr: "color" },
            fillOpacity: { expr: "alpha" },
            shadowOpacity: { expr: "alpha" },
            strokeDash: /** @type {number[] | { expr: string }} */ ([4, 2]),
        };
        const spec = {
            params: [
                {
                    name: "cursor",
                    ruler: { mark, disabled: { expr: "!trackRuler" } },
                },
            ],
            data: { values: [{ x: 1 }] },
            mark: "point",
            encoding: { x: { field: "x", type: "quantitative" } },
        };
        expect(validate(spec), JSON.stringify(validate.errors)).toBe(true);
        mark.strokeDash = { expr: "pattern" };
        expect(validate(spec)).toBe(false);
    });

    test("accepts transitioned variable parameters", () => {
        const spec = {
            data: { values: [{ x: 1, y: 2 }] },
            params: [
                {
                    name: "laneHeight",
                    value: 12,
                    bind: { input: "range", min: 2, max: 30, step: 1 },
                    transition: {
                        type: "lerp",
                        halfLife: 60,
                        epsilon: 0.02,
                    },
                },
                {
                    name: "zoomMessageOpacity",
                    expr: "laneHeight > 10 ? 1 : 0",
                    transition: { type: "lerp" },
                },
            ],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts debounced expression parameters", () => {
        const spec = {
            data: { values: [{ x: 1 }] },
            params: [
                {
                    name: "settledX",
                    expr: "x",
                    debounce: 150,
                },
            ],
            mark: "point",
            encoding: { x: { field: "x", type: "quantitative" } },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("rejects incompatible expression update policies", () => {
        const spec = {
            data: { values: [{ x: 1 }] },
            params: [
                {
                    name: "settledX",
                    expr: "x",
                    debounce: 150,
                    transition: { type: "lerp" },
                },
            ],
            mark: "point",
            encoding: { x: { field: "x", type: "quantitative" } },
        };

        expect(validate(spec)).toBe(false);

        delete spec.params[0].transition;
        spec.params[0].debounce = -1;
        expect(validate(spec)).toBe(false);
    });

    test("rejects bound expression parameters", () => {
        const spec = {
            data: { values: [{ x: 1, y: 2 }] },
            params: [
                {
                    name: "mixed",
                    expr: "1",
                    bind: { input: "range" },
                },
            ],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        };

        expect(validate(spec)).toBe(false);
    });

    test("rejects transitioned value parameters without numeric initial values", () => {
        const spec = {
            data: { values: [{ x: 1, y: 2 }] },
            params: [
                {
                    name: "laneHeight",
                    bind: { input: "range", min: 2, max: 30, step: 1 },
                    transition: { type: "lerp" },
                },
                {
                    name: "textValue",
                    value: "12",
                    transition: { type: "lerp" },
                },
            ],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        };

        expect(validate(spec)).toBe(false);
    });

    test("rejects transitions on selection parameters", () => {
        const spec = {
            data: { values: [{ x: 1, y: 2 }] },
            params: [
                {
                    name: "brush",
                    select: { type: "interval", encodings: ["x"] },
                    transition: { type: "lerp" },
                },
            ],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        };

        expect(validate(spec)).toBe(false);
    });

    test("accepts interval selection extent and expression-backed brush colors", () => {
        const spec = {
            data: { values: [{ x: 1, y: 2 }] },
            params: [
                {
                    name: "brush",
                    select: {
                        type: "interval",
                        encodings: ["x"],
                        extent: "container",
                        mark: {
                            fill: { expr: "defaultThemeColors.grid" },
                            stroke: { expr: "defaultThemeColors.foreground" },
                            fillOpacity: { expr: "0.2" },
                            cornerRadius: 3,
                            hatch: "diagonal",
                        },
                    },
                },
            ],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts data-derived and unbounded zoom extents", () => {
        const spec = {
            data: { values: [{ x: 1, y: 2 }] },
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: {
                        domain: [0, 2],
                        zoom: { extent: "data" },
                    },
                },
                y: {
                    field: "y",
                    type: "quantitative",
                    scale: {
                        domain: [1, 3],
                        zoom: { extent: "unbounded" },
                    },
                },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts arrow mark shape parameters", () => {
        const spec = {
            data: {
                values: [{ start: 8, end: 32, band: "A" }],
            },
            mark: {
                type: "arrow",
                direction: "forward",
                headShape: "triangle",
                headAngle: { expr: "45" },
                headNotchAngle: 90,
                size: { band: 0.45 },
                minSize: 1,
                stem: true,
                headWidth: 1,
                startNotch: true,
                minStemLength: { expr: "12" },
                headSpacing: 24,
                headPlacement: "inside",
                fill: "#5B8DEF",
                stroke: "black",
                strokeWidth: 1,
            },
            encoding: {
                x: { field: "start", type: "index" },
                x2: { field: "end" },
                y: { field: "band", type: "nominal" },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test("accepts arrow direction encoding", () => {
        const spec = {
            data: {
                values: [
                    { start: 20, end: 80, direction: "+" },
                    { start: 20, end: 80, direction: "-" },
                    { start: 20, end: 80, direction: "both" },
                    { start: 20, end: 80, direction: "none" },
                ],
            },
            mark: "arrow",
            encoding: {
                x: { field: "start", type: "quantitative" },
                x2: { field: "end" },
                y: { field: "direction", type: "nominal" },
                direction: {
                    field: "direction",
                    type: "nominal",
                    scale: {
                        domain: ["+", "-", "both", "none"],
                        range: ["forward", "reverse", "both", "none"],
                    },
                },
            },
        };

        expect(validate(spec), JSON.stringify(validate.errors, null, 2)).toBe(
            true
        );
    });

    test.each(["both", "none"])(
        "accepts arrow direction %s and rejects unknown directions",
        (direction) => {
            const markValueSpec = {
                data: { values: [{ start: 20, end: 80 }] },
                mark: { type: "arrow", direction },
                encoding: {
                    x: { field: "start", type: "quantitative" },
                    x2: { field: "end" },
                    direction: { value: direction },
                },
            };
            expect(
                validate(markValueSpec),
                JSON.stringify(validate.errors, null, 2)
            ).toBe(true);

            markValueSpec.mark.direction = "sideways";
            expect(validate(markValueSpec)).toBe(false);
        }
    );
});
