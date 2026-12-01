// @ts-check
import { describe, expect, test } from "vitest";

import ViewParamRuntime from "@genome-spy/core/paramRuntime/viewParamRuntime.js";
import { createAccessor } from "@genome-spy/core/encoder/accessor.js";
import { snapshot } from "@genome-spy/core/data/columnar/collector.js";
import { packRows } from "@genome-spy/core/data/columnar/fromRows.js";
import ColumnarReadout from "@genome-spy/core/data/columnarReadout.js";
import { createIntervalSelection } from "@genome-spy/core/selection/selection.js";

import { createViewAttributeAccessor } from "./attributeAccessors.js";

const createViewAttributeAccessorAny = /** @type {any} */ (
    createViewAttributeAccessor
);

/**
 * @param {object} options
 * @param {Array<Record<string, import("@genome-spy/core/spec/channel.js").Scalar>>} options.data
 * @param {import("@genome-spy/core/types/encoder.js").Accessor} options.xAccessor
 * @param {import("@genome-spy/core/types/encoder.js").Accessor} [options.x2Accessor]
 * @param {import("@genome-spy/core/spec/channel.js").Type} [options.xType]
 * @param {string} [options.scaleType]
 * @param {string} [options.hitTestMode]
 * @param {object} [options.root]
 */
function createView({
    data,
    xAccessor,
    x2Accessor,
    xType = "quantitative",
    scaleType = "linear",
    hitTestMode = "intersects",
    root,
}) {
    const readout = new ColumnarReadout();
    readout.install({
        status: "ready",
        snapshot: snapshot(
            [{ key: ["sample-1"], blocks: [packRows(data)] }],
            1
        ),
    });
    return {
        getEncoding: () => ({ x: { type: xType } }),
        getScaleResolution: () => ({ getScale: () => ({ type: scaleType }) }),
        getDataReadout: () => readout,
        getDataAccessor: (channel) => {
            if (channel === "x") {
                return xAccessor;
            } else if (channel === "x2") {
                return x2Accessor;
            }
        },
        getLayoutAncestors: () => (root ? [root] : []),
        mark: { defaultHitTestMode: hitTestMode },
    };
}

