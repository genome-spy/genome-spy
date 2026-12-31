import { describe, expect, test } from "vitest";
import {
    createHeadlessEngine,
    createHeadlessViewHierarchy,
} from "../genomeSpy/headlessBootstrap.js";

/**
 * @param {import("../view/view.js").default} root
 * @param {string} name
 */
function findByName(root, name) {
    const view = /** @type {any} */ (root).findDescendantByName(name);
    if (!view) {
        throw new Error("View not found: " + name);
    }
    return view;
}

describe("hierarchical config resolution", () => {
    test.each(/** @type {const} */ (["independent", "shared"]))(
        "palette defaults respect %s scale ownership",
        async (mode) => {
            /**
             * @param {string} name
             * @param {number[]} values
             * @returns {import("../spec/view.js").UnitSpec}
             */
            const panel = (name, values) => ({
                name,
                mark: "rect",
                data: { values: values.map((v) => ({ v })) },
                encoding: { fill: { field: "v", type: "quantitative" } },
            });
            const { view } = await createHeadlessEngine({
                resolve: { scale: { fill: mode } },
                config: [
                    { scale: { quantitative: { style: "heat" } } },
                    {
                        scale: { style: "general" },
                        style: {
                            heat: { range: ["white", "blue"] },
                            general: { range: ["white", "red"] },
                        },
                    },
                ],
                vconcat: [
                    panel("small", [0, 5]),
                    {
                        ...panel("large", [0, 5, 10]),
                        config: {
                            style: { heat: { range: ["white", "green"] } },
                        },
                    },
                ],
            });
            try {
                const small = findByName(view, "small")
                    .getScaleResolution("fill")
                    .getScale();
                const large = findByName(view, "large")
                    .getScaleResolution("fill")
                    .getScale();
                expect(large.domain()).toEqual([0, 10]);
                expect(small.domain()).toEqual(
                    mode === "shared" ? [0, 10] : [0, 5]
                );
                expect(small.range()).toEqual(["white", "blue"]);
                if (mode === "shared") expect(small(5)).toEqual(large(5));
                else {
                    expect(large.range()).toEqual(["white", "green"]);
                    expect(small(5)).not.toEqual(large(5));
                }
            } finally {
                view.disposeSubtree();
            }
        }
    );

    test("closest config scope dominates", async () => {
        const { view: root } = await createHeadlessViewHierarchy(
            {
                config: {
                    mark: { color: "red" },
                },
                layer: [
                    {
                        name: "parent",
                        config: {
                            mark: { color: "blue" },
                        },
                        layer: [
                            {
                                name: "childInherit",
                                mark: "point",
                            },
                            {
                                name: "childOverride",
                                config: {
                                    mark: { color: "green" },
                                },
                                mark: "point",
                            },
                        ],
                    },
                ],
            },
            {
                viewFactoryOptions: {
                    wrapRoot: false,
                },
            }
        );

        expect(findByName(root, "childInherit").getConfig().mark.color).toBe(
            "blue"
        );
        expect(findByName(root, "childOverride").getConfig().mark.color).toBe(
            "green"
        );
    });
});
