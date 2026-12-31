import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import { describe, expect, test } from "vitest";
import { INTERNAL_DEFAULT_CONFIG } from "../config/defaultConfig.js";
import { resolveScalePropsBase } from "./scalePropsResolver.js";

/**
 * @param {import("../spec/channel.js").Type} type
 */
function resolveColorScale(type) {
    return resolveScalePropsBase({
        channel: "color",
        dataType: type,
        orderedMembers: [
            /** @type {import("./scaleResolution.js").ScaleResolutionMember} */ ({
                channel: "color",
                view: /** @type {any} */ ({}),
                channelDef: {},
                contributesToDomain: true,
            }),
        ],
        isExplicitDomain: false,
        configScopes: [
            INTERNAL_DEFAULT_CONFIG,
            {
                scale: {
                    nominalColorScheme: "set3",
                    ordinalColorScheme: "purples",
                    quantitativeColorScheme: "inferno",
                },
            },
        ],
    });
}

describe("scale scheme selection", () => {
    test("nominal uses nominalColorScheme", () => {
        expect(resolveColorScale("nominal").scheme).toBe("set3");
    });

    test("ordinal uses ordinalColorScheme", () => {
        expect(resolveColorScale("ordinal").scheme).toBe("purples");
    });

    test("quantitative uses quantitativeColorScheme", () => {
        expect(resolveColorScale("quantitative").scheme).toBe("inferno");
    });
});

/**
 * @param {import("../spec/scale.js").Scale} scale
 * @returns {import("../spec/view.js").UnitSpec}
 */
function plot(scale) {
    return {
        mark: "rect",
        data: { values: [{ v: 0.5 }] },
        encoding: { fill: { field: "v", type: "quantitative", scale } },
    };
}

describe("named scale styles", () => {
    test("resolves shared names once and preserves live registration rules", async () => {
        const { view } = await createHeadlessEngine({
            params: [{ name: "end", value: "blue" }],
            config: {
                style: { signal: { range: ["white", { expr: "end" }] } },
            },
            layer: [
                {
                    ...plot({ style: "signal", domain: [0, 1] }),
                    params: [{ name: "end", value: "green" }],
                },
            ],
        });
        try {
            const layer =
                /** @type {import("../view/layerView.js").default} */ (view);
            const scale = view.getScaleResolution("fill").getScale();
            expect(scale.range()).toEqual(["white", "green"]);
            await layer.addChildSpec(
                plot({ style: ["signal"], domain: [0, 1] })
            );
            await layer.addChildSpec(plot({ style: [] }));
            await expect(
                layer.addChildSpec(plot({ style: "other" }))
            ).rejects.toThrow(/Cannot change/);
            expect(scale.range()).toEqual(["white", "blue"]);
            await layer.removeChildAt(2);
            await layer.removeChildAt(1);
            layer.children[0].paramRuntime.setValue("end", "red");
            expect(scale.range()).toEqual(["white", "red"]);
        } finally {
            view.disposeSubtree();
        }
    });

    test("a direct mapping beats a shared style without binding its expression", async () => {
        const direct = { range: ["white", { expr: "end" }] };
        const { view } = await createHeadlessEngine({
            params: [{ name: "end", value: "blue" }],
            config: {
                style: {
                    signal: { scheme: { expr: "unbound" }, color: "red" },
                },
            },
            layer: [
                {
                    ...plot({ style: "signal", ...direct }),
                    mark: { type: "rect", style: "signal" },
                },
                plot(structuredClone(direct)),
            ],
        });
        try {
            expect(view.getScaleResolution("fill").getScale().range()).toEqual([
                "white",
                "blue",
            ]);
        } finally {
            view.disposeSubtree();
        }
    });

    test("uses the last inherited mapping and resolves a named range", async () => {
        const { view } = await createHeadlessEngine({
            ...plot({ style: ["base", "signal"] }),
            config: [
                {
                    style: {
                        base: { scheme: "magma" },
                        signal: { style: "parent" },
                        parent: { scheme: "inferno" },
                    },
                },
                {
                    style: { parent: { range: "ramp" } },
                    range: { ramp: "blues" },
                },
            ],
        });
        try {
            expect(
                view.getScaleResolution("fill").getScale().props.scheme
            ).toBe("blues");
        } finally {
            view.disposeSubtree();
        }
    });

    test("keeps the threshold boundary when a style supplies stroke colors", async () => {
        const { view } = await createHeadlessEngine({
            config: { style: { signed: { range: ["red", "blue"] } } },
            data: { values: [{ v: 0 }] },
            mark: "point",
            encoding: {
                stroke: {
                    field: "v",
                    type: "quantitative",
                    scale: { type: "threshold", domain: [0], style: "signed" },
                },
            },
        });
        try {
            const scale = view.getScaleResolution("stroke").getScale();
            expect([-1, 0, 1].map(scale)).toEqual(["red", "blue", "blue"]);
        } finally {
            view.disposeSubtree();
        }
    });

    test("rejects incompatible shared selectors and mappings", async () => {
        await expect(
            createHeadlessEngine(
                plot({ style: "missing", range: "heatmap", scheme: "blues" })
            )
        ).rejects.toThrow(/both range and scheme/);
        await expect(
            createHeadlessEngine({
                layer: [plot({ style: "a" }), plot({ style: "b" })],
            })
        ).rejects.toThrow(/fill.*a.*b/);
        await expect(
            createHeadlessEngine({
                layer: [
                    plot({ style: "a", range: ["red"] }),
                    plot({ scheme: "magma" }),
                ],
            })
        ).rejects.toThrow(/Conflicting color mappings/);
        await expect(
            createHeadlessEngine({
                mark: "point",
                data: { values: [{ v: 1 }] },
                encoding: {
                    size: {
                        field: "v",
                        type: "quantitative",
                        scale: { style: "a" },
                    },
                },
            })
        ).rejects.toThrow(/only supported.*size/);
    });
});
