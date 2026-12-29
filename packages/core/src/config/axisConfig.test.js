import { describe, expect, test } from "vitest";
import { getConfiguredAxisDefaults } from "./axisConfig.js";
import { INTERNAL_DEFAULT_CONFIG } from "./defaultConfig.js";
import { resolveCoreBaseConfig } from "./resolveConfig.js";

describe("axisConfig", () => {
    test("merges axis buckets in precedence order", () => {
        const defaults = getConfiguredAxisDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    axis: { tickColor: "blue" },
                    axisX: { tickSize: 11 },
                    axisBottom: { labelColor: "orange" },
                    axisQuantitative: { domainColor: "pink" },
                },
            ],
            {
                channel: "x",
                orient: "bottom",
                type: "quantitative",
            }
        );

        expect(defaults.tickColor).toBe("blue");
        expect(defaults.tickSize).toBe(11);
        expect(defaults.labelColor).toBe("orange");
        expect(defaults.domainColor).toBe("pink");
    });

    test("internal defaults express adaptive tick counts through axis length", () => {
        const xDefaults = getConfiguredAxisDefaults([INTERNAL_DEFAULT_CONFIG], {
            channel: "x",
            orient: "bottom",
            type: "quantitative",
        });
        const yDefaults = getConfiguredAxisDefaults([INTERNAL_DEFAULT_CONFIG], {
            channel: "y",
            orient: "left",
            type: "quantitative",
        });
        const locusDefaults = getConfiguredAxisDefaults(
            [INTERNAL_DEFAULT_CONFIG],
            {
                channel: "x",
                orient: "bottom",
                type: "locus",
            }
        );

        expect(xDefaults.tickCount).toEqual({
            expr: "round(axisLength / (30 + 55 * smoothstep(100, 700, axisLength)))",
        });
        expect(yDefaults.tickCount).toEqual(xDefaults.tickCount);
        expect(locusDefaults.tickCount).toEqual({
            expr: "round(axisLength / 85)",
        });
    });

    test.each([undefined, { mark: { color: "red" } }])(
        "Vega-Lite keeps locus tick spacing with host theme %j",
        (host) => {
            const scopes = resolveCoreBaseConfig("vegalite", host);
            const xDefaults = getConfiguredAxisDefaults(scopes, {
                channel: "x",
                type: "quantitative",
            });
            const yDefaults = getConfiguredAxisDefaults(scopes, {
                channel: "y",
                type: "quantitative",
            });
            const locus = getConfiguredAxisDefaults(scopes, {
                channel: "x",
                type: "locus",
            });

            expect(xDefaults.tickCount).toEqual({
                expr: "ceil(axisLength / 40)",
            });
            expect(yDefaults.tickCount).toEqual(xDefaults.tickCount);
            expect(locus.tickCount).toEqual(
                INTERNAL_DEFAULT_CONFIG.axisLocus.tickCount
            );
        }
    );

    test("closest scope wins for same axis bucket", () => {
        const defaults = getConfiguredAxisDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                { axisX: { tickSize: 7 } },
                { axisX: { tickSize: 13 } },
            ],
            {
                channel: "x",
                orient: "bottom",
                type: "quantitative",
            }
        );

        expect(defaults.tickSize).toBe(13);
    });

    test("locus bucket contributes genome-specific defaults", () => {
        const defaults = getConfiguredAxisDefaults([INTERNAL_DEFAULT_CONFIG], {
            channel: "x",
            orient: "bottom",
            type: "locus",
        });

        expect(defaults.chromTicks).toBe(true);
        expect(defaults.chromGridDash).toEqual([1, 5]);
    });

    test("style buckets merge after axis buckets", () => {
        const defaults = getConfiguredAxisDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    axis: { tickColor: "blue" },
                    axisBottom: { labelColor: "orange" },
                    style: {
                        emphasis: { tickColor: "purple" },
                        override: { tickColor: "black", domainColor: "pink" },
                    },
                },
            ],
            {
                channel: "x",
                orient: "bottom",
                type: "quantitative",
                style: ["emphasis", "override"],
            }
        );

        expect(defaults.tickColor).toBe("black");
        expect(defaults.labelColor).toBe("orange");
        expect(defaults.domainColor).toBe("pink");
    });

    test("axis bucket styles contribute defaults", () => {
        const defaults = getConfiguredAxisDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    axisX: { style: "emphasis" },
                    style: {
                        emphasis: { tickColor: "purple", labelColor: "orange" },
                    },
                },
            ],
            {
                channel: "x",
                orient: "bottom",
                type: "quantitative",
            }
        );

        expect(defaults.tickColor).toBe("purple");
        expect(defaults.labelColor).toBe("orange");
    });

    test("axis bucket styles resolve inherited style buckets", () => {
        const defaults = getConfiguredAxisDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    style: {
                        emphasis: { tickColor: "purple" },
                    },
                },
                { axisX: { style: "emphasis" } },
            ],
            {
                channel: "x",
                orient: "bottom",
                type: "quantitative",
            }
        );

        expect(defaults.tickColor).toBe("purple");
    });

    test("local style buckets override inherited axis bucket styles", () => {
        const defaults = getConfiguredAxisDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    style: {
                        emphasis: { tickColor: "purple" },
                    },
                },
                {
                    axisX: { style: "emphasis" },
                    style: {
                        emphasis: { tickColor: "red", labelColor: "orange" },
                    },
                },
            ],
            {
                channel: "x",
                orient: "bottom",
                type: "quantitative",
            }
        );

        expect(defaults.tickColor).toBe("red");
        expect(defaults.labelColor).toBe("orange");
    });

    test("axis bucket properties override axis bucket style", () => {
        const defaults = getConfiguredAxisDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    axisX: { style: "emphasis", tickColor: "blue" },
                    style: {
                        emphasis: { tickColor: "purple", labelColor: "orange" },
                    },
                },
            ],
            {
                channel: "x",
                orient: "bottom",
                type: "quantitative",
            }
        );

        expect(defaults.tickColor).toBe("blue");
        expect(defaults.labelColor).toBe("orange");
    });

    test("replacing a channel preset keeps direct properties and other buckets", () => {
        const parent = {
            axis: { style: "shared" },
            axisY: { style: "loop", tickSize: 8 },
            style: {
                loop: { style: "loop" },
                shared: { labelColor: "purple" },
                standard: { tickCount: 3 },
            },
        };
        const child = { axisY: { style: "standard" } };
        const y = /** @type {const} */ ({ channel: "y" });
        expect(getConfiguredAxisDefaults([parent, child], y)).toMatchObject({
            tickSize: 8,
            labelColor: "purple",
            tickCount: 3,
        });
        expect(
            getConfiguredAxisDefaults([parent, { axisY: { style: [] } }], y)
                .labelColor
        ).toBe("purple");

        // A guide reset blocks earlier references even after another preset.
        expect(
            getConfiguredAxisDefaults(
                [parent, { axisY: { style: null } }, child],
                y
            ).labelColor
        ).toBeUndefined();
    });

    test("explicit axis style overrides bucket styles", () => {
        const defaults = getConfiguredAxisDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    axisX: { style: "emphasis" },
                    style: {
                        emphasis: { tickColor: "purple" },
                        override: { tickColor: "black" },
                    },
                },
            ],
            {
                channel: "x",
                orient: "bottom",
                type: "quantitative",
                style: "override",
            }
        );

        expect(defaults.tickColor).toBe("black");
    });

    test("a reset drops cyclic guide references before expanding styles", () => {
        const scopes = [
            {
                axisY: { style: "loop", tickSize: 8 },
                style: { loop: { style: "loop" } },
            },
        ];
        expect(
            getConfiguredAxisDefaults(scopes, { channel: "y", style: null })
                .tickSize
        ).toBe(8);
    });

    test("theme and root axis references override fallbacks and see local definitions", () => {
        const config = {
            axis: { style: "labels" },
            style: { labels: { labelColor: "red" } },
        };
        for (const scopes of [
            resolveCoreBaseConfig(undefined, config),
            [...resolveCoreBaseConfig(), config],
        ]) {
            expect(
                getConfiguredAxisDefaults(scopes, { channel: "x" }).labelColor
            ).toBe("red");
            expect(
                getConfiguredAxisDefaults(
                    [...scopes, { style: { labels: { labelColor: "blue" } } }],
                    { channel: "x" }
                ).labelColor
            ).toBe("blue");
        }
    });

    test("closest scope wins for the same style bucket", () => {
        const defaults = getConfiguredAxisDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                { style: { emphasis: { tickColor: "blue" } } },
                { style: { emphasis: { tickColor: "red" } } },
            ],
            {
                channel: "x",
                orient: "bottom",
                type: "quantitative",
                style: "emphasis",
            }
        );

        expect(defaults.tickColor).toBe("red");
    });
});
