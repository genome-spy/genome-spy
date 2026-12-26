import { describe, expect, onTestFinished, test, vi } from "vitest";
import { compileExpression } from "../../../paramRuntime/expressionCompiler.js";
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
import { createDisplace2D } from "./displace2d.js";

/** @type {import("../../../spec/transform.js").Displace2DParams} */
const spec = {
    type: "displace2d",
    x: "x",
    y: "y",
    width: 10,
    height: 10,
};

const viewport = {
    xScale: (/** @type {number} */ value) => value,
    yScale: (/** @type {number} */ value) => value,
    xAxisLength: 2000,
    yAxisLength: 2000,
};

const anchors = [
    { x: 0.5, y: 0.5 },
    { x: 0.5, y: 0.5 },
];

/** @param {Record<string, unknown>[]} rows */
function offsets(rows) {
    return rows.map(({ xDisplacement, yDisplacement }) => [
        Number(xDisplacement),
        Number(yDisplacement),
    ]);
}

/** @param {number[][]} values @param {number} width @param {number} height */
function expectPairSeparated(values, width, height) {
    expect(
        Math.abs(values[0][0] - values[1][0]) >= width ||
            Math.abs(values[0][1] - values[1][1]) >= height
    ).toBe(true);
}

describe("displace2d", () => {
    test.each([
        "x",
        "y",
        "key",
        "width",
        "height",
        "anchorWidth",
        "anchorHeight",
    ])(
        "reports missing %s fields at the transform property",
        async (property) => {
            const declaration = {
                type: /** @type {const} */ ("displace2d"),
                x: "x",
                y: "y",
                width: 10,
                height: 10,
                [property]: "missing",
            };
            const context = createHeadlessViewContext();
            context.getSpecOrigin = (fragment) =>
                fragment === declaration ? "/transform/0" : undefined;
            const onError = (context.reportError = vi.fn());
            const { view } = await createHeadlessEngine(
                {
                    data: { values: [{ x: 0.5, y: 0.5 }] },
                    transform: [declaration],
                    mark: "point",
                    encoding: {
                        x: {
                            field: "x",
                            type: "quantitative",
                            scale: { domain: [0, 1] },
                        },
                        y: {
                            field: "y",
                            type: "quantitative",
                            scale: { domain: [0, 1] },
                        },
                    },
                },
                { context }
            );

            try {
                // Placement reads fields during replay after scale layout is available.
                renderToLayout(view, Rectangle.create(0, 0, 100, 100));
                view.handleBroadcast({ type: "layoutComputed" });
                expect(() => view.paramRuntime.flushNow()).toThrow(
                    'Invalid field "missing"'
                );
                expect(onError).toHaveBeenCalledOnce();
                expect(getSpecErrorLocation(onError.mock.calls[0][0])).toEqual({
                    origin: "/transform/0",
                    path: [property],
                });
            } finally {
                view.disposeSubtree();
            }
        }
    );

    test("uses data-driven domains and reacts to zoom", async () => {
        /** @type {import("../../../spec/view.js").UnitSpec} */
        const spec = {
            width: 200,
            height: 100,
            data: {
                values: [
                    { x: 100, y: 0 },
                    { x: 11, y: 0 },
                    { x: 10, y: 0 },
                ],
            },
            transform: [
                {
                    type: "collect",
                    sort: { field: "x", order: "ascending" },
                },
                {
                    type: "displace2d",
                    x: "x",
                    y: "y",
                    width: 20,
                    height: 20,
                    as: ["dx", "dy"],
                },
            ],
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { zoom: true },
                },
                y: { field: "y", type: "quantitative" },
                xOffset: { field: "dx", type: "quantitative", scale: null },
                yOffset: { field: "dy", type: "quantitative", scale: null },
            },
        };
        const view = await createAndInitialize(spec, UnitView);
        renderToLayout(view, Rectangle.create(0, 0, 200, 100));
        view.handleBroadcast({ type: "layoutComputed" });
        await Promise.resolve();

        const resolution = view.getScaleResolution("x");
        const initialDomain = resolution.getScale().domain();
        expect(initialDomain[0]).toBeLessThanOrEqual(10);
        expect(initialDomain[1]).toBeGreaterThanOrEqual(100);

        const initialPlacement = [...view.getDataReadout().getData()];
        expect(initialPlacement.map((datum) => datum.x)).toEqual([10, 11, 100]);
        expect(
            initialPlacement.some((datum) => datum.dx != 0 || datum.dy != 0)
        ).toBe(true);

        const zoomPromise = resolution.zoomTo([9.5, 11.5], false);
        await view.paramRuntime.whenPropagated();
        await Promise.resolve();
        const zoomedPlacement = [...view.getDataReadout().getData()];
        expect(
            zoomedPlacement.slice(0, 2).map(({ dx, dy }) => [dx, dy])
        ).toEqual([
            [0, 0],
            [0, 0],
        ]);
        expect([zoomedPlacement[2].dx, zoomedPlacement[2].dy]).toEqual([0, 0]);
        expect(zoomedPlacement[0]).not.toBe(initialPlacement[0]);
        await zoomPromise;
    });

    test("maps positions through view scales and reacts to zoom", async () => {
        /** @type {import("../../../spec/view.js").UnitSpec} */
        const spec = {
            width: 200,
            height: 100,
            data: {
                values: [
                    { x: 4.9, y: 5 },
                    { x: 5.1, y: 5 },
                ],
            },
            transform: [
                {
                    type: "displace2d",
                    x: "x",
                    y: "y",
                    width: 10,
                    height: 10,
                    as: ["dx", "dy"],
                },
            ],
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
                    scale: { domain: [0, 10] },
                },
                xOffset: { field: "dx", type: "quantitative", scale: null },
                yOffset: { field: "dy", type: "quantitative", scale: null },
            },
        };
        const view = await createAndInitialize(spec, UnitView);
        renderToLayout(view, Rectangle.create(0, 0, 200, 100));
        view.handleBroadcast({ type: "layoutComputed" });
        await Promise.resolve();

        expect(
            [...view.getDataReadout().getData()].some(
                ({ dx, dy }) => dx != 0 || dy != 0
            )
        ).toBe(true);

        const resolution = view.getScaleResolution("x");
        const zoomPromise = resolution.zoomTo([4, 6], false);
        await view.paramRuntime.whenPropagated();
        expect(
            [...view.getDataReadout().getData()].map(({ dx, dy }) => [dx, dy])
        ).toEqual([
            [0, 0],
            [0, 0],
        ]);
        await zoomPromise;

        renderToLayout(view, Rectangle.create(0, 0, 40, 100));
        view.handleBroadcast({ type: "layoutComputed" });
        await Promise.resolve();
        expect(
            [...view.getDataReadout().getData()].some(
                ({ dx, dy }) => dx != 0 || dy != 0
            )
        ).toBe(true);
    });

    test("places categorical positions at band centers", async () => {
        const view = await createAndInitialize(
            {
                width: 100,
                height: 100,
                data: { values: [{ x: "category", y: "category" }] },
                transform: [
                    {
                        type: "displace2d",
                        x: "x",
                        y: "y",
                        width: 20,
                        height: 20,
                        as: ["dx", "dy"],
                    },
                ],
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "nominal",
                        scale: { type: "band" },
                    },
                    y: {
                        field: "y",
                        type: "nominal",
                        scale: { type: "band" },
                    },
                },
            },
            UnitView
        );
        renderToLayout(view, Rectangle.create(0, 0, 100, 100));
        view.handleBroadcast({ type: "layoutComputed" });
        await view.paramRuntime.whenPropagated();

        expect([...view.getDataReadout().getData()][0]).toMatchObject({
            dx: 0,
            dy: 0,
        });
    });

    test("gives off-viewport data zero offsets with nonlinear scales", async () => {
        /** @type {import("../../../spec/view.js").UnitSpec} */
        const spec = {
            width: 200,
            height: 100,
            data: { values: [{ x: 1000, y: 5 }] },
            transform: [
                {
                    type: "displace2d",
                    x: "x",
                    y: "y",
                    width: 20,
                    height: 20,
                    as: ["dx", "dy"],
                },
            ],
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    scale: { type: "log", domain: [1, 100], reverse: true },
                },
                y: {
                    field: "y",
                    type: "quantitative",
                    scale: { domain: [0, 10] },
                },
                xOffset: { field: "dx", type: "quantitative", scale: null },
                yOffset: { field: "dy", type: "quantitative", scale: null },
            },
        };
        const view = await createAndInitialize(spec, UnitView);
        renderToLayout(view, Rectangle.create(0, 0, 200, 100));
        view.handleBroadcast({ type: "layoutComputed" });
        await Promise.resolve();

        const datum = [...view.getDataReadout().getData()][0];
        expect(datum.dx).toBe(0);
        expect(datum.dy).toBe(0);
    });

    test.each([false, true])(
        "gives off-viewport data zero offsets with reverse=%s y scales",
        async (reverse) => {
            /** @type {import("../../../spec/view.js").UnitSpec} */
            const spec = {
                width: 200,
                height: 100,
                data: { values: [{ x: 5, y: 20 }] },
                transform: [
                    {
                        type: "displace2d",
                        x: "x",
                        y: "y",
                        width: 20,
                        height: 20,
                        as: ["dx", "dy"],
                    },
                ],
                mark: "point",
                encoding: {
                    x: {
                        field: "x",
                        type: "quantitative",
                        scale: { domain: [0, 10] },
                    },
                    y: {
                        field: "y",
                        type: "quantitative",
                        scale: { domain: [0, 10], reverse },
                    },
                    xOffset: {
                        field: "dx",
                        type: "quantitative",
                        scale: null,
                    },
                    yOffset: {
                        field: "dy",
                        type: "quantitative",
                        scale: null,
                    },
                },
            };
            const view = await createAndInitialize(spec, UnitView);
            renderToLayout(view, Rectangle.create(0, 0, 200, 100));
            view.handleBroadcast({ type: "layoutComputed" });
            await Promise.resolve();

            const datum = [...view.getDataReadout().getData()][0];
            expect(datum.dx).toBe(0);
            expect(datum.dy).toBe(0);
        }
    );

    test("places labels across file blocks within each facet", () => {
        const table = [
            {
                key: ["first"],
                blocks: [
                    packRows([{ ...anchors[0], id: "a" }], "a.json"),
                    packRows([{ ...anchors[0], id: "b" }], "b.json"),
                ],
            },
            { key: ["empty"], blocks: [] },
            {
                key: ["second"],
                blocks: [packRows([{ ...anchors[0], id: "c" }], "a.json")],
            },
        ];
        const result = createDisplace2D(spec).run(table, { viewport }, {});

        expect(result.map((facet) => facet.key)).toEqual([
            ["first"],
            ["empty"],
            ["second"],
        ]);
        expect(
            result.map((facet) => facet.blocks.map(({ file }) => file))
        ).toEqual([["a.json", "b.json"], [], ["a.json"]]);
        const first = readRows([result[0]]);
        expect(first.map(({ id }) => id)).toEqual(["a", "b"]);
        expectPairSeparated(offsets(first), 10, 10);
        expect(offsets(readRows([result[2]]))).toEqual([[0, 0]]);
    });

    test("keeps off-screen rows in place across repeated selected blocks", () => {
        const block = {
            ...packRows([anchors[0], { x: -1, y: 0.5 }]),
            selection: Uint32Array.of(1, 0),
        };
        /** @type {import("../table.js").Table} */
        const table = [{ key: null, blocks: [block, block] }];
        const result = createDisplace2D(spec).run(table, { viewport }, {});
        const [outsideA, a, outsideB, b] = offsets(readRows(result));
        expect([outsideA, outsideB]).toEqual([
            [0, 0],
            [0, 0],
        ]);
        expectPairSeparated([a, b], 10, 10);
    });

    test("reads collision and anchor dimensions from fields", () => {
        const collision = createDisplace2D({
            ...spec,
            width: "width",
            height: "height",
        });
        const rows = runRows(
            collision,
            anchors.map((row) => ({ ...row, width: 20, height: 12 })),
            { viewport }
        );
        expectPairSeparated(offsets(rows), 20, 12);

        const avoid = createDisplace2D({
            ...spec,
            anchorWidth: "aw",
            anchorHeight: "ah",
        });
        const [[dx, dy]] = offsets(
            runRows(avoid, [{ ...anchors[0], aw: 4, ah: 4 }], { viewport })
        );
        expect(Math.abs(dx) >= 7 || Math.abs(dy) >= 7).toBe(true);
    });

    test("rejects invalid or duplicate keys and preserves the key field", () => {
        const operator = createDisplace2D({ ...spec, key: "id" });
        expect(() =>
            runRows(operator, [{ ...anchors[0], id: {} }], { viewport })
        ).toThrow("keys must be strings or finite numbers");
        expect(() =>
            runRows(
                operator,
                anchors.map((row) => ({ ...row, id: "a" })),
                { viewport }
            )
        ).toThrow("key must be unique");
        expect(() =>
            createDisplace2D({ ...spec, key: "id", as: ["id", "dy"] })
        ).toThrow("preserve the key");
    });

    test.each([0, Infinity])(
        "rejects invalid animation half-life %s",
        (animationHalfLife) => {
            const operator = createDisplace2D({ ...spec, animationHalfLife });
            expect(() => runRows(operator, anchors, { viewport })).toThrow(
                "animationHalfLife must be positive and finite"
            );
        }
    );

    test("starts fresh when unkeyed rows are replaced", () => {
        const operator = createDisplace2D(spec, undefined, "viewport", "frame");
        /** @type {import("../table.js").Table} */
        const first = [{ key: null, blocks: [packRows(anchors)] }];
        operator.run(first, { viewport, frame: 0 }, {});
        expect(operator.advance(0)).toBe(true);
        expect(
            offsets(readRows(operator.run(first, { viewport, frame: 1 }, {})))
        ).not.toEqual([
            [0, 0],
            [0, 0],
        ]);

        /** @type {import("../table.js").Table} */
        const replacement = [{ key: null, blocks: [packRows(anchors)] }];
        expect(
            offsets(
                readRows(operator.run(replacement, { viewport, frame: 1 }, {}))
            )
        ).toEqual([
            [0, 0],
            [0, 0],
        ]);
    });

    test("updates easing when the animation half-life changes", () => {
        // Fix the solver's time budget so both runs reach the same target.
        const clock = vi.spyOn(performance, "now").mockReturnValue(0);
        onTestFinished(() => clock.mockRestore());
        /** @type {import("../table.js").Table} */
        const table = [{ key: null, blocks: [packRows(anchors)] }];
        const distance = (/** @type {number} */ halfLife) => {
            const operator = createDisplace2D(
                { ...spec, animationHalfLife: { expr: "halfLife" } },
                compileExpression,
                "viewport",
                "frame"
            );
            operator.run(table, { viewport, halfLife: 60, frame: 0 }, {});
            operator.advance(0);
            const before = offsets(
                readRows(
                    operator.run(table, { viewport, halfLife, frame: 1 }, {})
                )
            )[1];
            operator.advance(1000 / 60);
            const after = offsets(
                readRows(
                    operator.run(table, { viewport, halfLife, frame: 2 }, {})
                )
            )[1];
            return Math.hypot(after[0] - before[0], after[1] - before[1]);
        };
        expect(distance(240)).toBeLessThan(distance(60));
    });

    test.each([40, 1000])(
        "eases %s-pixel labels at the same rate with 60 Hz and 120 Hz frames",
        (size) => {
            const clock = vi.spyOn(performance, "now").mockReturnValue(0);
            onTestFinished(() => clock.mockRestore());
            /** @type {import("../table.js").Table} */
            const table = [{ key: null, blocks: [packRows(anchors)] }];
            const simulate = (/** @type {number} */ rate) => {
                const operator = createDisplace2D(
                    {
                        ...spec,
                        width: { expr: "size" },
                        height: { expr: "size" },
                        animationHalfLife: 180,
                    },
                    compileExpression,
                    "viewport",
                    "frame"
                );
                let frame = 0;
                operator.run(table, { viewport, size, frame }, {});
                while (operator.needsFrame()) {
                    expect(frame).toBeLessThan(1000);
                    operator.advance((frame++ * 1000) / 60);
                }

                // Zero dimensions give the retained labels a fixed target at their anchors.
                operator.run(table, { viewport, size: 0, frame }, {});
                operator.advance(10_000);
                const displacement = () => {
                    const [, [dx, dy]] = offsets(
                        readRows(
                            operator.run(
                                table,
                                { viewport, size: 0, frame: ++frame },
                                {}
                            )
                        )
                    );
                    return Math.max(Math.abs(dx), Math.abs(dy));
                };
                const start = displacement();
                for (let i = 1; i <= rate * 0.3; i++) {
                    operator.advance(10_000 + (i * 1000) / rate);
                }
                return { start, remaining: displacement() };
            };

            const first = simulate(60);
            const second = simulate(120);
            expect(second.start).toBeCloseTo(first.start, 7);
            expect(second.remaining).toBeCloseTo(first.remaining, 7);
            expect(first.remaining).toBeCloseTo(
                size === 40
                    ? first.start * 2 ** (-300 / 180)
                    : first.start - 600 * 0.3,
                7
            );
        }
    );
});
