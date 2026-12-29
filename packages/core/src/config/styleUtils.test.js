import { expect, test } from "vitest";
import { INTERNAL_DEFAULT_CONFIG } from "./defaultConfig.js";
import { getConfiguredStyleConfig } from "./styleUtils.js";
import { getConfiguredMarkDefaults } from "./markConfig.js";
import { resolveCoreBaseConfig } from "./resolveConfig.js";

test("a named list preserves order across scopes and intermediate tooltip resets", () => {
    const names = ["base", "special"];
    /** @type {import("../spec/config.js").GenomeSpyConfig[]} */
    const scopes = [
        {
            point: { tooltip: { handler: "default", params: { x: 1 } } },
            style: {
                special: { color: "lavender", tooltip: { handler: "other" } },
                wrapped: { style: names },
            },
        },
        {
            style: {
                point: { color: "blue" },
                base: { color: "teal", tooltip: null },
            },
        },
    ];

    for (const style of [names, "wrapped"]) {
        expect(getConfiguredMarkDefaults(scopes, "point", style)).toEqual({
            color: "lavender",
            tooltip: { handler: "other" },
        });
    }
});

test("replacing a preset drops only its contributions", () => {
    const scopes = [
        ...resolveCoreBaseConfig(),
        {
            style: {
                normal: { tickCount: 3 },
                signal: { style: "normal", grid: true },
            },
        },
        { style: { signal: { style: "igv-axis" } } },
    ];
    const signal = getConfiguredStyleConfig(scopes, "signal");
    expect(signal.grid).toBe(true);
    expect(signal.tickEndpoints).toBe("only");
    expect(signal).not.toHaveProperty("tickCount");

    expect(
        getConfiguredStyleConfig(
            [...scopes, { style: { signal: { style: null } } }],
            "signal"
        )
    ).toEqual({ grid: true });
});

test("only cycles on the active path fail, with the chain", () => {
    const style = {
        a: { style: ["b", "c"] },
        b: { style: "shared" },
        c: { style: ["shared", "missing"] },
        shared: { size: 9 },
    };
    expect(getConfiguredStyleConfig([{ style }], "a")).toEqual({ size: 9 });
    expect(() =>
        getConfiguredStyleConfig([{ style: { a: { style: "a" } } }], "a")
    ).toThrow("a → a");
    const loop = { style: { shared: { style: "a" } } };
    expect(() => getConfiguredStyleConfig([{ style }, loop], "a")).toThrow(
        "a → b → shared → a"
    );
    expect(
        getConfiguredStyleConfig(
            [{ style }, loop, { style: { shared: { style: [] } } }],
            "a"
        )
    ).toEqual({ size: 9 });
});

test("the gradient brush preset wins over local shared brush defaults", () => {
    const brush = getConfiguredMarkDefaults(
        [
            ...resolveCoreBaseConfig(),
            { style: { "selection-brush": { strokeOpacity: 0.35 } } },
        ],
        "rect",
        ["selection-brush", "gradient-selection-brush"]
    );
    expect(brush.strokeOpacity).toBe(1);
});

test("merges named style config across scopes", () => {
    const style = getConfiguredStyleConfig(
        [
            INTERNAL_DEFAULT_CONFIG,
            { style: { overlay: { fontSize: 18 } } },
            { style: { overlay: { color: "seagreen" } } },
        ],
        "overlay"
    );

    expect(style.fontSize).toBe(18);
    expect(style.color).toBe("seagreen");
    expect(style.anchor).toBe("start");
});

test("track titles can switch placement without retaining side alignment", () => {
    const scopes = [INTERNAL_DEFAULT_CONFIG];
    expect(getConfiguredStyleConfig(scopes, "track-title").orient).toBe("left");
    const title = getConfiguredStyleConfig(
        [
            ...scopes,
            {
                style: {
                    "track-title": { style: "overlay-title", fontSize: 17 },
                },
            },
        ],
        "track-title"
    );
    expect(title).toMatchObject({
        orient: "top",
        align: "left",
        reserve: false,
        fontSize: 17,
    });
});
