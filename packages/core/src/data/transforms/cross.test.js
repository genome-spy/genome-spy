import { expect, test, vi } from "vitest";
import { createHeadlessEngine } from "../../view/testUtils.js";

test("loads and preprocesses a generated foreign relation", async () => {
    const { view, context } = await createHeadlessEngine({
        data: { values: [{ x: 1 }, { x: 2 }] },
        transform: [
            {
                type: "cross",
                from: {
                    data: {
                        sequence: { start: 10, stop: 13, as: "y" },
                    },
                    transform: [
                        {
                            type: "formula",
                            expr: "datum.y * 2",
                            as: "doubled",
                        },
                    ],
                },
            },
        ],
        mark: "point",
        encoding: {
            x: { field: "x", type: "quantitative" },
            y: { field: "y", type: "quantitative" },
        },
    });

    expect(
        [...view.getDataReadout().getData()].map(({ x, y, doubled }) => ({
            x,
            y,
            doubled,
        }))
    ).toEqual([
        { x: 1, y: 10, doubled: 20 },
        { x: 1, y: 11, doubled: 22 },
        { x: 1, y: 12, doubled: 24 },
        { x: 2, y: 10, doubled: 20 },
        { x: 2, y: 11, doubled: 22 },
        { x: 2, y: 12, doubled: 24 },
    ]);
    expect(context.dataFlow.dataSources).toHaveLength(2);

    view.disposeSubtree();
    expect(context.dataFlow.dataSources).toHaveLength(0);
    expect(Array.from(context.columnarBinding.debugNodes())).toEqual([]);
});

test("rejects lazy foreign data and nested side-input transforms", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
        await expect(
            createHeadlessEngine({
                data: { values: [{ x: 1 }] },
                transform: [
                    {
                        type: "cross",
                        from: {
                            data: /** @type {any} */ ({
                                lazy: { type: "axisTicks", channel: "x" },
                            }),
                        },
                    },
                ],
                mark: "point",
                encoding: {
                    x: { field: "x", type: "quantitative" },
                },
            })
        ).rejects.toThrow(/cannot use lazy foreign data/i);

        await expect(
            createHeadlessEngine({
                data: { values: [{ x: 1 }] },
                transform: [
                    {
                        type: "cross",
                        from: {
                            data: { values: [{ y: 2 }] },
                            transform: [
                                {
                                    type: "cross",
                                    from: {
                                        data: { values: [{ z: 3 }] },
                                    },
                                },
                            ],
                        },
                    },
                ],
                mark: "point",
                encoding: {
                    x: { field: "x", type: "quantitative" },
                },
            })
        ).rejects.toThrow(
            /Transforms with side inputs cannot be used in a side-input transform pipeline/
        );
    } finally {
        warn.mockRestore();
    }
});
