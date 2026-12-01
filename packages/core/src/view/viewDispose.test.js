import { describe, expect, test, vi } from "vitest";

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
