import { describe, expect, onTestFinished, test, vi } from "vitest";

import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import ConcatView from "./concatView.js";
import ColumnarReadout from "../data/columnarReadout.js";
import UnitView from "./unitView.js";
import View from "./view.js";
import {
    create,
    createAndInitialize,
    createTestViewContext,
} from "./testUtils.js";

class DisposableView extends View {
    /** @type {boolean} */
    disposed = false;

    /**
     * @param {string} name
     * @param {import("../types/viewContext.js").default} context
     * @param {import("./containerView.js").default} layoutParent
     * @param {import("./view.js").default} dataParent
     */
    constructor(name, context, layoutParent, dataParent) {
        /** @type {import("../spec/view.js").LayerSpec} */
        const spec = { name, layer: [] };
        super(spec, context, layoutParent, dataParent, name);
    }

    dispose() {
        super.dispose();
        this.disposed = true;
    }
}

const sharedScales = /** @type {const} */ ({
    scale: { x: "shared", color: "shared" },
});

/**
 * @param {number} x
 * @param {string} group
 * @param {import("../spec/scale.js").Scale} [colorScale]
 * @returns {import("../spec/view.js").UnitSpec}
 */
function track(x, group, colorScale) {
    return {
        data: { values: [{ x, group }] },
        mark: "point",
        encoding: {
            x: { field: "x", type: "quantitative", axis: null },
            color: {
                field: "group",
                type: "nominal",
                legend: null,
                scale: colorScale,
            },
        },
    };
}

