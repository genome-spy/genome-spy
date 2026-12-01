import { describe, expect, test, vi } from "vitest";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import AxisResolution from "./axisResolution.js";
import { orderResolutionMembers } from "./resolutionMemberOrder.js";
import { resolveScalePropsBase } from "./scalePropsResolver.js";
import { INTERNAL_DEFAULT_CONFIG } from "../config/defaultConfig.js";
import { getScaleDomain } from "./scaleResolutionTestUtils.js";

/**
 * @param {object} options
 * @param {string} options.path
 * @param {string} options.tickColor
 * @param {string} options.title
 * @param {any} options.sharedScaleResolution
 */
function createAxisMember({ path, tickColor, title, sharedScaleResolution }) {
    return {
        view: {
            getScaleResolution: () => sharedScaleResolution,
            getLayoutAncestors() {
                return [this];
            },
            getPathString: () => path,
            mark: {
                encoding: {
                    x: {
                        field: "value",
                        type: "quantitative",
                        axis: {
                            tickColor,
                            title,
                        },
                    },
                },
            },
        },
        channel: "x",
        channelDef: {
            field: "value",
            type: "quantitative",
        },
    };
}

/**
 * @param {string} path
 * @param {string} scheme
 */
function createScaleMember(path, scheme) {
    return /** @type {import("./scaleResolution.js").ScaleResolutionMember} */ ({
        channel: "color",
        view: {
            getPathString: () => path,
        },
        channelDef: {
            type: "nominal",
            scale: {
                scheme,
            },
        },
        contributesToDomain: true,
    });
}

test("member ordering reads each path once per sort and preserves ties", () => {
    const [first, earlier, second] = ["root/b", "root/a", "root/b"].map(
        (path, id) => ({
            id,
            channel: "x",
            view: { getPathString: vi.fn(() => path) },
        })
    );
    const members = new Set([first, earlier, second]);

    expect(orderResolutionMembers(members).map(({ id }) => id)).toEqual([
        1, 0, 2,
    ]);
    for (const { view } of members) {
        expect(view.getPathString).toHaveBeenCalledOnce();
    }

    second.view.getPathString.mockReturnValue("root/0");
    expect(orderResolutionMembers(members).map(({ id }) => id)).toEqual([
        2, 1, 0,
    ]);
});

describe("deterministic shared resolution merges", () => {
    test("shared scales, axes, and legends keep registration order for identical member paths", async () => {
        const { view } = await createHeadlessEngine({
            data: { values: [{ first: 1, second: 2 }] },
            layer: ["first", "second"].map((field) => ({
                name: "series",
                mark: "point",
                encoding: {
                    x: { field, type: "quantitative" },
                    color: { field, type: "nominal", legend: {} },
                },
            })),
        });
        try {
            const [first, second] =
                /** @type {import("../view/layerView.js").default} */ (view)
                    .children;
            expect(first.getPathString()).toBe(second.getPathString());
            expect(getScaleDomain(first, "color")).toEqual([1, 2]);
            expect(first.getAxisResolution("x").getTitle()).toBe(
                "first, second"
            );
            expect(
                first.getLegendResolution("color").getLegendDefs()[0].legend
                    .title
            ).toBe("first");
        } finally {
            view.disposeSubtree();
        }
    });

    test("axis props and explicit title do not depend on member registration order", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {
            // Ignore expected conflict warning for this test.
        });

        const memberA = createAxisMember({
            path: "root/a",
            tickColor: "red",
            title: "Title A",
            sharedScaleResolution: {},
        });
        const memberB = createAxisMember({
            path: "root/b",
            tickColor: "blue",
            title: "Title B",
            sharedScaleResolution: memberA.view.getScaleResolution(),
        });

        /** @param {any[]} members */
        const create = (members) => {
            const resolution = new AxisResolution(
                "x",
                memberA.view.getScaleResolution(),
                /** @type {any} */ ({ resolutions: { scale: {} } })
            );
            for (const member of members) {
                resolution.registerMember(member);
            }
            return {
                axisProps: resolution.getAxisProps(),
                title: resolution.getTitle(),
            };
        };

        const forward = create([memberA, memberB]);
        const reverse = create([memberB, memberA]);

        expect(forward.axisProps.tickColor).toBe("red");
        expect(reverse.axisProps.tickColor).toBe("red");
        expect(forward.title).toBe("Title A");
        expect(reverse.title).toBe("Title A");

        warn.mockRestore();
    });

    test("scale props do not depend on member registration order", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {
            // Ignore expected conflict warning for this test.
        });

        const memberA = createScaleMember("root/a", "viridis");
        const memberB = createScaleMember("root/b", "blues");

        /** @param {import("./scaleResolution.js").ScaleResolutionMember[]} members */
        const resolve = (members) =>
            resolveScalePropsBase({
                channel: "color",
                dataType: "nominal",
                // `resolveScalePropsBase()` now expects the caller to provide the
                // canonical member order, which production gets from
                // ScaleResolution before merging scale props.
                orderedMembers: orderResolutionMembers(new Set(members)),
                isExplicitDomain: false,
                configScopes: [INTERNAL_DEFAULT_CONFIG],
            });

        const forward = resolve([memberA, memberB]);
        const reverse = resolve([memberB, memberA]);

        expect(forward.scheme).toBe("viridis");
        expect(reverse.scheme).toBe("viridis");

        warn.mockRestore();
    });
});