describe("createViewAttributeAccessor", () => {
    test("treats equal x and x2 accessors as point features", () => {
        const paramRuntime = new ViewParamRuntime(() => undefined);
        const xAccessor = createAccessor("x", { field: "pos" }, paramRuntime);
        const x2Accessor = createAccessor("x2", { field: "pos" }, paramRuntime);
        const view = createView({
            data: [{ pos: 5, value: 10 }],
            xAccessor,
            x2Accessor,
        });

        const accessor = createViewAttributeAccessorAny(view, {
            view: "test",
            field: "value",
            interval: [5, 5],
            aggregation: { op: "weightedMean" },
        });

        expect(accessor("sample-1")).toBe(10);
    });

    test("resolves selection-backed intervals via param selector", () => {
        const rootViewParamRuntime = new ViewParamRuntime(() => undefined);
        const setBrush = rootViewParamRuntime.registerParam({
            name: "brush",
            select: { type: "interval", encodings: ["x"] },
        });
        const brush = createIntervalSelection(["x"]);
        brush.intervals.x = [4, 6];
        setBrush(brush);

        const root = {
            paramRuntime: rootViewParamRuntime,
            visit: (visitor) => visitor(root),
            getDataAncestors: () => [root],
        };

        const paramRuntime = new ViewParamRuntime(() => undefined);
        const xAccessor = createAccessor("x", { field: "pos" }, paramRuntime);
        const x2Accessor = createAccessor("x2", { field: "pos" }, paramRuntime);

        const view = createView({
            data: [
                { pos: 4, value: 10 },
                { pos: 7, value: 20 },
            ],
            xAccessor,
            x2Accessor,
            root,
        });

        const accessor = createViewAttributeAccessorAny(view, {
            view: "test",
            field: "value",
            interval: {
                type: "selection",
                selector: { scope: [], param: "brush" },
            },
            aggregation: { op: "count" },
        });

        expect(accessor("sample-1")).toBe(1);
    });

    test("throws on accessor call for selection-backed intervals when selection is empty", () => {
        const rootViewParamRuntime = new ViewParamRuntime(() => undefined);
        rootViewParamRuntime.registerParam({
            name: "brush",
            select: { type: "interval", encodings: ["x"] },
        });

        const root = {
            paramRuntime: rootViewParamRuntime,
            visit: (visitor) => visitor(root),
            getDataAncestors: () => [root],
        };

        const paramRuntime = new ViewParamRuntime(() => undefined);
        const xAccessor = createAccessor("x", { field: "pos" }, paramRuntime);
        const x2Accessor = createAccessor("x2", { field: "pos" }, paramRuntime);

        const view = createView({
            data: [{ pos: 4, value: 10 }],
            xAccessor,
            x2Accessor,
            root,
        });

        const accessor = createViewAttributeAccessorAny(view, {
            view: "test",
            field: "value",
            interval: {
                type: "selection",
                selector: { scope: [], param: "brush" },
            },
            aggregation: { op: "count" },
        });

        expect(() => accessor("sample-1")).toThrow("is empty");
    });

    test("supports categorical point queries without interval aggregation", () => {
        const paramRuntime = new ViewParamRuntime(() => undefined);
        const xAccessor = createAccessor(
            "x",
            { field: "category" },
            paramRuntime
        );
        const view = createView({
            data: [
                { category: "A", value: 10 },
                { category: "B", value: 20 },
            ],
            xAccessor,
            x2Accessor: undefined,
            xType: "nominal",
            scaleType: "band",
        });

        const accessor = createViewAttributeAccessorAny(view, {
            view: "test",
            field: "value",
            locus: "B",
        });

        expect(accessor("sample-1")).toBe(20);
    });

    test("filters features before count interval aggregation with an expression position", () => {
        const paramRuntime = new ViewParamRuntime(() => undefined);
        const xAccessor = createAccessor(
            "x",
            { expr: "datum.pos" },
            paramRuntime
        );
        const view = createView({
            data: [
                { pos: 4, value: 10, consequence: "missense" },
                { pos: 5, value: 20, consequence: "frameshift" },
                { pos: 6, value: 30, consequence: "frameshift" },
                { pos: 8, value: 40, consequence: "frameshift" },
            ],
            xAccessor,
        });

        const accessor = createViewAttributeAccessorAny(view, {
            view: "test",
            field: "value",
            interval: [4, 6],
            aggregation: { op: "count" },
            featureFilter: {
                field: "consequence",
                operator: "eq",
                value: "frameshift",
            },
        });

        expect(accessor("sample-1")).toBe(2);
    });

    test.each([
        ["intersects", 63.75],
        ["endpoints", 30],
        ["encloses", 20],
    ])("weights ranged features in %s mode", (hitTestMode, expected) => {
        const paramRuntime = new ViewParamRuntime(() => undefined);
        const view = createView({
            data: [
                { pos: 0, end: 10, value: 100 },
                { pos: 2, end: 5, value: 10 },
                { pos: 5, end: 7, value: 20 },
                { pos: 7, end: 12, value: 60 },
                { pos: 6, end: 7 },
            ],
            xAccessor: createAccessor("x", { field: "pos" }, paramRuntime),
            x2Accessor: createAccessor("x2", { field: "end" }, paramRuntime),
            hitTestMode,
        });
        const accessor = createViewAttributeAccessorAny(view, {
            view: "test",
            field: "value",
            interval: [8, 4],
            aggregation: { op: "weightedMean" },
        });

        expect(accessor("sample-1")).toBe(expected);
    });

    test("count interval aggregation ignores missing field values", () => {
        const paramRuntime = new ViewParamRuntime(() => undefined);
        const xAccessor = createAccessor("x", { field: "pos" }, paramRuntime);
        const view = createView({
            data: [
                { pos: 4, value: 10 },
                { pos: 5, value: null },
                { pos: 6 },
                { pos: 7, value: 20 },
            ],
            xAccessor,
        });

        const accessor = createViewAttributeAccessorAny(view, {
            view: "test",
            field: "value",
            interval: [4, 7],
            aggregation: { op: "count" },
        });

        expect(accessor("sample-1")).toBe(2);
    });

    test("item count interval aggregation counts features without field values", () => {
        const paramRuntime = new ViewParamRuntime(() => undefined);
        const xAccessor = createAccessor("x", { field: "pos" }, paramRuntime);
        const view = createView({
            data: [
                { pos: 4, consequence: "missense" },
                { pos: 5, consequence: "frameshift" },
                { pos: 6, consequence: "frameshift" },
                { pos: 8, consequence: "frameshift" },
            ],
            xAccessor,
        });

        const accessor = createViewAttributeAccessorAny(view, {
            view: "test",
            field: "Items",
            interval: [4, 6],
            aggregation: { op: "itemCount" },
            featureFilter: {
                field: "consequence",
                operator: "eq",
                value: "frameshift",
            },
        });

        expect(accessor("sample-1")).toBe(2);
    });

    test("returns undefined for non-count interval aggregation when no features match the filter", () => {
        const paramRuntime = new ViewParamRuntime(() => undefined);
        const xAccessor = createAccessor("x", { field: "pos" }, paramRuntime);
        const view = createView({
            data: [
                { pos: 4, value: 10, consequence: "missense" },
                { pos: 5, value: 20, consequence: "missense" },
            ],
            xAccessor,
        });

        const accessor = createViewAttributeAccessorAny(view, {
            view: "test",
            field: "value",
            interval: [4, 6],
            aggregation: { op: "max" },
            featureFilter: {
                field: "consequence",
                operator: "eq",
                value: "frameshift",
            },
        });

        expect(accessor("sample-1")).toBeUndefined();
    });

    test("supports quantitative feature filters in interval aggregation", () => {
        const paramRuntime = new ViewParamRuntime(() => undefined);
        const xAccessor = createAccessor("x", { field: "pos" }, paramRuntime);
        const view = createView({
            data: [
                { pos: 4, value: 10, cadd: 8 },
                { pos: 5, value: 20, cadd: 21 },
                { pos: 6, value: 30, cadd: 18 },
            ],
            xAccessor,
        });

        const accessor = createViewAttributeAccessorAny(view, {
            view: "test",
            field: "value",
            interval: [4, 6],
            aggregation: { op: "max" },
            featureFilter: {
                field: "cadd",
                operator: "gte",
                value: 10,
            },
        });

        expect(accessor("sample-1")).toBe(30);
    });
});