describe("View disposal", () => {
    test("removes scale and axis resolutions for disposed unit views", async () => {
        /** @type {import("../spec/view.js").UnitSpec} */
        const spec = {
            data: {
                values: [
                    {
                        x: 1,
                        y: 2,
                    },
                ],
            },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        };

        const view = await create(spec, UnitView);

        expect(view.getScaleResolution("x")).toBeDefined();
        expect(view.getAxisResolution("x")).toBeDefined();

        view.disposeSubtree();

        expect(view.getScaleResolution("x")).toBeUndefined();
        expect(view.getAxisResolution("x")).toBeUndefined();
    });

    test("releases domain subscriptions on rebind and disposal", async () => {
        const activeListeners = new Set();
        const originalSubscribe =
            ColumnarReadout.prototype.subscribeDomainChanges;
        const subscribeSpy = vi
            .spyOn(ColumnarReadout.prototype, "subscribeDomainChanges")
            .mockImplementation(function (listener) {
                // Non-obvious: track active listeners through disposer callbacks.
                activeListeners.add(listener);
                const unregister = originalSubscribe.call(this, listener);
                return () => {
                    activeListeners.delete(listener);
                    unregister();
                };
            });

        try {
            const view = await createAndInitialize(
                {
                    data: { values: [{ x: 1 }] },
                    mark: "point",
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                    },
                },
                UnitView
            );

            try {
                expect(activeListeners.size).toBe(1);
                const previousListener = activeListeners.values().next().value;

                view.getScaleResolution("x").bindDomainInputs();
                expect(activeListeners.size).toBe(1);
                expect(activeListeners.has(previousListener)).toBe(false);
            } finally {
                view.disposeSubtree();
            }

            expect(activeListeners.size).toBe(0);
        } finally {
            subscribeSpy.mockRestore();
        }
    });

    test("releases parameter readers and selection writers after failed insertion and removal", async () => {
        const { view } = await createHeadlessEngine({
            params: [{ name: "brush" }, { name: "source", value: { x: 1 } }],
            hconcat: [{ mark: "point", data: { values: [{}] } }],
        });
        onTestFinished(() => view.disposeSubtree());
        const parent = /** @type {ConcatView} */ (view);
        const runtime = parent.paramRuntime;
        /** @type {import("../spec/view.js").UnitSpec} */
        const child = {
            params: [
                { name: "brush", select: "point", push: "outer" },
                { name: "copy", expr: "source.x" },
            ],
            data: { values: [{}] },
            mark: "point",
        };

        // Observe evaluation through the input, without inspecting graph internals.
        const read = vi.fn(() => 2);
        const updateSource = () =>
            runtime.setValue("source", {
                get x() {
                    return read();
                },
            });
        await expect(
            parent.addChildSpec({
                ...child,
                params: [...child.params, { name: "loop", expr: "loop" }],
            })
        ).rejects.toThrow(/dependency cycle/);
        expect(runtime.findSelectionCapability("brush")).toBeUndefined();
        updateSource();
        expect(read).not.toHaveBeenCalled();

        await parent.addChildSpec(child);
        expect(read).toHaveBeenCalled();
        expect(runtime.findSelectionCapability("brush")).toBeDefined();
        await parent.removeChildAt(1);
        read.mockClear();
        updateSource();
        expect(read).not.toHaveBeenCalled();
        expect(runtime.findSelectionCapability("brush")).toBeUndefined();
    });

    test("disposes replaced grid children", () => {
        const context = createTestViewContext();
        const parent = new ConcatView(
            { hconcat: [] },
            context,
            null,
            null,
            "c"
        );

        const childA = new DisposableView("a", context, parent, parent);
        const childB = new DisposableView("b", context, parent, parent);
        parent.setChildren([childA, childB]);

        const childC = new DisposableView("c", context, parent, parent);
        parent.setChildren([childC]);

        expect(childA.disposed).toBe(true);
        expect(childB.disposed).toBe(true);
        expect(childC.disposed).toBe(false);

        const childD = new DisposableView("d", context, parent, parent);
        parent.removeChildAt(0);
        parent.appendChildView(childD);

        expect(childC.disposed).toBe(true);
        expect(childD.disposed).toBe(false);
    });

    test.each([false, true])(
        "refreshes each surviving scale once during bulk disposal (later failure: %s)",
        async (fail) => {
            // Both scales outlive the nested grid's departing children.
            const { view } = await createHeadlessEngine({
                resolve: sharedScales,
                scales: { x: { type: "linear" }, color: { type: "ordinal" } },
                hconcat: [
                    track(1, "kept"),
                    {
                        vconcat: [
                            track(9, "first"),
                            track(7, "second"),
                            track(3, "last"),
                        ],
                        resolve: sharedScales,
                    },
                ],
            });
            onTestFinished(() => view.disposeSubtree());
            if (
                !(view instanceof ConcatView) ||
                !(view.children[1] instanceof ConcatView)
            )
                throw new Error("Expected a nested grid.");

            const grid = view.children[1];
            const x = view.getScaleResolution("x");
            const color = view.getScaleResolution("color");
            const observeX = vi.fn(() =>
                expect(x.getDomain()).toEqual(fail ? [0, 3] : [0, 1])
            );
            const observeColor = vi.fn(() => {
                expect(color.getDomain()).toEqual(
                    fail ? ["kept", "last"] : ["kept"]
                );
            });
            x.addEventListener("domain", observeX);
            color.addEventListener("domain", observeColor);

            if (fail) {
                const error = new Error("The last child cannot be disposed.");
                vi.spyOn(
                    grid.children[2],
                    "assertCanDisposeSubtree"
                ).mockImplementationOnce(() => {
                    throw error;
                });
                expect(() => grid.setChildren([])).toThrow(error);
            } else {
                grid.setChildren([]);
            }

            expect(observeX).toHaveBeenCalledOnce();
            expect(observeColor).toHaveBeenCalledOnce();
            expect(x.getOrderedMembers()).toHaveLength(fail ? 2 : 1);
            expect(color.getOrderedMembers()).toHaveLength(fail ? 2 : 1);
        }
    );

    test("a failed scope change preserves earlier scale removals", async () => {
        // The surviving track uses its local palette once it stops sharing.
        const kept = track(1, "A", { range: { expr: "palette" } });
        kept.params = [{ name: "palette", value: [] }];
        const firstColor = track(0, "B");
        const lastColor = track(0, "C");
        const firstX = track(9, "unused");
        const lastX = track(7, "unused");
        delete firstColor.encoding.x;
        delete lastColor.encoding.x;
        delete firstX.encoding.color;
        delete lastX.encoding.color;

        const { view } = await createHeadlessEngine({
            params: [{ name: "palette", value: ["red", "blue", "green"] }],
            resolve: sharedScales,
            scales: { x: { type: "linear" } },
            hconcat: [
                kept,
                {
                    vconcat: [firstColor, firstX, lastColor, lastX],
                    resolve: sharedScales,
                },
            ],
        });
        onTestFinished(() => view.disposeSubtree());
        if (
            !(view instanceof ConcatView) ||
            !(view.children[1] instanceof ConcatView)
        )
            throw new Error("Expected a nested grid.");

        const grid = view.children[1];
        const x = view.getScaleResolution("x");
        expect(() => grid.setChildren([])).toThrow(
            "range expression must return a non-empty array"
        );
        expect(x.getDomain()).toEqual([0, 7]);
        expect(x.getOrderedMembers()).toHaveLength(2);
    });

    test("settles queued consumers before retiring a referenced scale", async () => {
        const kept = track(0, "A");
        const removed = track(0, "B");
        delete kept.encoding.x;
        delete removed.encoding.x;
        const resolve = /** @type {const} */ ({
            scale: { y: "shared", color: "shared" },
        });
        const { view } = await createHeadlessEngine({
            params: [{ name: "usePeer", value: false }],
            scales: {
                color: {
                    type: "ordinal",
                    domain: ["A", "B"],
                    range: {
                        expr: "usePeer && length(domain('y')) > 0 ? ['red', 'blue'] : ['green']",
                    },
                },
            },
            resolve,
            hconcat: [
                kept,
                {
                    resolve,
                    vconcat: [
                        removed,
                        {
                            data: { values: [{ y: 9 }] },
                            mark: "point",
                            encoding: {
                                y: {
                                    field: "y",
                                    type: "quantitative",
                                    axis: null,
                                },
                            },
                        },
                    ],
                },
            ],
        });
        onTestFinished(() => view.disposeSubtree());
        if (
            !(view instanceof ConcatView) ||
            !(view.children[1] instanceof ConcatView)
        )
            throw new Error("Expected a nested grid.");

        view.children[1].setChildren([]);
        expect(view.getScaleResolution("y")).toBeUndefined();
        expect(view.getScaleResolution("color").getScale().range()).toEqual([
            "green",
        ]);
    });

    test("removes owned sources on subtree disposal", async () => {
        const view = await createAndInitialize(
            { data: { values: [{ x: 1 }] }, mark: "point" },
            UnitView
        );
        const source = view.getDataSource();
        expect(view.context.dataFlow.dataSources).toContain(source);
        view.disposeSubtree();
        expect(view.getDataSource()).toBeUndefined();
        expect(source.disposed).toBe(true);
        expect(view.context.dataFlow.dataSources).toEqual([]);
    });

    test("disposes parameter runtime scope with view", () => {
        const context = createTestViewContext();
        const parent = new ConcatView(
            { hconcat: [] },
            context,
            null,
            null,
            "c"
        );
        const child = new DisposableView("a", context, parent, parent);

        const setter = child.paramRuntime.allocateSetter("foo", 1);
        expect(child.paramRuntime.getValue("foo")).toBe(1);

        child.disposeSubtree();

        expect(child.paramRuntime.getValue("foo")).toBeUndefined();
        expect(() => setter(2)).toThrow();
    });
});
