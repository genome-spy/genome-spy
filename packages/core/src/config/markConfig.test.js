import { describe, expect, test } from "vitest";
import { resolveCoreBaseConfig } from "./resolveConfig.js";
import { INTERNAL_DEFAULT_CONFIG } from "./defaultConfig.js";
import { getConfiguredMarkDefaults } from "./markConfig.js";

describe("markConfig", () => {
    test("mark and point presets precede their own properties and implicit styles", () => {
        const config = {
            style: {
                faded: { opacity: 0.6, color: "red" },
                small: { size: 7, color: "teal", xOffset: 3 },
                point: { xOffset: 4 },
            },
            mark: { style: "faded" },
            point: { style: "small" },
        };
        for (const scopes of [
            resolveCoreBaseConfig(undefined, config),
            [...resolveCoreBaseConfig(), config],
        ]) {
            expect(
                getConfiguredMarkDefaults(scopes, "point", undefined)
            ).toMatchObject({
                opacity: 0.6,
                color: "teal",
                size: 7,
                xOffset: 4,
            });
        }
        // An explicit choice equal to the built-in size still beats the style.
        const scopes = resolveCoreBaseConfig(undefined, {
            ...config,
            point: { style: "small", size: 100 },
        });
        expect(getConfiguredMarkDefaults(scopes, "point", undefined).size).toBe(
            100
        );
    });

    test("a local mark preset drops properties supplied by the old preset", () => {
        const defaults = getConfiguredMarkDefaults(
            [
                {
                    point: { style: "ring", size: 12 },
                    style: { ring: { filled: false } },
                },
                {
                    point: { style: "blue" },
                    style: { blue: { color: "blue" } },
                },
            ],
            "point",
            undefined
        );
        expect(defaults).toMatchObject({ size: 12, color: "blue" });
        expect(defaults).not.toHaveProperty("filled");
    });

    test("generic opacity applies unless a mark-specific bucket overrides it", () => {
        const pointDefaults = getConfiguredMarkDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    mark: { opacity: 0.35 },
                },
            ],
            "point",
            undefined
        );

        expect(pointDefaults.opacity).toBe(0.35);

        const textDefaults = getConfiguredMarkDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    mark: { opacity: 0.45 },
                    text: { opacity: 0.8 },
                },
            ],
            "text",
            undefined
        );

        expect(textDefaults.opacity).toBe(0.8);
    });

    test("closest scope wins for same bucket", () => {
        const defaults = getConfiguredMarkDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                { point: { size: 7 } },
                { point: { size: 13 } },
            ],
            "point",
            undefined
        );

        expect(defaults.size).toBe(13);
    });

    test("style buckets merge after mark buckets across scopes", () => {
        const defaults = getConfiguredMarkDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    mark: { color: "blue" },
                    point: { size: 11 },
                    style: {
                        emphasis: { color: "purple", opacity: 0.5 },
                    },
                },
                {
                    style: {
                        emphasis: { color: "black" },
                        override: { opacity: 0.8 },
                    },
                },
            ],
            "point",
            ["emphasis", "override"]
        );

        expect(defaults.color).toBe("black");
        expect(defaults.size).toBe(11);
        expect(defaults.opacity).toBe(0.8);
    });

    test("tick resolves through tick config buckets", () => {
        const defaults = getConfiguredMarkDefaults(
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    rule: {
                        color: "orange",
                    },
                    tick: {
                        color: "seagreen",
                        thickness: 4,
                    },
                },
            ],
            "tick",
            undefined
        );

        expect(defaults.color).toBe("seagreen");
        expect(defaults.thickness).toBe(4);
    });

    test("resolves built-in arrow style buckets", () => {
        const arrow = getConfiguredMarkDefaults(
            [INTERNAL_DEFAULT_CONFIG],
            "arrow",
            undefined
        );
        expect(arrow).not.toHaveProperty("headRepeat");
        expect(arrow).not.toHaveProperty("headWidthUnit");
        expect(arrow).not.toHaveProperty("stemWidth");
        expect(arrow).not.toHaveProperty("stemWidthUnit");

        const transcript = getConfiguredMarkDefaults(
            [INTERNAL_DEFAULT_CONFIG],
            "arrow",
            "arrow-transcript"
        );
        expect(transcript.headShape).toBe("open");
        expect(transcript.headSpacing).not.toBeNull();

        const block = getConfiguredMarkDefaults(
            [INTERNAL_DEFAULT_CONFIG],
            "arrow",
            "arrow-block"
        );
        expect(block.size).toHaveProperty("band");
        expect(block.startNotch).toBe(false);

        const blockNotch = getConfiguredMarkDefaults(
            [INTERNAL_DEFAULT_CONFIG],
            "arrow",
            "arrow-block-notch"
        );
        expect(blockNotch.size).toHaveProperty("band");
        expect(blockNotch.startNotch).toBe(true);
    });
});
