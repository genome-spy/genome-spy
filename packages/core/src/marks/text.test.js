import { describe, expect, test, vi } from "vitest";
import { initializeColumnarViewData } from "../data/columnarViewBinding.js";
import LayerView from "../view/layerView.js";
import UnitView from "../view/unitView.js";
import { create } from "../view/testUtils.js";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";

/**
 * @param {import("../spec/channel.js").PositionDef | import("../spec/channel.js").Position2Def} channelDef
 */
function getBand(channelDef) {
    return /** @type {import("../spec/channel.js").BandMixins} */ (channelDef)
        .band;
}

describe("TextMark", () => {
    test("binds scale-dependent text properties after shared scales exist", async () => {
        // The text precedes the sibling that contributes the shared x scale.
        const { view } = await createHeadlessEngine({
            resolve: { scale: { x: "shared" } },
            vconcat: [
                {
                    params: [
                        { name: "visibleSpan", expr: "abs(span(domain('x')))" },
                        { name: "label", expr: "format(visibleSpan, '.0f')" },
                    ],
                    data: { values: [{}] },
                    mark: {
                        type: "text",
                        text: { expr: "label" },
                        logoLetters: { expr: "visibleSpan < 5" },
                    },
                },
                {
                    data: { values: [{ x: 0 }, { x: 10 }] },
                    mark: "point",
                    encoding: {
                        x: { field: "x", type: "quantitative" },
                    },
                },
            ],
        });

        try {
            const textView = /** @type {UnitView} */ (
                /** @type {import("../view/concatView.js").default} */ (view)
                    .children[0]
            );
            const mark = textView.mark;
            expect(mark.encoders.text({})).toBe("10");

            const revision = mark.getRenderingRevision("configuration");
            view.getScaleResolution("x").getScale().domain([0, 2]);
            await view.paramRuntime.whenPropagated();

            expect(mark.encoders.text({})).toBe("2");
            // Both text and logoLetters change, each with one subscription.
            expect(mark.getRenderingRevision("configuration")).toBe(
                revision + 2
            );
        } finally {
            view.disposeSubtree();
        }
    });

    test("defers expression updates until data propagation completes", async () => {
        const view = await create(
            {
                data: { values: [{ label: "text" }] },
                mark: {
                    type: "text",
                    text: { expr: "width" },
                },
            },
            UnitView,
            {}
        );

        const initialization = initializeColumnarViewData(view);

        const revision = view.mark.getRenderingRevision("configuration");

        // Layout expressions can update before the source has completed.
        view.paramRuntime.setValue("width", 100);
        expect(view.mark.getRenderingRevision("configuration")).toBe(revision);

        await initialization;
        const revisionAfterDataPropagation =
            view.mark.getRenderingRevision("configuration");
        view.paramRuntime.setValue("width", 200);

        expect(view.mark.getRenderingRevision("configuration")).toBe(
            revisionAfterDataPropagation + 1
        );
    });

    test("repaints expression updates in Canvas mode", async () => {
        const view = await create(
            {
                data: { values: [{ label: "text" }] },
                mark: { type: "text", text: { expr: "width" } },
            },
            UnitView,
            {}
        );
        await initializeColumnarViewData(view);
        const revision = view.mark.getRenderingRevision("configuration");
        const requestRender = vi.spyOn(view.context.animator, "requestRender");

        view.paramRuntime.setValue("width", 200);

        expect(view.mark.getRenderingRevision("configuration")).toBe(
            revision + 1
        );
        expect(requestRender).toHaveBeenCalled();
    });

    test("keeps logo letter expressions reactive", async () => {
        const view = await create(
            {
                params: [{ name: "logo", value: false }],
                data: { values: [{ label: "A" }] },
                mark: {
                    type: "text",
                    logoLetters: { expr: "logo" },
                },
                encoding: {
                    text: { field: "label", type: "nominal" },
                },
            },
            UnitView,
            {}
        );

        await initializeColumnarViewData(view);
        const revision = view.mark.getRenderingRevision("configuration");

        view.paramRuntime.setValue("logo", true);

        expect(view.mark.getRenderingRevision("configuration")).toBe(
            revision + 1
        );
    });

    test("resolves fitToBand expressions only during initialization", async () => {
        const view = await create(
            {
                params: [{ name: "fit", value: true }],
                data: {
                    values: [{ from: 0, to: 2, label: "[0, 2)" }],
                },
                mark: {
                    type: "text",
                    fitToBand: { expr: "fit" },
                },
                encoding: {
                    x: { field: "from", type: "index" },
                    x2: { field: "to" },
                    text: { field: "label", type: "nominal" },
                },
            },
            UnitView,
            {}
        );

        view.mark.initializeEncoders();

        expect(getBand(view.mark.encoding.x)).toBe(0);
        expect(() => view.paramRuntime.setValue("fit", false)).toThrow(
            "Reactive text fitToBand changes are not supported."
        );
    });

    test("requests configured weight from the default font family", async () => {
        const view = await create(
            {
                data: {
                    values: [{ label: "Bold default family" }],
                },
                layer: [
                    {
                        mark: {
                            type: "text",
                            fontWeight: "bold",
                        },
                        encoding: {
                            text: { field: "label", type: "nominal" },
                        },
                    },
                ],
            },
            LayerView
        );

        const textView = /** @type {UnitView} */ (view.children[0]);
        const textMark = /** @type {import("./text.js").default} */ (
            textView.mark
        );

        expect(textMark.fontMeasurement).toBeDefined();
    });

    test("uses interval edges for ranged index text", async () => {
        const view = await create(
            {
                data: {
                    values: [{ from: 0, to: 2, label: "[0, 2)" }],
                },
                encoding: {
                    x: { field: "from", type: "index" },
                    x2: { field: "to" },
                },
                layer: [
                    {
                        mark: "text",
                        encoding: {
                            text: { field: "label", type: "nominal" },
                        },
                    },
                ],
            },
            LayerView
        );

        const textView = /** @type {UnitView} */ (view.children[0]);
        textView.mark.initializeEncoders();

        // Ranged text on index/band-like scales must use interval edges rather
        // than band centers so the label is centered inside the rect span.
        expect(getBand(textView.mark.encoding.x)).toBe(0);
        expect(getBand(textView.mark.encoding.x2)).toBe(0);
    });

    test("keeps centered band positioning for ranged nominal text", async () => {
        const view = await create(
            {
                data: {
                    values: [{ start: "A", end: "B", label: "A-B" }],
                },
                encoding: {
                    x: { field: "start", type: "nominal" },
                    x2: { field: "end" },
                },
                layer: [
                    {
                        mark: "text",
                        encoding: {
                            text: { field: "label", type: "nominal" },
                        },
                    },
                ],
            },
            LayerView
        );

        const textView = /** @type {UnitView} */ (view.children[0]);
        textView.mark.initializeEncoders();

        expect(getBand(textView.mark.encoding.x)).toBeUndefined();
        expect(getBand(textView.mark.encoding.x2)).toBeUndefined();
    });
});
