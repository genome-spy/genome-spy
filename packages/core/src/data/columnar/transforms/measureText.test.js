import { expect, onTestFinished, test } from "vitest";
import UnitView from "../../../view/unitView.js";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";

test.each([
    {
        font: "Roboto Condensed",
        style: undefined,
        expected: "Roboto Condensed",
    },
    { font: undefined, style: undefined, expected: undefined },
    { font: undefined, style: "caption", expected: "Lato" },
])(
    "measures text with font $font and style $style at a reactive size",
    async ({ font, style, expected }) => {
        const { view } = await createHeadlessEngine(
            {
                config: {
                    text: { style: "typeface" },
                    style: {
                        typeface: { font: "Lato" },
                        caption: {
                            size: 20,
                            fontStyle: "italic",
                            fontWeight: "light",
                        },
                    },
                },
                data: {
                    values: [
                        { label: "abc" },
                        { label: null },
                        { label: undefined },
                    ],
                },
                params: [{ name: "labelSize", value: 5 }],
                transform: [
                    {
                        type: "measureText",
                        field: "label",
                        font,
                        style,
                        fontStyle: style ? undefined : "italic",
                        fontWeight: "bold",
                        fontSize: { expr: "labelSize" },
                        as: "width",
                    },
                ],
                mark: "point",
            },
            {
                contextOptions: {
                    textMetrics: {
                        requestFont(config) {
                            if (config.fontStyle === "italic") {
                                expect(config.font).toBe(expected);
                                expect(config.fontWeight).toBe("bold");
                                return {
                                    measureWidth: (text, size) =>
                                        text.length * size * 2,
                                    getHeight: () => 0,
                                };
                            }
                            return {
                                measureWidth: () => 1,
                                getHeight: () => 0,
                            };
                        },
                        async waitUntilReady() {},
                    },
                },
            }
        );

        onTestFinished(() => view.disposeSubtree());
        const widths = () =>
            Array.from(view.getDataReadout().getData(), (row) => row.width);
        expect(widths()).toEqual([30, 0, 0]);

        view.paramRuntime.setValue("labelSize", 7);
        await view.paramRuntime.whenPropagated();
        expect(widths()).toEqual([42, 0, 0]);
    }
);

test("a shared text style repacks labels when its size changes", async () => {
    const style = "caption";
    const { view } = await createHeadlessEngine({
        config: {
            style: {
                caption: { style: ["label", "detail"] },
                label: { size: 20 },
                detail: { size: { expr: "labelSize" } },
            },
        },
        params: [{ name: "labelSize", value: 5 }],
        // Two M's fit in the 15 px gap only at the smaller size.
        data: {
            values: [
                { x: 0, label: "MM" },
                { x: 15, label: "MM" },
            ],
        },
        transform: [
            { type: "measureText", field: "label", style, as: "width" },
            { type: "formula", expr: "datum.x + datum.width", as: "end" },
            { type: "pileup", start: "x", end: "end", spacing: 0, as: "lane" },
        ],
        layer: [
            {
                mark: { type: "text", style },
                encoding: { text: { field: "label" } },
            },
        ],
    });
    onTestFinished(() => view.disposeSubtree());

    const unit = view.getDescendants().find((v) => v instanceof UnitView);
    const lanes = () =>
        Array.from(unit.getDataReadout().getData(), (row) => row.lane);
    expect(unit.mark.encoders.size({})).toBe(5);
    expect(lanes()).toEqual([0, 0]);

    view.paramRuntime.setValue("labelSize", 12);
    await view.paramRuntime.whenPropagated();
    expect(unit.mark.encoders.size({})).toBe(12);
    expect(lanes()).toEqual([0, 1]);
});
