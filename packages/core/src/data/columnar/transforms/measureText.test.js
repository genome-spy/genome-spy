import { expect, test } from "vitest";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";

test.each(["Roboto Condensed", undefined])(
    "measures configured text at a reactive font size (family %s)",
    async (font) => {
        const { view } = await createHeadlessEngine(
            {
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
                        fontStyle: "italic",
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
                                expect(config.font).toBe(font);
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

        const widths = () =>
            Array.from(view.getDataReadout().getData(), (row) => row.width);
        expect(widths()).toEqual([30, 0, 0]);

        view.paramRuntime.setValue("labelSize", 7);
        await view.paramRuntime.whenPropagated();
        expect(widths()).toEqual([42, 0, 0]);
    }
);
