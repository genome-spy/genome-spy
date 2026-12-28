import { describe, expect, test } from "vitest";
import {
    createHeadlessEngine,
    createHeadlessViewContext,
} from "../../../genomeSpy/headlessBootstrap.js";
import { getSpecErrorLocation } from "../../../utils/specError.js";
import Rectangle from "../../../view/layout/rectangle.js";
import {
    createAndInitialize,
    renderToLayout,
} from "../../../view/testUtils.js";
import UnitView from "../../../view/unitView.js";
import { packRows } from "../fromRows.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { createDisplace1D } from "./displace1d.js";

describe("displace1d", () => {
    test.each(["pos", "length"])(
        "reports missing %s fields at the transform property",
        async (property) => {
            const declaration = {
                type: /** @type {const} */ ("displace1d"),
                pos: "pos",
                length: 10,
                [property]: "missing",
            };
            const context = createHeadlessViewContext();
            context.getSpecOrigin = (fragment) =>
                fragment === declaration ? "/transform/0" : undefined;

            await expect(
                createHeadlessEngine(
                    {
                        data: { values: [{ pos: 0 }] },
                        transform: [declaration],
                        mark: "point",
                    },
                    { context }
                )
            ).rejects.toSatisfy((error) => {
                expect(error.message).toContain('Invalid field "missing"');
                expect(getSpecErrorLocation(error)).toEqual({
                    origin: "/transform/0",
                    path: [property],
                });
                return true;
            });
        }
    );

    test("bounds centered index marks using domain bounds minus half a band", async () => {
        const view = await createAndInitialize(
            {
                width: 120,
                height: 40,
                data: { values: [{ pos: 1 }, { pos: 1 }] },
                transform: [
                    { type: "collect", sort: { field: "pos" } },
                    {
                        type: "displace1d",
                        pos: "pos",
                        length: 60,
                        positionFactor: {
                            expr: "width * (scale('x', 1) - scale('x', 0))",
                        },
                        extent: {
                            expr: "[domain('x')[0] - 0.5, domain('x')[1] - 0.5]",
                        },
                        as: "offset",
                    },
                ],
                mark: "point",
                encoding: {
                    x: {
                        field: "pos",
                        type: "index",
                        scale: { domain: [1, 2] },
                        axis: null,
                    },
                    xOffset: {
                        field: "offset",
                        type: "quantitative",
                        scale: null,
                    },
                },
            },
            UnitView
        );
        try {
            renderToLayout(view, Rectangle.create(0, 0, 120, 40));
            const offsets = [...view.getDataReadout().getData()].map(
                (datum) => datum.offset
            );

            // Two 60-pixel intervals fill the viewport at centers 30 and 90.
            expect(offsets[0]).toBeCloseTo(0);
            expect(offsets[1]).toBeCloseTo(60);
        } finally {
            view.disposeSubtree();
        }
    });

    test("reacts through a sorted collector without affecting a data-driven domain", async () => {
        /** @type {import("../../../spec/view.js").UnitSpec} */
        const spec = {
            width: 200,
            height: 100,
            data: { values: [{ pos: 100 }, { pos: 11 }, { pos: 10 }] },
            transform: [
                {
                    type: "collect",
                    sort: { field: "pos", order: "ascending" },
                },
                {
                    type: "displace1d",
                    pos: "pos",
                    length: 20,
                    positionFactor: {
                        expr: "width * (scale('x', 1) - scale('x', 0))",
                    },
                    extent: [9.5, 100.5],
                    as: "offset",
                },
            ],
            mark: "point",
            encoding: {
                x: {
                    field: "pos",
                    type: "quantitative",
                    scale: { zoom: true },
                },
                xOffset: {
                    field: "offset",
                    type: "quantitative",
                    scale: null,
                },
            },
        };
        const view = await createAndInitialize(spec, UnitView);
        renderToLayout(view, Rectangle.create(0, 0, 200, 100));

        const resolution = view.getScaleResolution("x");
        const initialDomain = resolution.getScale().domain();
        expect(initialDomain[0]).toBeLessThanOrEqual(10);
        expect(initialDomain[1]).toBeGreaterThanOrEqual(100);
        const initialPlacement = [...view.getDataReadout().getData()];
        expect(initialPlacement.map((datum) => datum.pos)).toEqual([
            10, 11, 100,
        ]);
        expect(initialPlacement.some((datum) => datum.offset != 0)).toBe(true);

        const zoomPromise = resolution.zoomTo([0, 10], false);
        const zoomedPlacement = [...view.getDataReadout().getData()];
        expect(zoomedPlacement.map((datum) => datum.offset)).toEqual([0, 0, 0]);
        await zoomPromise;
    });

    test("reacts to expression-backed placement parameters", async () => {
        const view = await createAndInitialize(
            {
                data: { values: [{ pos: 0.8 }, { pos: 0.9 }] },
                params: [
                    { name: "factor", value: 100 },
                    { name: "length", value: 20 },
                    { name: "extent", value: [0, 1] },
                ],
                transform: [
                    {
                        type: "displace1d",
                        pos: "pos",
                        positionFactor: { expr: "factor" },
                        length: { expr: "length" },
                        extent: { expr: "extent" },
                    },
                ],
                mark: "point",
            },
            UnitView
        );
        const readOffsets = () =>
            Array.from(
                view.getDataReadout().getData(),
                (datum) => datum.displacement
            );

        expect(readOffsets()).toEqual([-10, 0]);

        view.paramRuntime.setValue("extent", [0, 2]);
        await view.paramRuntime.whenPropagated();
        expect(readOffsets()).toEqual([-5, 5]);

        view.paramRuntime.setValue("length", 14);
        await view.paramRuntime.whenPropagated();
        expect(readOffsets()).toEqual([-2, 2]);

        view.paramRuntime.setValue("factor", 300);
        await view.paramRuntime.whenPropagated();
        expect(readOffsets()).toEqual([0, 0]);
    });

    test("rejects missing positions and lengths before placement", () => {
        const operator = createDisplace1D({
            type: "displace1d",
            pos: "pos",
            length: "length",
        });
        expect(() => runRows(operator, [{ pos: null, length: 2 }])).toThrow(
            "positions must be finite"
        );
        expect(() => runRows(operator, [{ pos: 0, length: "" }])).toThrow(
            "lengths must be finite"
        );
    });

    test("uses one and displacement as grammar defaults", () => {
        const operator = createDisplace1D({
            type: "displace1d",
            pos: "pos",
            length: 2,
        });

        expect(runRows(operator, [{ pos: 0 }, { pos: 1 }])).toEqual([
            { pos: 0, displacement: -0.5 },
            { pos: 1, displacement: 0.5 },
        ]);
    });

    test("scales and normalizes the extent for a negative position factor", () => {
        const operator = createDisplace1D({
            type: "displace1d",
            pos: "pos",
            length: 20,
            positionFactor: -100,
            extent: [0, 1],
        });

        expect(runRows(operator, [{ pos: 0.1 }, { pos: 0 }])).toEqual([
            { pos: 0.1, displacement: -20 },
            { pos: 0, displacement: -10 },
        ]);
    });

    test.each([
        [{ length: -1 }, "length must be a finite non-negative number"],
        [
            { positionFactor: Infinity },
            "positionFactor must be a finite number",
        ],
        [
            { extent: /** @type {[number, number]} */ ([1, 0]) },
            "extent must contain finite ascending bounds",
        ],
    ])("rejects invalid placement parameters %j", (parameters, message) => {
        const operator = createDisplace1D({
            type: "displace1d",
            pos: "pos",
            length: 10,
            ...parameters,
        });

        expect(() => runRows(operator, [{ pos: 0 }])).toThrow(message);
    });
});

test("solves selected and dense blocks together using per-row lengths", () => {
    const selected = {
        ...packRows(
            [
                { pos: 99, length: 4 },
                { pos: 1, length: 4 },
            ],
            "first"
        ),
        selection: Uint32Array.of(1),
    };
    const dense = packRows([{ pos: 2, length: 4 }], "second");
    const displace = createDisplace1D({
        type: "displace1d",
        pos: "pos",
        length: "length",
    });

    const result = displace.run(
        [{ key: null, blocks: [selected, dense] }],
        {},
        {}
    );
    expect(result[0].blocks[0].columns.pos).toBe(selected.columns.pos);
    expect(readRows(result)).toEqual([
        { pos: 1, length: 4, displacement: -1.5 },
        { pos: 2, length: 4, displacement: 1.5 },
    ]);
});
