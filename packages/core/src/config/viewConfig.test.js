import { describe, expect, test } from "vitest";
import { INTERNAL_DEFAULT_CONFIG } from "./defaultConfig.js";
import { getConfiguredViewBackground } from "./viewConfig.js";

describe("viewConfig", () => {
    test("merges view config with explicit view overrides", () => {
        const background = getConfiguredViewBackground(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    view: {
                        fill: "gold",
                        stroke: "black",
                    },
                },
                {
                    view: {
                        fillOpacity: 0.4,
                    },
                },
            ],
            {
                fill: "tomato",
            }
        );

        expect(background.fill).toBe("tomato");
        expect(background.stroke).toBe("black");
        expect(background.fillOpacity).toBe(0.4);
    });

    test("applies implicit cell style defaults", () => {
        const background = getConfiguredViewBackground([
            {
                style: {
                    cell: {
                        fill: "mintcream",
                        stroke: "slategray",
                        strokeWidth: 2,
                    },
                },
            },
        ]);

        expect(background.fill).toBe("mintcream");
        expect(background.stroke).toBe("slategray");
        expect(background.strokeWidth).toBe(2);
    });

    test("explicit names follow local cell defaults and inherit scoped dependencies", () => {
        const scopes = [
            {
                style: {
                    cell: { fill: "oldlace" },
                    accent: { stroke: "black" },
                    panel: { style: "accent" },
                },
            },
            {
                view: { fill: "mintcream" },
                style: {
                    cell: { stroke: "gray" },
                    accent: { strokeOpacity: 0.6 },
                },
            },
        ];
        expect(
            getConfiguredViewBackground(scopes, { style: "panel" })
        ).toMatchObject({
            fill: "mintcream",
            stroke: "black",
            strokeOpacity: 0.6,
        });
    });

    test("a local cell preset replaces its inherited references", () => {
        const background = getConfiguredViewBackground([
            {
                style: {
                    cell: { style: "dark", strokeWidth: 2 },
                    dark: { fill: "black" },
                },
            },
            {
                view: { stroke: "red" },
                style: {
                    cell: { style: "border" },
                    border: {
                        stroke: "gray",
                        strokeWidth: 1,
                        fillOpacity: 0.1,
                    },
                },
            },
            { view: { fillOpacity: 0.5 } },
        ]);
        expect(background).toEqual({
            strokeWidth: 2,
            stroke: "gray",
            fillOpacity: 0.5,
        });
    });

    test("explicit view properties override style and config defaults", () => {
        const background = getConfiguredViewBackground(
            [
                {
                    view: {
                        fill: "gold",
                        stroke: "black",
                    },
                    style: {
                        cell: {
                            fill: "lightgray",
                            stroke: "darkgray",
                        },
                        emphasis: {
                            fill: "purple",
                        },
                    },
                },
            ],
            {
                style: "emphasis",
                fill: "tomato",
            }
        );

        expect(background.fill).toBe("tomato");
        expect(background.stroke).toBe("darkgray");
    });
});
