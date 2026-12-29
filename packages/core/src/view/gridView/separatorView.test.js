// @vitest-environment jsdom

import { expect, test } from "vitest";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import { createSvg } from "../../rendering/svg/index.js";

test("separators follow grid gaps when the plot resizes", async () => {
    const { view } = await createHeadlessEngine({
        padding: 0,
        columns: 2,
        spacing: 20,
        separator: true,
        concat: Array.from({ length: 4 }, () => ({
            width: { grow: 1 },
            height: { grow: 1 },
            data: { values: [{}] },
            mark: "rule",
            encoding: {
                x: { value: 0.5 },
                x2: { value: 0.5 },
                y: { value: 0.5 },
                y2: { value: 0.5 },
                color: { value: "black" },
            },
        })),
    });

    try {
        for (const [width, height] of [
            [400, 200],
            [600, 300],
        ]) {
            const { svg } = createSvg({
                viewRoot: view,
                logicalWidth: width,
                logicalHeight: height,
            });
            const vertical = svg.querySelector(
                '[data-name^="separatorVertical"] line'
            );
            const horizontal = svg.querySelector(
                '[data-name^="separatorHorizontal"] line'
            );

            expect(
                horizontal
                    .closest("[stroke-dasharray]")
                    ?.getAttribute("stroke-dasharray")
            ).toBe("4 4");
            expect(
                ["x1", "x2", "y1", "y2"].map((name) =>
                    Number(vertical.getAttribute(name))
                )
            ).toEqual([width / 2, width / 2, height, 0]);
            expect(
                ["x1", "x2", "y1", "y2"].map((name) =>
                    Number(horizontal.getAttribute(name))
                )
            ).toEqual([0, width, height / 2, height / 2]);
        }
    } finally {
        view.disposeSubtree();
    }
});

test("concat defaults join plots with a solid rule and allow nested overrides", async () => {
    /** @returns {import("../../spec/view.js").UnitSpec} */
    const plot = () => ({
        height: 20,
        data: { values: [{}] },
        mark: "rule",
        encoding: { x: { value: 0.5 }, color: { value: "black" } },
    });
    const { view } = await createHeadlessEngine({
        padding: 0,
        config: {
            concat: { spacing: 0, separator: { style: "emphasis" } },
            style: {
                separator: { strokeDash: null, size: 2 },
                emphasis: { size: 3, color: "#abcdef" },
            },
        },
        separator: { color: "#123456" },
        vconcat: [
            { vconcat: [plot(), plot()], spacing: 4, separator: false },
            plot(),
        ],
    });
    try {
        expect(view.getSize().height.px).toBe(64);
        const { svg } = createSvg({
            viewRoot: view,
            logicalWidth: 200,
            logicalHeight: 64,
        });
        const rules = svg.querySelectorAll(
            '[data-name^="separatorHorizontal"] line'
        );
        expect(rules).toHaveLength(1);
        const [rule] = rules;
        expect(+rule.getAttribute("y1")).toBeCloseTo(44);

        // The implicit style, named style and explicit properties all contribute.
        expect(rule.closest("[stroke-dasharray]")).toBeNull();
        expect(
            rule.closest("[stroke-width]").getAttribute("stroke-width")
        ).toBe("3");
        expect(rule.closest("[stroke]").getAttribute("stroke")).toBe("#123456");
    } finally {
        view.disposeSubtree();
    }
});
