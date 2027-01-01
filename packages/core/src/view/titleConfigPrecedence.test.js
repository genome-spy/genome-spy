import { describe, expect, test } from "vitest";
import { resolveCoreBaseConfig } from "../config/resolveConfig.js";
import { INTERNAL_DEFAULT_CONFIG } from "../config/defaultConfig.js";
import Padding from "./layout/padding.js";
import TitleView from "./titleView.js";
import ContainerView from "./containerView.js";
import { createTestViewContext } from "./testUtils.js";

function createFontContext() {
    return /** @type {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} */ ({
        textMetrics: {
            requestFont: () => ({
                measureWidth: (text, size) => text.length * size,
                getHeight: (size) => size * 0.9,
            }),
            waitUntilReady: async () => undefined,
        },
    });
}

/**
 * @param {string | import("../spec/title.js").Title} title
 * @param {import("../spec/config.js").GenomeSpyConfig[]} [configScopes]
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} [fontContext]
 * @returns {import("../spec/view.js").UnitSpec[]}
 */
function createTitleUnits(title, configScopes = [], fontContext) {
    return Array.from(createTitleView(title, configScopes, fontContext)).map(
        (view) => view.spec
    );
}

/**
 * @param {string | import("../spec/title.js").Title} title
 * @param {import("../spec/config.js").GenomeSpyConfig[]} [configScopes]
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} [fontContext]
 * @returns {TitleView}
 */
function createTitleView(title, configScopes = [], fontContext) {
    const titleView = createTitleViewOrUndefined(
        title,
        configScopes,
        fontContext
    );
    if (!titleView) {
        throw new Error("Expected the title to produce a TitleView.");
    }

    return titleView;
}

/**
 * @param {string | import("../spec/title.js").Title} title
 * @param {import("../spec/config.js").GenomeSpyConfig[]} [configScopes]
 * @param {{ textMetrics: import("../fonts/textMetrics.js").TextMetricsProvider }} [fontContext]
 * @returns {TitleView | undefined}
 */
function createTitleViewOrUndefined(title, configScopes = [], fontContext) {
    const context = createTestViewContext();
    if (fontContext) {
        context.textMetrics = /** @type {any} */ (fontContext.textMetrics);
    }

    const parent = new ContainerView(
        { layer: [] },
        context,
        null,
        null,
        "parent"
    );
    const titleView = TitleView.create(
        title,
        configScopes,
        context,
        parent,
        parent,
        "title"
    );
    return titleView;
}

/**
 * @param {import("../spec/view.js").UnitSpec} spec
 * @returns {import("../spec/mark.js").TextProps}
 */
function getTextMark(spec) {
    expect(typeof spec.mark).toBe("object");
    return /** @type {import("../spec/mark.js").TextProps} */ (spec.mark);
}

