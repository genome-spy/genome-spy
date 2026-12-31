import { mergeConfigScopes } from "./mergeConfig.js";
import { describe, expect, test } from "vitest";
import { INTERNAL_DEFAULT_CONFIG } from "./defaultConfig.js";
import {
    resolveBaseConfig,
    resolveImportedSpecConfig,
} from "./resolveConfig.js";
import { getBuiltInThemeBackground, resolveThemeSelection } from "./themes.js";

describe("resolveConfig", () => {
    test("resolves base config from defaults and theme", () => {
        const base = mergeConfigScopes(
            resolveBaseConfig({
                defaultConfig: INTERNAL_DEFAULT_CONFIG,
                theme: {
                    mark: { color: "tomato" },
                    point: { size: 200 },
                },
            })
        );

        expect(base.mark.color).toBe("tomato");
        expect(base.point.size).toBe(200);
        expect(base.scale.nominalColorScheme).toBe("tableau10");
    });

    test("built-in theme is merged before user theme", () => {
        const base = mergeConfigScopes(
            resolveBaseConfig({
                defaultConfig: INTERNAL_DEFAULT_CONFIG,
                builtInTheme: {
                    mark: { color: "steelblue" },
                },
                theme: {
                    mark: { color: "tomato" },
                },
            })
        );

        expect(base.mark.color).toBe("tomato");
    });

    test("unknown built-in theme throws", () => {
        expect(() =>
            resolveThemeSelection(/** @type {any} */ ("no-such-theme"))
        ).toThrow("Unknown theme");
    });

    test("additional built-in themes resolve", () => {
        const genomespy = resolveThemeSelection("genomespy");
        expect(genomespy.mark.color).toBe("#4c78a8");

        const quartz = resolveThemeSelection("quartz");
        expect(quartz.mark.color).toBe("#ab5787");
        expect(quartz.axisY.domain).toBe(false);
        expect(quartz.axis.domain).toBe(true);
        expect(quartz.point.filled).toBe(false);

        const dark = resolveThemeSelection("dark");
        expect(dark.view.fill).toBe("#333");
        expect(dark.axis.labelColor).toBe("#fff");
        expect(dark.axis.grid).toBe(false);

        const fiveThirtyEight = resolveThemeSelection("fivethirtyeight");
        expect(fiveThirtyEight.mark.color).toBe("#30a2da");
        expect(fiveThirtyEight.axis.grid).toBe(true);
        expect(fiveThirtyEight.point.filled).toBe(true);

        const urbanInstitute = resolveThemeSelection("urbaninstitute");
        expect(urbanInstitute.mark.color).toBe("#1696d2");
        expect(urbanInstitute.axisY.gridColor).toBe("#DEDDDD");
        expect(urbanInstitute.axis.domain).toBe(true);
        expect(urbanInstitute.view.stroke).toBe("#000000");
        expect(urbanInstitute.view.strokeOpacity).toBe(0);
    });

    test("vegalite and derived themes use Vega-Lite view size defaults", () => {
        for (const themeName of /** @type {const} */ ([
            "vegalite",
            "quartz",
            "dark",
            "fivethirtyeight",
            "urbaninstitute",
        ])) {
            const theme = resolveThemeSelection(themeName);
            expect(theme.view.continuousWidth).toBe(300);
            expect(theme.view.continuousHeight).toBe(300);
            expect(theme.view.step).toBe(20);
        }
    });

    test("exposes built-in theme background for root resolution", () => {
        expect(getBuiltInThemeBackground("vegalite")).toBeUndefined();
        expect(getBuiltInThemeBackground("dark")).toBe("#333");
    });

    test("replaces whole style mappings across named configs and import overrides", () => {
        const panel = {
            style: { signal: { range: ["white", "blue"], color: "red" } },
        };
        const name = { expr: "palette" };
        const merged = resolveImportedSpecConfig(
            {
                config: [
                    {
                        style: {
                            signal: {
                                scheme: { name: "magma", extent: [0, 0.5] },
                            },
                        },
                    },
                    { style: { signal: { scheme: { name } } } },
                ],
            },
            { config: "panel" },
            { namedConfigs: new Map([["panel", panel]]) }
        );
        expect(merged.style.signal).toEqual({ color: "red", scheme: { name } });
        expect(
            /** @type {import("../spec/scale.js").SchemeParams} */ (
                merged.style.signal.scheme
            ).name
        ).toBe(name);
        expect(panel.style.signal.range).toEqual(["white", "blue"]);
    });

    test("rejects ambiguous styles even if overridden", () => {
        expect(() =>
            resolveImportedSpecConfig(
                { config: { style: { bad: { scheme: "magma" } } } },
                {
                    config: {
                        style: { bad: { scheme: "blues", range: ["red"] } },
                    },
                },
                { namedConfigs: new Map() }
            )
        ).toThrow(/range and scheme.*bad/);
    });

    test("each import config array merges independently before applying overrides", () => {
        const panel = {
            point: { tooltip: { handler: "panel", params: { x: 1 } } },
            axis: { style: ["old", "extra"] },
        };
        const merged = resolveImportedSpecConfig(
            {
                config: [
                    { point: { tooltip: null } },
                    {
                        point: { tooltip: { handler: "site" } },
                        axis: { style: ["new"] },
                    },
                ],
            },
            { config: "panel" },
            { namedConfigs: new Map([["panel", panel]]) }
        );

        // The intermediate reset is local to the import-site array.
        expect(merged.point.tooltip).toEqual({
            handler: "site",
            params: { x: 1 },
        });
        expect(merged.axis.style).toEqual(["new"]);
        expect(panel.axis.style).toEqual(["old", "extra"]);
    });
});
