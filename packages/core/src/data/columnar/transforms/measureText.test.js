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
                        { label: "ab\r\nabc\rA" },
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

test("truncates each line from the original as style size and limit change", async () => {
    const label = "MMMMMM\nM";
    const { view } = await createHeadlessEngine({
        config: { style: { caption: { size: { expr: "labelSize" } } } },
        params: [
            { name: "labelSize", value: 10 },
            { name: "space", value: 25 },
        ],
        data: { values: [{ label }] },
        transform: [
            {
                type: "truncateText",
                field: "label",
                as: "source",
                fontSize: 10,
            },
            {
                type: "truncateText",
                field: "label",
                style: "caption",
                limit: { expr: "space" },
                ellipsis: "…",
            },
        ],
        mark: "point",
    });
    onTestFinished(() => view.disposeSubtree());
    const row = () => Array.from(view.getDataReadout().getData())[0];
    expect(row().source).toBe(label);
    expect(row().label).toMatch(/^M+…\nM$/);

    for (const [name, value, expected] of /** @type {const} */ ([
        ["space", 0, ""],
        ["space", 80, label],
        ["labelSize", 100, "…\n…"],
    ])) {
        view.paramRuntime.setValue(name, value);
        await view.paramRuntime.whenPropagated();
        expect(row().label).toBe(expected);
    }
});

test("wraps and truncates labels using per-row widths across a filter", async () => {
    const description = "MM MMMMMMMM";
    const { view } = await createHeadlessEngine({
        config: { style: { caption: { size: 10 } } },
        data: {
            values: [
                { meta: { description: null, width: 35 } },
                { meta: { description, width: 35 } },
                { meta: { description, width: 200 } },
            ],
        },
        transform: [
            {
                type: "wrapText",
                field: "meta.description",
                as: "label",
                limit: "meta.width",
                style: "caption",
            },
            { type: "filter", expr: "datum.label !== ''" },
            {
                type: "truncateText",
                field: "label",
                limit: "meta.width",
                style: "caption",
                ellipsis: "…",
            },
            {
                type: "measureText",
                field: "label",
                as: "pixels",
                style: "caption",
            },
        ],
        mark: "point",
    });
    onTestFinished(() => view.disposeSubtree());
    const rows = Array.from(view.getDataReadout().getData());
    expect(rows).toHaveLength(2);
    expect(rows[1].label).toBe(description);
    expect(rows[0].meta.description).toBe(description);
    expect(rows[0].label).toMatch(/^MM\nM+…$/);
    expect(rows[0].pixels).toBeLessThanOrEqual(35);
});

test.each([{ expr: "1 / 0" }, "pixels"])(
    "rejects a nonfinite wrap limit %j",
    async (limit) => {
        await expect(
            createHeadlessEngine({
                data: { values: [{ label: "hello", pixels: null }] },
                transform: [
                    {
                        type: "wrapText",
                        field: "label",
                        fontSize: 12,
                        limit,
                    },
                ],
                mark: "point",
            })
        ).rejects.toThrow(/finite limit/);
    }
);
