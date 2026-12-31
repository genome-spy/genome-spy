import { describe, expect, test, vi } from "vitest";
import {
    getExportBackground,
    createCanvasBackgroundReader,
} from "./canvasBackground.js";
import { resolveCoreBaseConfig } from "../config/resolveConfig.js";
import { createHeadlessEngine } from "./headlessBootstrap.js";
import { getTopLevelSpecView } from "../view/viewFactory.js";

describe("canvas background", () => {
    test.each([
        { theme: undefined, expected: "gray" },
        { theme: "dark", expected: "#333" },
        {
            theme: "dark",
            config: [{ background: "orange" }, "paper"],
            expected: "ivory",
        },
        // A losing expression must not bind to missing parameters.
        {
            theme: "dark",
            config: { background: { expr: "missing" } },
            background: "papayawhip",
            expected: "papayawhip",
        },
    ])(
        "uses $expected from the root and ignores child backgrounds",
        async ({ expected, ...settings }) => {
            const spec = /** @type {import("../spec/root.js").RootSpec} */ ({
                ...settings,
                data: { values: [{}] },
                vconcat: [{ mark: "point", config: { background: "green" } }],
            });
            const { view } = await createHeadlessEngine(spec, {
                contextOptions: {
                    baseConfig: resolveCoreBaseConfig(spec.theme, {
                        background: "gray",
                    }),
                    configs: { paper: { background: "ivory" } },
                },
            });
            try {
                const read = createCanvasBackgroundReader(spec, view);
                expect(read()).toBe(expected);
            } finally {
                view.disposeSubtree();
            }
        }
    );

    test("uses the visualization background for exports unless overridden", () => {
        expect(getExportBackground("lavender", {})).toBe("lavender");
        expect(getExportBackground("lavender", { background: "ivory" })).toBe(
            "ivory"
        );
        expect(
            getExportBackground("lavender", { background: null })
        ).toBeNull();
        expect(getExportBackground(undefined, {})).toBe("white");
    });

    test.each([
        [undefined, undefined, "pink"],
        ["genomespy", undefined, "pink"],
        ["vegalite", undefined, undefined],
        [["genomespy", "vegalite"], undefined, undefined],
        [["vegalite", "genomespy"], undefined, "pink"],
        ["dark", "#333", "#333"],
        [["dark", "quartz"], "#f9f9f9", "#f9f9f9"],
    ])(
        "keeps the background contract of theme %j",
        async (theme, initial, expected) => {
            const spec = /** @type {import("../spec/root.js").RootSpec} */ ({
                theme,
                params: [{ name: "defaultThemeColors", value: {} }],
                data: { values: [{}] },
                mark: "point",
            });
            const { view } = await createHeadlessEngine(spec, {
                contextOptions: {
                    baseConfig: resolveCoreBaseConfig(spec.theme),
                },
            });
            try {
                const root = getTopLevelSpecView(view);
                const read = createCanvasBackgroundReader(spec, root);
                expect(read()).toBe(initial);
                root.paramRuntime.setValue("defaultThemeColors", {
                    background: "pink",
                });
                await root.paramRuntime.whenPropagated();
                expect(read()).toBe(expected);

                for (const colors of [{}, { background: null }]) {
                    root.paramRuntime.setValue("defaultThemeColors", colors);
                    await root.paramRuntime.whenPropagated();
                    expect(read()).toBe(initial);
                }
            } finally {
                view.disposeSubtree();
            }
        }
    );

    test.each(["root", "config"])(
        "shares a reactive %s background between paint and export",
        async (source) => {
            const background = { expr: "palette.background" };
            /** @type {import("../spec/root.js").RootSpec} */
            const spec = {
                params: [{ name: "palette", value: { background: "white" } }],
                ...(source === "config"
                    ? { config: { background } }
                    : { background }),
                data: { values: [{}] },
                mark: { type: "text", color: "black", text: "Plot" },
            };
            const { view, context } = await createHeadlessEngine(spec, {
                contextOptions: {
                    baseConfig: resolveCoreBaseConfig(undefined, {
                        background: "gray",
                    }),
                    viewFactoryOptions: { wrapRoot: true },
                },
            });
            try {
                const root = getTopLevelSpecView(view);
                const read = createCanvasBackgroundReader(spec, root);
                const requestRender = vi.spyOn(
                    context.animator,
                    "requestRender"
                );
                expect(read()).toBe("white");

                root.paramRuntime.setValue("palette", {
                    background: "#181818",
                });
                await root.paramRuntime.whenPropagated();
                expect(read()).toBe("#181818");
                expect(getExportBackground(read(), {})).toBe("#181818");
                expect(requestRender).toHaveBeenCalledOnce();

                root.paramRuntime.setValue("palette", { background: null });
                await root.paramRuntime.whenPropagated();
                expect(read()).toBeUndefined();
                expect(getExportBackground(read(), {})).toBe("white");
                expect(
                    getExportBackground(read(), { background: null })
                ).toBeNull();
            } finally {
                view.disposeSubtree();
            }
        }
    );
});
