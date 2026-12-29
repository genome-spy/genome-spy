import { afterEach, beforeEach, describe, expect, test } from "vitest";

import InteractionDispatcher from "../genomeSpy/interactionDispatcher.js";
import { createEmbedParamNamespace } from "../paramRuntime/embedParamApi.js";
import ConcatView from "./concatView.js";
import { createViewMutationApi } from "./viewMutationApi.js";
import Point from "./layout/point.js";
import Rectangle from "./layout/rectangle.js";
import { createAndInitialize, renderToLayout } from "./testUtils.js";

const OriginalMouseEvent = globalThis.MouseEvent;

class FakeMouseEvent {
    /**
     * @param {string} type
     */
    constructor(type) {
        this.type = type;
        this.shiftKey = false;
        this.altKey = false;
    }
}

describe("UnitView point selections", () => {
    beforeEach(() => {
        globalThis.MouseEvent = /** @type {typeof MouseEvent} */ (
            /** @type {unknown} */ (FakeMouseEvent)
        );
    });

    afterEach(() => {
        if (OriginalMouseEvent) {
            globalThis.MouseEvent = OriginalMouseEvent;
        } else {
            delete globalThis.MouseEvent;
        }
    });

    test.each([
        { on: "click", outer: false },
        { on: "pointerover", outer: true },
    ])(
        "single selection on $on (outer: $outer) observes API replacement and clearing",
        async ({ on, outer }) => {
            const view = await createAndInitialize(
                {
                    params: outer ? [{ name: "selected", value: null }] : [],
                    vconcat: [
                        {
                            ...makeUnitSpec("records"),
                            params: [
                                {
                                    name: "selected",
                                    select: {
                                        type: "point",
                                        toggle: false,
                                        on,
                                    },
                                    push: outer ? "outer" : undefined,
                                },
                            ],
                            data: {
                                values: [
                                    { name: "A", x: 1, y: 1 },
                                    { name: "B", x: 2, y: 2 },
                                ],
                            },
                            encoding: {
                                key: { field: "name" },
                                x: { field: "x", type: "quantitative" },
                                y: { field: "y", type: "quantitative" },
                            },
                        },
                    ],
                },
                ConcatView
            );
            renderToLayout(view, Rectangle.create(0, 0, 300, 240));
            const unit = /** @type {import("./unitView.js").default} */ (
                view.children[0]
            );
            const [datum] = unit.getDataReadout().getData();
            view.context.getCurrentHover = () => ({ mark: unit.mark, datum });
            const dispatcher = new InteractionDispatcher({ viewRoot: view });
            const interact = () =>
                dispatcher.dispatch(
                    center(unit),
                    /** @type {MouseEvent} */ (
                        new FakeMouseEvent(
                            on === "pointerover" ? "mousemove" : on
                        )
                    )
                );
            const selected = createViewMutationApi({ viewRoot: view })
                .get({ scope: [], view: "records" })
                .params.getSelection("selected");
            if (selected.type !== "point" || selected.membership !== "records")
                throw new Error("Expected point selection.");

            interact();
            expect(selected.getValue().data[0].name).toBe("A");
            selected.setValue([["B"]]);
            interact();
            expect(selected.getValue().data[0].name).toBe("A");
            selected.clear();
            interact();
            expect(selected.getValue().data[0].name).toBe("A");
        }
    );

    test("Shift-click updates a shared outer point selection across views", async () => {
        const view = await createAndInitialize(
            {
                params: [
                    { name: "picked", value: null },
                    { name: "showFirst", value: true },
                ],
                hconcat: ["first", "second"].map((name) => ({
                    ...makeUnitSpec(name),
                    transform:
                        name === "first"
                            ? [{ type: "filter", expr: "showFirst" }]
                            : [],
                    params: [
                        { name: "picked", select: "point", push: "outer" },
                    ],
                })),
            },
            ConcatView
        );
        renderToLayout(view, Rectangle.create(0, 0, 600, 240));
        const [first, second] =
            /** @type {import("./unitView.js").default[]} */ (view.children);
        const dispatcher = new InteractionDispatcher({ viewRoot: view });
        const selection =
            createEmbedParamNamespace(first).getSelection("picked");

        const click = (
            /** @type {import("./unitView.js").default} */ unit,
            shift = false
        ) => {
            const datum = Array.from(unit.getDataReadout().getData())[0];
            view.context.getCurrentHover = () => ({ mark: unit.mark, datum });
            const event = new FakeMouseEvent("click");
            event.shiftKey = shift;
            dispatcher.dispatch(
                center(unit),
                /** @type {MouseEvent} */ (event)
            );
        };
        const selectedNames = () => {
            const snapshot = selection.getValue();
            if (snapshot.type !== "point" || snapshot.membership !== "records")
                throw new Error("Expected point selection.");
            return snapshot.data.map((row) => row.name);
        };

        click(first);
        expect(selectedNames()).toEqual(["first"]);
        click(second, true);
        expect(selectedNames()).toEqual(["first", "second"]);
        click(first, true);
        expect(selectedNames()).toEqual(["second"]);
        click(first, true);
        view.paramRuntime.setValue("showFirst", false);
        await view.paramRuntime.whenPropagated();
        expect(selectedNames()).toEqual(["second"]);
        selection.clear();
        click(second, true);
        expect(selectedNames()).toEqual(["second"]);
    });

    test("a picked layer owns clicks for a shared point selection", async () => {
        const view = await createAndInitialize(
            {
                params: [{ name: "picked", value: null }],
                vconcat: [
                    {
                        layer: ["first", "second"].map((name) => ({
                            ...makeUnitSpec(name),
                            params: [
                                {
                                    name: "picked",
                                    push: "outer",
                                    select: {
                                        type: "point",
                                        on:
                                            name === "second"
                                                ? "click[!event.altKey]"
                                                : "click",
                                        toggle: false,
                                    },
                                },
                            ],
                        })),
                    },
                ],
            },
            ConcatView
        );
        try {
            renderToLayout(view, Rectangle.create(0, 0, 300, 240));
            const [first, second] =
                /** @type {import("./unitView.js").default[]} */ (
                    view
                        .getDescendants()
                        .filter(
                            ({ name }) => name === "first" || name === "second"
                        )
                );
            const dispatcher = new InteractionDispatcher({ viewRoot: view });
            const selected = () =>
                first.paramRuntime.findValue("picked").datum?.name;
            const click = (
                /** @type {import("./unitView.js").default} */ unit,
                altKey = false
            ) => {
                const [datum] = unit?.getDataReadout().getData() ?? [];
                const event = new FakeMouseEvent("click");
                event.altKey = altKey;
                dispatcher.dispatch(
                    center(first),
                    /** @type {MouseEvent} */ (event),
                    unit
                        ? { mark: unit.mark, datum, uniqueId: datum.__uniqueId }
                        : null
                );
            };

            click(second);
            expect(selected()).toBe("second");
            click(first);
            expect(selected()).toBe("first");
            click(null);
            expect(selected()).toBeUndefined();
            click(first);
            // The second layer ignores Alt-click. The first still clears.
            click(second, true);
            expect(selected()).toBeUndefined();
        } finally {
            view.disposeSubtree();
        }
    });

    test.each([false, true])(
        "shared hover follows marks and clears on exit (layered: %s)",
        async (layered) => {
            /** @type {import("../spec/view.js").UnitSpec[]} */
            const marks = ["first", "second"].map((name) => ({
                name,
                height: 100,
                params: [
                    {
                        name: "highlight",
                        select: { type: "point", on: "pointerover" },
                        push: "outer",
                    },
                ],
                mark: "point",
                encoding: {
                    x: { field: "x", type: "quantitative" },
                    y: { field: "y", type: "quantitative" },
                },
            }));
            const view = await createAndInitialize(
                {
                    params: [{ name: "highlight", value: null }],
                    data: { values: [{ name: "gene", x: 1, y: 1 }] },
                    // Both marks receive the same upstream record identity.
                    transform: [{ type: "identifier" }],
                    vconcat: [layered ? { layer: marks } : { vconcat: marks }],
                },
                ConcatView
            );
            renderToLayout(view, Rectangle.create(0, 0, 300, 240));
            const [first, second] =
                /** @type {import("./unitView.js").default[]} */ (
                    Array.from(view.getDescendants()).filter((v) =>
                        ["first", "second"].includes(v.name)
                    )
                );
            const [datum] = first.getDataReadout().getData();
            expect(Array.from(second.getDataReadout().getData())[0]).toEqual(
                datum
            );

            const dispatcher = new InteractionDispatcher({ viewRoot: view });
            const hover = (
                /** @type {import("./unitView.js").default} */ unit,
                picked = true
            ) => {
                view.context.getCurrentHover = () =>
                    picked ? { mark: unit.mark, datum } : undefined;
                dispatcher.dispatch(
                    center(unit),
                    /** @type {MouseEvent} */ (new FakeMouseEvent("mousemove"))
                );
            };
            const selected = () =>
                first.paramRuntime.findValue("highlight").datum;

            hover(first);
            expect(selected()).toBe(datum);
            hover(second);
            expect(selected()).toBe(datum);
            hover(first);
            expect(selected()).toBe(datum);
            hover(second, false);
            expect(selected()).toBeNull();
            hover(first);
            dispatcher.handlePointerLeave(
                /** @type {MouseEvent} */ (new FakeMouseEvent("mouseout"))
            );
            expect(selected()).toBeNull();
        }
    );

    test("clears a hover selection when the pointer enters a sibling view", async () => {
        const view = await createAndInitialize(
            {
                vconcat: [
                    makeHoverUnitSpec("first"),
                    makeHoverUnitSpec("second"),
                ],
            },
            ConcatView
        );
        renderToLayout(view, Rectangle.create(0, 0, 300, 240));

        const [first, second] =
            /** @type {import("./unitView.js").default[]} */ (view.children);
        const firstDatum = Array.from(first.getDataReadout().getData())[0];
        const secondDatum = Array.from(second.getDataReadout().getData())[0];
        /** @type {ReturnType<typeof view.context.getCurrentHover>} */
        let currentHover;
        view.context.getCurrentHover = () => currentHover;

        const dispatcher = new InteractionDispatcher({ viewRoot: view });

        currentHover = {
            mark: first.mark,
            datum: firstDatum,
        };
        dispatcher.dispatch(
            center(first),
            /** @type {MouseEvent} */ (new FakeMouseEvent("mousemove"))
        );

        expect(first.paramRuntime.getValue("firstSelection").datum).toBe(
            firstDatum
        );

        currentHover = {
            mark: second.mark,
            datum: secondDatum,
        };
        dispatcher.dispatch(
            center(second),
            /** @type {MouseEvent} */ (new FakeMouseEvent("mousemove"))
        );

        expect(first.paramRuntime.getValue("firstSelection").datum).toBeNull();
        expect(second.paramRuntime.getValue("secondSelection").datum).toBe(
            secondDatum
        );
    });

    test("clears a hover selection in a layer when the pointer enters a sibling view", async () => {
        const view = await createAndInitialize(
            {
                vconcat: [
                    {
                        layer: [
                            makeUnitSpec("underlay"),
                            makeHoverUnitSpec("layered", {
                                type: "mouseleave",
                                filter: "event.shiftKey",
                            }),
                        ],
                    },
                    makeUnitSpec("sibling"),
                ],
            },
            ConcatView
        );
        renderToLayout(view, Rectangle.create(0, 0, 300, 240));

        const layer = /** @type {import("./layerView.js").default} */ (
            view.children[0]
        );
        const layered = /** @type {import("./unitView.js").default} */ (
            Array.from(layer)[1]
        );
        const sibling = /** @type {import("./unitView.js").default} */ (
            view.children[1]
        );
        const layeredDatum = Array.from(layered.getDataReadout().getData())[0];
        /** @type {ReturnType<typeof view.context.getCurrentHover>} */
        let currentHover = {
            mark: layered.mark,
            datum: layeredDatum,
        };
        view.context.getCurrentHover = () => currentHover;

        const dispatcher = new InteractionDispatcher({ viewRoot: view });
        dispatcher.dispatch(
            center(layered),
            /** @type {MouseEvent} */ (new FakeMouseEvent("mousemove"))
        );

        expect(layered.paramRuntime.getValue("layeredSelection").datum).toBe(
            layeredDatum
        );

        currentHover = undefined;
        dispatcher.dispatch(
            center(sibling),
            /** @type {MouseEvent} */ (new FakeMouseEvent("mousemove"))
        );

        expect(
            layered.paramRuntime.getValue("layeredSelection").datum
        ).toBeNull();
    });
});

/**
 * @param {string} name
 * @param {import("../spec/parameter.js").PointSelectionConfig["clear"]} [clear]
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeHoverUnitSpec(name, clear) {
    return {
        ...makeUnitSpec(name),
        params: [
            {
                name: name + "Selection",
                select: {
                    type: "point",
                    on: "pointerover",
                    ...(clear === undefined ? {} : { clear }),
                },
            },
        ],
    };
}

/**
 * @param {string} name
 * @returns {import("../spec/view.js").UnitSpec}
 */
function makeUnitSpec(name) {
    return {
        name,
        height: 100,
        data: { values: [{ name, x: 1, y: 1 }] },
        mark: "point",
        encoding: {
            x: { field: "x", type: "quantitative" },
            y: { field: "y", type: "quantitative" },
        },
    };
}

/**
 * @param {import("./unitView.js").default} view
 */
function center(view) {
    return new Point(
        view.coords.x + view.coords.width / 2,
        view.coords.y + view.coords.height / 2
    );
}