describe("title config precedence", () => {
    test("a declared title takes its text from config, styles or an explicit override", () => {
        const scopes = resolveCoreBaseConfig(undefined, {
            title: { text: "Default" },
            style: { caption: { text: "Caption" } },
        });
        const styled = { style: "caption" };
        expect(createTitleView({}, scopes).titleSpec.text).toBe("Default");
        expect(createTitleView(styled, scopes).titleSpec.text).toBe("Caption");
        expect(
            createTitleView({ ...styled, text: "Mine" }, scopes).titleSpec.text
        ).toBe("Mine");
        expect(
            createTitleViewOrUndefined({ ...styled, text: "" }, scopes)
        ).toBeUndefined();
        expect(createTitleViewOrUndefined(styled)).toBeUndefined();
    });

    test("title defaults merge across scopes", () => {
        const view = createTitleView("Hello", [
            INTERNAL_DEFAULT_CONFIG,
            { title: { fontSize: 20 } },
            { title: { color: "crimson" } },
        ]);
        expect(view.titleSpec).toMatchObject({
            anchor: "middle",
            color: "crimson",
            fontSize: 20,
        });
    });

    test("group-title style applies by default when title.style is omitted", () => {
        const [title] = createTitleUnits(
            {
                text: "Hello",
            },
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    style: {
                        "group-title": {
                            color: "rebeccapurple",
                            fontSize: 20,
                        },
                    },
                },
            ]
        );

        expect(/** @type {any} */ (title.mark).size).toBe(20);
        expect(/** @type {any} */ (title.mark).color).toBe("rebeccapurple");
    });

    test("orient none from default title style suppresses the title", () => {
        const title = createTitleViewOrUndefined(
            {
                text: "Hello",
            },
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    style: {
                        "group-title": {
                            orient: "none",
                        },
                    },
                },
            ]
        );

        expect(title).toBeUndefined();
    });

    test("title presets replace the implicit group style and allow local overrides", () => {
        const config = {
            style: { titleSpicy: { color: "#ffe082", fontSize: 17 } },
            title: { style: ["group-title", "titleSpicy"] },
        };
        for (const scopes of [
            resolveCoreBaseConfig(undefined, config),
            [...resolveCoreBaseConfig("dark"), config],
        ]) {
            const [unit] = createTitleUnits("Hello", scopes);
            expect(getTextMark(unit)).toMatchObject({
                color: "#ffe082",
                size: 17,
            });
            const [explicit] = createTitleUnits(
                { text: "Hi", style: "overlay-title", fontSize: 21 },
                scopes
            );
            expect(getTextMark(explicit)).toMatchObject({
                color: "#ffe082",
                size: 21,
                baseline: "top",
            });
        }
    });

    test("a configured side title keeps its preset angle and baseline", () => {
        const scopes = resolveCoreBaseConfig(undefined, {
            title: { style: "track-title" },
        });
        expect(createTitleView("Hello", scopes).titleSpec).toMatchObject({
            orient: "left",
            angle: 0,
            baseline: "middle",
        });
    });

    test("explicit title properties override config defaults", () => {
        const [title] = createTitleUnits(
            {
                text: "Hello",
                style: "overlay",
                fontSize: 30,
                color: "blue",
            },
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    title: { fontSize: 16 },
                    style: {
                        overlay: {
                            fontSize: 24,
                            color: "red",
                        },
                    },
                },
            ]
        );

        expect(/** @type {any} */ (title.mark).size).toBe(30);
        expect(/** @type {any} */ (title.mark).color).toBe("blue");
    });

    test("explicit null anchor keeps middle alignment", () => {
        const [title] = createTitleUnits(
            {
                text: "Hello",
                anchor: null,
            },
            [INTERNAL_DEFAULT_CONFIG]
        );

        expect(getTextMark(title).align).toBe("center");
    });

    test("group-subtitle style applies to subtitle text", () => {
        const [, subtitle] = createTitleUnits(
            {
                text: "Hello",
                subtitle: "World",
            },
            [
                INTERNAL_DEFAULT_CONFIG,
                {
                    style: {
                        "group-subtitle": {
                            color: "dimgray",
                            fontSize: 11,
                            lineHeight: 1.6,
                        },
                    },
                },
            ]
        );

        expect(getTextMark(subtitle).size).toBe(11);
        expect(getTextMark(subtitle).lineHeight).toBe(1.6);
        expect(getTextMark(subtitle).color).toBe("dimgray");
    });

    test("subtitle defaults yield to title config, named styles and explicit properties", () => {
        const scopes = [
            INTERNAL_DEFAULT_CONFIG,
            {
                title: { subtitleFontSize: 15 },
                style: { big: { subtitleFontSize: 19, subtitlePadding: 6 } },
            },
        ];
        const title = { text: "Hello", subtitle: "World" };
        expect(createTitleView(title, scopes).titleSpec.subtitleFontSize).toBe(
            15
        );
        expect(
            createTitleView(
                { ...title, style: "big", subtitleColor: "teal" },
                scopes
            ).titleSpec
        ).toMatchObject({
            subtitleFontSize: 19,
            subtitlePadding: 6,
            subtitleColor: "teal",
        });
    });

    test("subtitle contributes to reserved title overhang", () => {
        const overhang = createTitleView(
            {
                text: "Title",
                subtitle: "Subtitle",
                orient: "top",
                offset: 10,
                fontSize: 12,
                subtitleFontSize: 8,
                subtitlePadding: 3,
                angle: 0,
            },
            [INTERNAL_DEFAULT_CONFIG],
            createFontContext()
        ).getOverhang();

        expect(overhang).toEqual(new Padding(31, 0, 0, 0));
    });

    test("top title reserves positive offset and text height", () => {
        const overhang = createTitleView(
            {
                text: "Title",
                orient: "top",
                offset: 10,
                fontSize: 12,
                angle: 0,
            },
            [INTERNAL_DEFAULT_CONFIG],
            createFontContext()
        ).getOverhang();

        expect(overhang).toEqual(new Padding(21, 0, 0, 0));
    });

    test("left title reserves positive offset and rotated text height", () => {
        const overhang = createTitleView(
            {
                text: "Track title",
                orient: "left",
                offset: 10,
                fontSize: 12,
                angle: -90,
            },
            [INTERNAL_DEFAULT_CONFIG],
            createFontContext()
        ).getOverhang();

        expect(overhang).toEqual(new Padding(0, 0, 0, 21));
    });

    test("negative offset title reserves no external space", () => {
        const overhang = createTitleView(
            {
                text: "Overlay",
                orient: "top",
                offset: -10,
                fontSize: 12,
                angle: 0,
            },
            [INTERNAL_DEFAULT_CONFIG],
            createFontContext()
        ).getOverhang();

        expect(overhang).toEqual(Padding.zero());
    });

    test("title can render without reserving space", () => {
        const overhang = createTitleView(
            {
                text: "Wild title",
                orient: "bottom",
                offset: 10,
                fontSize: 12,
                angle: 0,
                reserve: false,
            },
            [INTERNAL_DEFAULT_CONFIG],
            createFontContext()
        ).getOverhang();

        expect(overhang).toEqual(Padding.zero());
    });

    test("built-in overlay-title style renders without reserving space", () => {
        const spec = createTitleView(
            {
                text: "Overlay",
                style: "overlay-title",
            },
            [INTERNAL_DEFAULT_CONFIG]
        ).titleSpec;

        expect(spec).toMatchObject({
            frame: "group",
            reserve: false,
        });
        expect(
            createTitleView(
                spec,
                [INTERNAL_DEFAULT_CONFIG],
                createFontContext()
            ).getOverhang()
        ).toEqual(Padding.zero());
    });
});

test.each([{ reserve: false }, { offset: -1 }, { limit: -2 }])(
    "validates margin placement after style resolution (%o)",
    (style) => {
        expect(() =>
            createTitleView({ text: "Invalid", style: "custom" }, [
                { style: { custom: { frame: "margin", ...style } } },
            ])
        ).toThrow(/Margin titles/);
    }
);

test.each([
    { frame: "margin", angle: 45 },
    { background: { fill: "white" }, angle: { expr: "rotation" } },
    { subtitleLayout: "inline", angle: "90" },
])("rejects unsupported fitted title angles (%o)", (options) => {
    // JSON inputs can bypass the static type, including a quoted angle.
    const title = /** @type {import("../spec/title.js").Title} */ ({
        text: "Rows",
        ...options,
    });
    expect(() => createTitleView(title)).toThrow(/constant angle/);
});
