import { describe, expect, test, vi } from "vitest";

import Interaction from "../utils/interaction.js";
import LayerView from "./layerView.js";
import UnitView from "./unitView.js";
import Point from "./layout/point.js";
import Rectangle from "./layout/rectangle.js";
import ViewRenderingContext from "./renderingContext/viewRenderingContext.js";
import { createAndInitialize, createTestViewContext } from "./testUtils.js";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";

class NoOpRenderingContext extends ViewRenderingContext {
    /**
     * @param {import("../types/rendering.js").GlobalRenderingOptions} options
     */
    constructor(options) {
        super(options);
    }

    pushView() {
        //
    }

    popView() {
        //
    }

    renderMark() {
        //
    }
}

/**
 * @returns {import("../spec/view.js").UnitSpec}
 */
const makeUnitSpec = () => ({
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
});

/**
 * @returns {import("../spec/view.js").UnitSpec}
 */
const makeEncodingInheritedUnitSpec = () => ({
    data: {
        values: [
            {
                id: "a",
                x: 1,
                y: 2,
            },
        ],
    },
    mark: "point",
});

describe("LayerView child zindex", () => {
    test("renders by stable zindex without changing declaration order", async () => {
        const view = await createAndInitialize(
            {
                layer: [
                    { ...makeUnitSpec(), name: "positive", zindex: 1 },
                    { ...makeUnitSpec(), name: "negative", zindex: -1 },
                    { ...makeUnitSpec(), name: "default" },
                    { ...makeUnitSpec(), name: "equal", zindex: 0 },
                ],
            },
            LayerView
        );
        const children = [...view];
        /** @type {string[]} */
        const order = [];

        for (const child of children) {
            const render = child.arrange.bind(child);
            child.arrange = (context, coords, options) => {
                order.push(child.name);
                render(context, coords, options);
            };
        }

        view.arrange(
            new NoOpRenderingContext({ picking: false }),
            Rectangle.create(0, 0, 200, 100),
            { firstFacet: true }
        );

        expect(order).toEqual(["negative", "default", "equal", "positive"]);
        expect(children.map((child) => child.name)).toEqual([
            "positive",
            "negative",
            "default",
            "equal",
        ]);
    });

    test("propagates interactions from the topmost child of a visible layer", async () => {
        const view = await createAndInitialize(
            {
                params: [{ name: "showLayer", value: true }],
                visible: { expr: "showLayer" },
                layer: [
                    { ...makeUnitSpec(), name: "front", zindex: 1 },
                    { ...makeUnitSpec(), name: "back", zindex: -1 },
                    { ...makeUnitSpec(), name: "middle" },
                ],
            },
            LayerView
        );
        /** @type {string[]} */
        const order = [];

        for (const child of view) {
            child.propagateInteraction = () => {
                order.push(child.name);
            };
        }

        const move = () => {
            const event = new Interaction(
                new Point(0, 0),
                /** @type {UIEvent} */ (new Event("mousemove"))
            );
            view.propagateInteraction(event);
            return event;
        };
        move();
        expect(order).toEqual(["front", "middle", "back"]);

        order.length = 0;
        view.addInteractionListener(
            "mousemove",
            (event) => event.stopPropagation(),
            true
        );
        expect(move().pointedViews.has(view)).toBe(true);
        expect(order).toEqual([]);

        view.paramRuntime.setValue("showLayer", false);
        await view.paramRuntime.whenPropagated();
        expect(move().pointedViews.has(view)).toBe(false);
        expect(order).toEqual([]);
    });
});

