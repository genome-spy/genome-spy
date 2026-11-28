import { expect, test, vi } from "vitest";
import Animator from "../utils/animator.js";
import { createTestEmbed } from "../view/embedTestUtils.js";
import Rectangle from "../view/layout/rectangle.js";
import { renderToLayout } from "../view/testUtils.js";
import ColumnarReadout from "./columnarReadout.js";
import SingleAxisLazySource from "./sources/lazy/singleAxisLazySource.js";
import { registerLazyDataSource } from "./sources/dataSourceFactory.js";

/** @typedef {import("../view/view.js").default} View */

class ControlledAnimator extends Animator {
    constructor() {
        super(() => undefined);
    }

    requestRender() {}

    /** @param {number} timestamp */
    frame(timestamp) {
        const callbacks = this.transitions.splice(0);
        for (const callback of callbacks) callback(timestamp);
    }
}

/** @param {View} root */
async function layout(root) {
    renderToLayout(root, Rectangle.create(0, 0, 160, 100));
    root.visit((view) => {
        view.handleBroadcast({ type: "layoutComputed" });
    });
    await root.paramRuntime.whenPropagated();
}

test("matches keyed displacement replay under a controlled frame clock", async () => {
    const data = [
        { id: "a", x: 0.5, y: 0.5 },
        { id: "b", x: 0.52, y: 0.5 },
    ];
    /** @type {import("../spec/root.js").RootSpec} */
    const spec = {
        data: { name: "labels" },
        datasets: { labels: data },
        width: 160,
        height: 100,
        transform: [
            {
                type: "displace2d",
                x: "x",
                y: "y",
                width: 30,
                height: 20,
                key: "id",
                as: ["dx", "dy"],
            },
        ],
        mark: "point",
        encoding: {
            x: {
                field: "x",
                type: "quantitative",
                axis: null,
                scale: { domain: [0, 1] },
            },
            y: {
                field: "y",
                type: "quantitative",
                axis: null,
                scale: { domain: [0, 1] },
            },
            xOffset: { field: "dx", type: "quantitative", scale: null },
            yOffset: { field: "dy", type: "quantitative", scale: null },
        },
    };

    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    try {
        const engines = await Promise.all(
            [false, true].map(async (columnar) => {
                const animator = new ControlledAnimator();
                const { root, views } = await createTestEmbed(
                    structuredClone(spec),
                    {
                        columnar,
                        contextOptions: { animator },
                    }
                );
                return { root, views, animator };
            })
        );
        /** @param {View} root */
        const offsets = (root) =>
            Array.from(root.getDataReadout().getData(), ({ id, dx, dy }) => ({
                id,
                dx,
                dy,
            }));

        const [row, columnar] = engines;
        const readout = columnar.root.getDataReadout();
        if (!(readout instanceof ColumnarReadout))
            throw new Error("Expected columns.");
        const bootstrap = readout.snapshot;
        await Promise.all(engines.map(({ root }) => layout(root)));
        for (const timestamp of [16, 32, 48, 64]) {
            for (const { animator } of engines) animator.frame(timestamp);
            expect(offsets(columnar.root)).toEqual(offsets(row.root));
        }

        const before = offsets(columnar.root);
        expect(before.some(({ dx, dy }) => dx !== 0 || dy !== 0)).toBe(true);
        expect(bootstrap.readRow(0)).toMatchObject({ dx: 0, dy: 0 });

        for (const { views, root } of engines) {
            views.root().datasets.set("labels", [
                { ...data[1], x: 0.54 },
                { ...data[0], x: 0.48 },
            ]);
            await root.paramRuntime.whenPropagated();
        }
        const after = offsets(columnar.root);
        expect(after).toEqual(offsets(row.root));
        for (const [i, previous] of before.entries()) {
            expect(after[1 - i].id).toBe(previous.id);
            expect(after[1 - i].dx).toBeCloseTo(previous.dx, 8);
            expect(after[1 - i].dy).toBeCloseTo(previous.dy, 8);
        }

        // A frame may already hold the placement callback when a view is removed.
        expect(columnar.animator.transitions.length).toBeGreaterThan(0);
        columnar.animator.transitions.unshift(() =>
            columnar.root.disposeSubtree()
        );
        columnar.animator.frame(80);
        expect(columnar.animator.transitions).toHaveLength(0);
        row.root.disposeSubtree();
    } finally {
        clock.mockRestore();
    }
});

