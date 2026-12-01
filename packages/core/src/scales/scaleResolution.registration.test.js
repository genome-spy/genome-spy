import { describe, expect, test, vi } from "vitest";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";

/** @returns {Promise<import("../view/layerView.js").default>} */
async function createLayer() {
    const { view } = await createHeadlessEngine({
        params: [{ name: "multiplier", value: 1 }],
        layer: [
            {
                name: "base",
                data: { values: [{ category: "A", value: 2 }] },
                transform: [
                    {
                        type: "formula",
                        expr: "datum.value * multiplier",
                        as: "value",
                    },
                ],
                mark: "point",
                encoding: {
                    x: {
                        field: "category",
                        type: "nominal",
                        scale: { padding: 0.1 },
                    },
                    y: { field: "value", type: "quantitative" },
                },
            },
        ],
    });
    return /** @type {import("../view/layerView.js").default} */ (view);
}

/** @type {import("../spec/view.js").UnitSpec} */
const addedLayer = {
    data: { values: [{ category: "B", value: 4 }] },
    mark: "point",
    encoding: {
        x: { field: "category", type: "nominal" },
        y: { field: "value", type: "quantitative" },
    },
};

describe("scale registration batches", () => {
    test.each(["encoding", "scales"])(
        "rejects a new viewport declaration in %s without replacing subscriptions",
        async (declaration) => {
            const view = await createLayer();
            const x = view.getScaleResolution("x");
            const y = view.getScaleResolution("y");
            const xScale = x.getScale();
            const yScale = y.getScale();
            const base = view.children[0];
            const subscribe = vi.spyOn(
                base.getDataReadout(),
                "subscribeDomainChanges"
            );
            try {
                const invalid = structuredClone(addedLayer);
                /** @type {import("../spec/view.js").LayerSpec} */
                const subtree = {
                    layer: [structuredClone(addedLayer), invalid],
                };
                const scale = /** @type {const} */ ({
                    domain: { source: "viewport" },
                });
                if (declaration === "encoding") {
                    invalid.encoding.y = {
                        field: "value",
                        type: "quantitative",
                        scale,
                    };
                } else {
                    subtree.scales = { y: scale };
                }
                await expect(view.addChildSpec(subtree)).rejects.toThrow(
                    "Cannot change the declaration of an existing shared y scale"
                );
                expect(view.children).toEqual([base]);
                expect(x.getScale()).toBe(xScale);
                expect(y.getScale()).toBe(yScale);
                expect(subscribe).not.toHaveBeenCalled();
                expect(x.getDomain()).toEqual(["A"]);
                expect(y.getDomain()).toEqual([0, 2]);

                view.paramRuntime.setValue("multiplier", 1.5);
                await view.paramRuntime.whenPropagated();
                expect(y.getDomain()).toEqual([0, 3]);

                await view.addChildSpec(structuredClone(addedLayer));
                expect(x.getDomain()).toEqual(["A", "B"]);
                expect(y.getDomain()).toEqual([0, 4]);
                await view.removeChildAt(1);
                expect(x.getDomain()).toEqual(["A"]);
                expect(y.getDomain()).toEqual([0, 3]);
            } finally {
                subscribe.mockRestore();
                view.disposeSubtree();
            }
        }
    );

    test("repeats a live declaration and merges declarations for a new subtree scale", async () => {
        const view = await createLayer();
        try {
            const first = structuredClone(addedLayer);
            const second = structuredClone(addedLayer);
            first.encoding.x = {
                field: "category",
                type: "nominal",
                scale: { padding: 0.1 },
            };
            first.encoding.y = {
                field: "value",
                type: "quantitative",
                scale: { domain: [1, 5] },
            };
            second.encoding.y = {
                field: "value",
                type: "quantitative",
                scale: { nice: false },
            };
            const inserted = await view.addChildSpec({
                resolve: { scale: { y: "excluded" }, axis: { y: "excluded" } },
                layer: [first, second],
            });
            const y = inserted.getScaleResolution("y");
            expect(inserted.getScaleResolution("x")).toBe(
                view.getScaleResolution("x")
            );
            expect(y).not.toBe(view.getScaleResolution("y"));
            expect(y.getDomain()).toEqual([1, 5]);
            expect(y.getScale().props.nice).toBe(false);
        } finally {
            view.disposeSubtree();
        }
    });
});