describe("LayerView dynamic children", () => {
    test("children inherit the layer view's layout size params", async () => {
        const view = await createAndInitialize(
            {
                layer: [makeUnitSpec()],
            },
            LayerView
        );

        view.arrange(
            new NoOpRenderingContext({ picking: false }),
            Rectangle.create(0, 0, 200, 100),
            {
                firstFacet: true,
            }
        );

        const child = [...view][0];
        expect(child.paramRuntime.createExpression("width")()).toBe(200);
        expect(child.paramRuntime.createExpression("height")()).toBe(100);
    });

    test("addChildSpec inserts at index and updates spec order", async () => {
        const context = createTestViewContext();
        context.requestLayoutReflow = vi.fn();

        const parent = /** @type {import("./layerView.js").default} */ (
            await context.createOrImportView({ layer: [] }, null, null, "layer")
        );

        const first = makeUnitSpec();
        const second = makeUnitSpec();

        await parent.addChildSpec(first);
        await parent.addChildSpec(second, 0);

        expect(parent.spec.layer).toEqual([second, first]);
        expect([...parent].map((view) => view.spec)).toEqual([second, first]);
        expect(context.requestLayoutReflow).toHaveBeenCalled();
    });

    test("removeChildAt disposes subtree and updates specs", async () => {
        const context = createTestViewContext();
        context.requestLayoutReflow = vi.fn();

        const parent = /** @type {import("./layerView.js").default} */ (
            await context.createOrImportView({ layer: [] }, null, null, "layer")
        );

        const first = await parent.addChildSpec(makeUnitSpec());
        await parent.addChildSpec(makeUnitSpec());

        expect(
            parent.getDescendants().filter((view) => view.getDataReadout())
                .length
        ).toBeGreaterThan(0);

        await parent.removeChildAt(0);

        expect(first.getDataReadout()).toBeUndefined();
        expect(parent.spec.layer).toHaveLength(1);
        expect(
            parent.getDescendants().filter((view) => view.getDataReadout())
                .length
        ).toBe(1);
        expect(context.requestLayoutReflow).toHaveBeenCalled();
    });

    test("removeChildAt throws for invalid index", async () => {
        const { view } = await createHeadlessEngine({ layer: [] });
        const parent = /** @type {import("./layerView.js").default} */ (view);

        await expect(parent.removeChildAt(0)).rejects.toThrow(
            "Child index out of range!"
        );
    });

    test("addChildSpec returns a unit view for unit specs", async () => {
        const { view: rootView } = await createHeadlessEngine({ layer: [] });
        const parent = /** @type {import("./layerView.js").default} */ (
            rootView
        );

        const childView = await parent.addChildSpec(makeUnitSpec());

        expect(childView).toBeInstanceOf(UnitView);
    });

    test("addChildSpec children inherit the layer view's encoding", async () => {
        const context = createTestViewContext();
        const parent = /** @type {import("./layerView.js").default} */ (
            await context.createOrImportView(
                {
                    encoding: {
                        key: { field: "id" },
                        x: { field: "x", type: "quantitative" },
                        y: { field: "y", type: "quantitative" },
                    },
                    layer: [],
                },
                null,
                null,
                "layer"
            )
        );

        const childView = await parent.addChildSpec(
            makeEncodingInheritedUnitSpec()
        );

        expect(childView.getEncoding()).toEqual({
            key: { field: "id" },
            x: { field: "x", type: "quantitative", buildIndex: true },
            y: { field: "y", type: "quantitative" },
        });
    });
});

test("child removal retains mapping consumers across scale declaration reattachment", async () => {
    const { view } = await createHeadlessEngine({
        params: [
            { name: "mapped", expr: "scale('size', 5)" },
            { name: "rangeEnd", value: 20 },
        ],
        scales: {
            size: {
                type: "linear",
                domain: [0, 10],
                range: [0, { expr: "rangeEnd" }],
            },
        },
        data: { values: [{ value: 5 }] },
        layer: [0, 1].map(
            () =>
                /** @type {import("../spec/view.js").UnitSpec} */ ({
                    mark: "point",
                    encoding: {
                        size: {
                            field: "value",
                            type: "quantitative",
                            legend: null,
                        },
                    },
                })
        ),
    });
    try {
        const resolution = view.getScaleResolution("size");
        const mapping = resolution.getMappingRef();
        await /** @type {LayerView} */ (view).removeChildAt(0);
        view.paramRuntime.setValue("rangeEnd", 100);
        expect(resolution.getMappingRef()).toBe(mapping);
        expect(view.paramRuntime.getValue("mapped")).toBe(50);
    } finally {
        view.disposeSubtree();
    }
});