test.each([false, true])(
    "fits scored labels without resetting the shared zoom (columnar: %s)",
    async (columnar) => {
        const { root, views } = await createTestEmbed(
            {
                data: {
                    values: [
                        { x: 1, score: 5, width: 8 },
                        { x: 10, score: 4, width: 8 },
                        { x: 90, score: 3, width: 8 },
                        { x: 100, score: 2, width: 8 },
                    ],
                },
                width: 160,
                height: 100,
                encoding: {
                    x: {
                        field: "x",
                        type: "index",
                        axis: null,
                        scale: { zoom: true },
                    },
                },
                layer: [
                    { mark: "point" },
                    {
                        name: "labels",
                        transform: [
                            {
                                type: "filterScoredLabels",
                                pos: "x",
                                score: "score",
                                width: "width",
                            },
                        ],
                        mark: "point",
                    },
                ],
            },
            { columnar }
        );
        const labels = views.get({ scope: [], view: "labels" });
        await layout(root);
        const read = () =>
            labels.data.read({ scope: "all", limit: 8 }).rows.map(({ x }) => x);
        expect(read()).toContain(1);

        const scale = root.getScaleResolution("x");
        await scale.zoomTo([85, 101], false);
        await root.paramRuntime.whenPropagated();
        expect(scale.getDomain()).toEqual([85, 102]);
        expect(read()).toEqual([90, 100]);
    }
);

class LookupWindowSource extends SingleAxisLazySource {
    /** @param {import("../spec/data.js").LazyDataParams} _params @param {View} view */
    constructor(_params, view) {
        super(view, "x");
    }

    onDomainChanged() {}

    /** @param {number[]} domain @param {number} start @param {number} score */
    publish(domain, start, score) {
        this.publishData([[{ start, score }]], domain);
    }
}

test.each([false, true])(
    "coordinates coverage and transformed side rows (columnar: %s)",
    async (columnar) => {
        const unregister = registerLazyDataSource(
            /** @type {(params: import("../spec/data.js").LazyDataParams) => params is import("../spec/data.js").BigWigData} */ (
                (params) =>
                    params?.type === "bigwig" && params.url === "lookup.bw"
            ),
            LookupWindowSource
        );
        try {
            const { root, context, views } = await createTestEmbed(
                {
                    data: { values: [{ pos: 2 }, { pos: 12 }] },
                    mark: "point",
                    transform: [
                        {
                            type: "coordinateLookup",
                            key: "pos",
                            values: ["score"],
                            from: {
                                data: {
                                    lazy: { type: "bigwig", url: "lookup.bw" },
                                },
                                transform: [
                                    {
                                        type: "formula",
                                        expr: "datum.start",
                                        as: "pos",
                                    },
                                ],
                            },
                        },
                    ],
                    encoding: {
                        x: {
                            field: "pos",
                            type: "index",
                            axis: null,
                            scale: {
                                domain: [0, 10],
                                zoom: { extent: [0, 30] },
                            },
                        },
                    },
                },
                { columnar }
            );
            const source = context.dataFlow.dataSources.find(
                (source) => source instanceof LookupWindowSource
            );
            if (!(source instanceof LookupWindowSource))
                throw new Error("Expected the lookup source.");
            const read = () =>
                views.root().data.read({ scope: "all", limit: 5 }).rows;

            source.publish([0, 11], 2, 3);
            await root.paramRuntime.whenPropagated();
            expect(read()).toEqual([{ pos: 2, score: 3 }]);

            const scale = root.getScaleResolution("x");
            const revision = root.getDataReadout().dataRevision;
            await scale.zoomTo([1, 8], false);
            await root.paramRuntime.whenPropagated();
            expect(root.getDataReadout().dataRevision).toBe(revision);

            await scale.zoomTo([12, 19], false);
            await root.paramRuntime.whenPropagated();
            if (columnar) expect(root.getDataReadout().completed).toBe(false);

            source.publish([12, 20], 12, 7);
            await root.paramRuntime.whenPropagated();
            expect(read()).toEqual([{ pos: 12, score: 7 }]);
        } finally {
            unregister();
        }
    }
);
