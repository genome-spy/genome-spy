import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import View from "../../view/view.js";
import UnitView from "../../view/unitView.js";
import { createAndInitialize } from "../../view/testUtils.js";
import { createWebGLMark } from "./rendererResources.js";
import { replaceOrderGuard } from "./marks/webGlMark.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";

vi.mock("twgl.js", async (importOriginal) => ({
    ...(await importOriginal()),
    /** @param {WebGL2RenderingContext} _gl @param {WebGLProgram} program */
    createProgramInfoFromProgram: (_gl, program) => ({
        program,
        uniformSetters: {},
    }),
}));
vi.mock("./gl/uniformBlocks.js", () => ({
    createUniformBlockInfo: () => ({ buffer: {} }),
}));
import { fetchExample } from "../../spec/exampleTestUtils.js";

const VERTEX_SHADER = 0x8b31;
const FRAGMENT_SHADER = 0x8b30;

beforeEach(() => vi.stubGlobal("fetch", fetchExample));
afterEach(() => vi.unstubAllGlobals());

/**
 * @param {string} relativePath
 * @returns {import("../../spec/root.js").RootSpec}
 */
function loadSpec(relativePath) {
    return JSON.parse(
        readFileSync(new URL(relativePath, import.meta.url), "utf8")
    );
}

/**
 * @typedef {{ type: number, source: string }} FakeShader
 */

/**
 * @returns {{
 *   gl: {
 *     VERTEX_SHADER: number,
 *     FRAGMENT_SHADER: number,
 *     LINK_STATUS: number,
 *     COMPILE_STATUS: number,
 *     createProgram: () => object,
 *     attachShader: () => void,
 *     linkProgram: () => void,
 *     getProgramParameter: () => boolean,
 *     getProgramInfoLog: () => string,
 *     getShaderParameter: () => boolean,
 *     getShaderInfoLog: () => string,
 *     getExtension: (name: string) => object | null,
 *     getShaderSource: (shader: FakeShader) => string,
 *     deleteShader: () => void,
 *     deleteProgram: () => void,
 *   },
 *   rangeTextures: WeakMap<object, object>,
 *   selectionTextures: WeakMap<object, object>,
 *   createSelectionTexture: (selection: object) => void,
 *   compileShader: (type: number, glsl: string | string[]) => FakeShader,
 *   getCapturedSources: () => { vertex: string | undefined, fragment: string | undefined },
 * }}
 */
function createFakeGlHelper() {
    /** @type {Map<number, string>} */
    const captured = new Map();

    const gl =
        /** @type {{
         *   VERTEX_SHADER: number,
         *   FRAGMENT_SHADER: number,
         *   LINK_STATUS: number,
         *   COMPILE_STATUS: number,
         *   createProgram: () => object,
         *   attachShader: () => void,
         *   linkProgram: () => void,
         *   getProgramParameter: () => boolean,
         *   getProgramInfoLog: () => string,
         *   getShaderParameter: () => boolean,
         *   getShaderInfoLog: () => string,
         *   getExtension: (name: string) => object | null,
         *   getShaderSource: (shader: FakeShader) => string,
         *   deleteShader: () => void,
         *   deleteProgram: () => void,
         * }} */
        ({
            VERTEX_SHADER,
            FRAGMENT_SHADER,
            LINK_STATUS: 0x8b82,
            COMPILE_STATUS: 0x8b81,
            createProgram() {
                return {};
            },
            attachShader() {},
            linkProgram() {},
            getProgramParameter() {
                return true;
            },
            getProgramInfoLog() {
                return "";
            },
            getShaderParameter() {
                return true;
            },
            getShaderInfoLog() {
                return "";
            },
            getExtension() {
                return null;
            },
            /** @param {FakeShader} shader */
            getShaderSource(shader) {
                return shader.source;
            },
            deleteShader() {},
            deleteProgram() {},
        });

    return {
        gl,
        rangeTextures: new WeakMap(),
        selectionTextures: new WeakMap(),
        createSelectionTexture(selection) {
            this.selectionTextures.set(selection, { selection });
        },
        compileShader(type, glsl) {
            const source = Array.isArray(glsl) ? glsl.join("\n\n") : glsl;
            captured.set(type, source);
            return { type, source };
        },
        getCapturedSources() {
            return {
                vertex: captured.get(VERTEX_SHADER),
                fragment: captured.get(FRAGMENT_SHADER),
            };
        },
    };
}

/**
 * @param {import("../../view/view.js").default} root
 * @param {string} [name]
 * @returns {UnitView}
 */
function findUnitView(root, name) {
    /** @type {UnitView | undefined} */
    let found;

    root.visit((view) => {
        if (!(view instanceof UnitView)) {
            return;
        }
        if (name && view.explicitName !== name) {
            return;
        }
        found ??= view;
    });

    if (!found) {
        throw new Error(
            name
                ? `Could not find unit view "${name}".`
                : "Could not find a unit view."
        );
    }

    return found;
}

/**
 * @param {import("../../spec/root.js").RootSpec} spec
 * @param {string} [unitName]
 * @param {boolean} [sampleFacetRendering]
 */
async function captureShaderSources(
    spec,
    unitName,
    sampleFacetRendering = false
) {
    const root = await createAndInitialize(spec, View);
    try {
        expect(
            root.context.dataFlow.loadingStatusRegistry
                .getSnapshot()
                .filter((entry) => entry.status !== "complete")
        ).toEqual([]);
        const unitView = findUnitView(root, unitName);
        if (sampleFacetRendering) {
            unitView.usesSampleFacetRendering = () => true;
        }
        const glHelper = createFakeGlHelper();

        createWebGLMark(
            unitView.mark,
            /** @type {any} */ (glHelper)
        ).initializeGraphics();

        return glHelper.getCapturedSources();
    } finally {
        root.disposeSubtree();
    }
}

describe("generated shader snapshots", () => {
    test("order guard survives production GLSL minification", () => {
        const shader =
            "void main(void) {\n#pragma orderGuard\n#if defined(CLAMP_X)\nfloat x = 0.0;\n#endif\n}";
        const result = replaceOrderGuard(shader, "if (hidden) return;");

        expect(result).toContain("if (hidden) return;\n#if defined(CLAMP_X)");
        expect(result).not.toContain("#pragma orderGuard");
    });

    test("scaled offset channels generate both endpoint accessors", async () => {
        const sources = await captureShaderSources({
            data: {
                values: [
                    { category: "A", group: "first", value: 2 },
                    { category: "A", group: "second", value: 3 },
                ],
            },
            mark: "rect",
            encoding: {
                x: { field: "category", type: "nominal" },
                y: { field: "value", type: "quantitative" },
                xOffset: {
                    field: "group",
                    type: "nominal",
                    scale: { range: [-8, 8] },
                },
            },
        });

        expect(sources.vertex).toContain("getScaled_xOffset()");
        expect(sources.vertex).toContain("getScaled_x2Offset()");
        expect(sources.vertex).toContain("scale_xOffset");
    });

    test("sample facets cull empty placements before projection", async () => {
        const sources = await captureShaderSources(
            {
                data: { values: [{}] },
                mark: { type: "point", clamp: true },
                encoding: {
                    x: { value: 0.5 },
                },
            },
            undefined,
            true
        );

        const mainIndex = sources.vertex.indexOf("void main(void)");
        const cullIndex = sources.vertex.indexOf(
            "getSampleFacetPos().height == 0.0",
            mainIndex
        );
        const projectionIndex = sources.vertex.indexOf("getScaled_", mainIndex);

        expect(sources.vertex).toContain("#define SAMPLE_FACET_UNIFORM");
        expect(cullIndex).toBeGreaterThan(-1);
        expect(cullIndex).toBeLessThan(projectionIndex);
    });

    test("legacy point dx and dy retain their pre-facet direction", async () => {
        const sources = await captureShaderSources({
            data: { values: [{}] },
            mark: "point",
            encoding: {
                dx: { value: 4 },
                dy: { value: -3 },
            },
        });

        expect(sources.vertex).toContain(
            "return vec2(getScaled_dx(), getScaled_dy()) / uViewportSize;"
        );
        expect(sources.vertex).toContain(
            "#else\n    vec2 placed = applySampleFacet(pos + getDxDy());\n#endif"
        );
    });

    test("point mark control spec", async () => {
        const sources = await captureShaderSources({
            data: {
                values: [
                    { x: 1, y: 2, group: "A" },
                    { x: 2, y: 3, group: "B" },
                ],
            },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
                color: { field: "group", type: "nominal" },
            },
        });

        expect(sources.vertex).not.toContain("#define VISIBLE_RANGE_CULLING");
    });

    test("conditional order adds one uniform guard to the existing shader", async () => {
        const sources = await captureShaderSources({
            data: { values: [{ x: 1, y: 2, id: "a" }] },
            params: [{ name: "picked", select: "point" }],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
                order: {
                    condition: { param: "picked", value: 20 },
                    value: 10,
                },
            },
        });

        expect(sources.vertex).toContain("uniform int uOrderMode;");
        expect(sources.vertex).toContain("bool isOrderMatch()");
        expect(sources.vertex).toContain("(uOrderMode & 3) == 1");
        expect(sources.vertex.match(/uniform int uOrderMode/g)).toHaveLength(1);
    });

    test("single-param appearance and union order can share a selection", async () => {
        const sources = await captureShaderSources({
            data: { values: [{ x: 1, y: 2 }] },
            params: [{ name: "picked", select: "point" }],
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
                opacity: {
                    condition: { param: "picked", empty: false, value: 1 },
                    value: 0.2,
                },
                order: {
                    condition: {
                        test: {
                            param: {
                                or: /** @type {[string]} */ (["picked"]),
                            },
                            empty: false,
                        },
                        value: 1,
                    },
                    value: 0,
                },
            },
        });

        const selected = sources.vertex.match(
            /bool isDatumSelected\(\) \{([^}]+)\}/
        )?.[1];
        expect(selected).toContain("isSelectionMember_picked()");
        expect(selected).toContain("isSelectionEmpty_picked()");
    });

    test("point mark includes the stroke-only x shape", async () => {
        const sources = await captureShaderSources({
            data: { values: [{}] },
            mark: {
                type: "point",
                shape: "x",
                filled: false,
                strokeWidth: 1.5,
            },
        });

        expect(sources.vertex).toContain("const float X = 12.0;");
        expect(sources.vertex).toContain("const float PLUS = 13.0;");
        expect(sources.vertex).toContain("shapeAngle = -45.0;");
        expect(sources.fragment).toContain(
            "float crossShape(vec2 p, float r, float armHalfWidth)"
        );
        expect(sources.fragment).toContain(
            "float lineLength = vShape == X ? r * sqrt(2.0) : r;"
        );
        expect(sources.fragment).toContain("vStrokeColor.a > 0.0");
    });

    test("quantize color scale generates discretizing shader", async () => {
        const sources = await captureShaderSources({
            data: {
                values: [
                    { x: 1, y: 1, value: 0 },
                    { x: 2, y: 2, value: 120 },
                ],
            },
            mark: "point",
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
                color: {
                    field: "value",
                    type: "quantitative",
                    scale: {
                        type: "quantize",
                        domain: [0, 120],
                        scheme: { name: "turbo", count: 5 },
                    },
                },
            },
        });

        expect(sources.vertex).toContain("float uDomain_fill[4]");
        expect(sources.vertex).toContain(
            "while (slot < uDomain_fill.length() && value >= uDomain_fill[slot])"
        );
        expect(sources.vertex).toContain(
            "return getDiscreteColor(uRangeTexture_fill, int(transformed));"
        );
    });

    test("one interval component tests separate link endpoints", async () => {
        const sources = await captureShaderSources({
            data: { values: [{ source: 2, target: 8, y: 3 }] },
            params: [
                {
                    name: "brush",
                    select: { type: "interval", encodings: ["x"] },
                },
            ],
            mark: "link",
            encoding: {
                x: { field: "source", type: "quantitative" },
                x2: { field: "target" },
                y: { field: "y", type: "quantitative" },
                opacity: {
                    condition: {
                        test: {
                            and: [
                                { param: "brush", project: { x: "x" } },
                                { param: "brush", project: { x: "x2" } },
                            ],
                        },
                        value: 1,
                    },
                    value: 0.2,
                },
            },
        });
        const opacity = sources.vertex.match(
            /getScaled_opacity\(\) \{([\s\S]*?)\n\}/
        )?.[1];
        expect(opacity).toContain(
            "uParam_brush_x[0] <= attr_x && attr_x < uParam_brush_x[1]"
        );
        expect(opacity).toContain(
            "uParam_brush_x[0] <= attr_x2 && attr_x2 < uParam_brush_x[1]"
        );
    });

    test("high-precision interval projection uses packed WebGL comparisons", async () => {
        const large = 2 ** 32 + 20;
        const sources = await captureShaderSources({
            data: { values: [{ source: large - 8, target: large - 4, y: 1 }] },
            params: [
                {
                    name: "brush",
                    select: { type: "interval", encodings: ["x"] },
                },
            ],
            mark: "link",
            encoding: {
                x: {
                    field: "source",
                    type: "index",
                    scale: { domain: [0, large] },
                },
                x2: { field: "target" },
                y: { field: "y", type: "quantitative" },
                opacity: {
                    condition: {
                        test: { param: "brush", project: { x: "x2" } },
                        value: 1,
                    },
                    value: 0.2,
                },
            },
        });
        expect(sources.vertex).toContain(
            "uniform highp uvec2[2] uParam_brush_x;"
        );
        expect(sources.vertex).toContain(
            "selectionLeq(uParam_brush_x[0], attr_x2)"
        );
        expect(sources.vertex).toContain(
            "selectionLt(attr_x2, uParam_brush_x[1])"
        );
    });

    test("a shared brush can test the same field as a raw float and a packed position", async () => {
        const large = 2 ** 32 + 20;
        /** @type {import("../../spec/root.js").RootSpec} */
        const spec = {
            data: { values: [{ source: large - 8 }] },
            params: [{ name: "brush" }],
            resolve: { scale: { x: "independent" } },
            hconcat: [
                {
                    params: [
                        {
                            name: "brush",
                            push: "outer",
                            select: { type: "interval", encodings: ["x"] },
                        },
                    ],
                    mark: "point",
                    encoding: {
                        x: { field: "source", type: "quantitative" },
                    },
                },
                {
                    name: "destination",
                    mark: "point",
                    encoding: {
                        x: {
                            field: "source",
                            type: "quantitative",
                            scale: { type: "index", domain: [0, large] },
                        },
                        color: {
                            condition: {
                                test: {
                                    or: [
                                        {
                                            param: "brush",
                                            project: {
                                                x: { field: "source" },
                                            },
                                        },
                                        { param: "brush" },
                                    ],
                                },
                                value: "red",
                            },
                            value: "gray",
                        },
                    },
                },
                {
                    name: "constantPosition",
                    mark: "point",
                    encoding: {
                        x: { value: 0.5 },
                        order: {
                            condition: {
                                param: "brush",
                                empty: false,
                                project: { x: { field: "source" } },
                                value: 1,
                            },
                            value: 0,
                        },
                    },
                },
            ],
        };
        const sources = await captureShaderSources(spec, "destination");
        expect(sources.vertex).toContain(
            "uniform highp float[2] uParam_brush_x_float;"
        );
        expect(sources.vertex).toContain(
            "uniform highp uvec2[2] uParam_brush_x;"
        );
        expect(sources.vertex).toContain(
            "uParam_brush_x_float[0] <= attr_selectionField0"
        );
        expect(sources.vertex).toContain(
            "selectionLeq(uParam_brush_x[0], attr_x)"
        );

        const ordered = await captureShaderSources(spec, "constantPosition");
        const order = ordered.vertex.match(
            /bool isOrderMatch\(\) \{([^}]+)/
        )?.[1];
        expect(order).toContain("uParam_brush_x[0] <= attr_selectionField0");
    });

    test("ranged interval shaders require overlap inside both brush edges", async () => {
        const sources = await captureShaderSources({
            data: { values: [{ start: 4, end: 8 }] },
            params: [
                {
                    name: "brush",
                    select: { type: "interval", encodings: ["x"] },
                },
            ],
            mark: "rect",
            encoding: {
                x: { field: "start", type: "index" },
                x2: { field: "end" },
                y: { value: 0 },
                fillOpacity: {
                    condition: { param: "brush", value: 1 },
                    value: 0.2,
                },
            },
        });

        expect(sources.vertex).toContain(
            "uParam_brush_x[0] < max(attr_x, attr_x2) && min(attr_x, attr_x2) < uParam_brush_x[1]"
        );
    });

    test("arrow mark playground spec", async () => {
        const sources = await captureShaderSources(
            loadSpec(
                "../../../../../examples/docs/grammar/mark/arrow/arrow-playground.json"
            )
        );

        expect(sources.fragment).toContain("float sdArrow");
        expect(sources.fragment).toContain("float sdStem");
        expect(sources.fragment).toContain("float sdArrowHead");
        expect(sources.fragment).toContain("vHeadRepeatFootprintLength");
        expect(sources.fragment).toContain("vHeadSpacing");
        expect(sources.fragment).toContain("uStartNotch");
        expect(sources.fragment).toContain("uHeadSpacing");
        expect(sources.fragment).toContain("uHeadPlacement");
        expect(sources.fragment).toContain("uHeadShape");
        expect(sources.fragment).toContain("uStem");
        expect(sources.fragment).toContain("uMinSize");
        expect(sources.fragment).toContain("HEAD_SHAPE_OPEN");
        expect(sources.fragment).not.toContain("HEAD_SHAPE_ANGLE");
        expect(sources.fragment).not.toContain("uHeadLength");
        expect(sources.fragment).not.toContain("uShortArrow");
        expect(sources.fragment).not.toContain("uHeadRepeatMode");
        expect(sources.vertex).toContain("float effectiveHeadSlope");
        expect(sources.vertex).toContain("float headRepeatFootprintLength");
        expect(sources.vertex).toContain("max(getScaled_size(), uMinSize)");
        expect(sources.vertex).toContain("vec2 getOutsideHeadExpansion");
        expect(sources.vertex).toContain("uHeadSlope");
        expect(sources.vertex).toContain("uHeadNotchSlope");
        expect(sources.vertex).toContain("uMinStemLength");
    });

    test("arrow direction encoding spec", async () => {
        const sources = await captureShaderSources(
            loadSpec(
                "../../../../../examples/core/marks/arrow/arrow_direction.json"
            ),
            "horizontal-arrows"
        );

        expect(sources.vertex).toContain("getScaled_direction()");
        expect(sources.vertex).toContain("uRangeTexture_direction");
        expect(sources.fragment).toContain("vDirection");
        expect(sources.fragment).toContain("DIRECTION_BOTH");
        expect(sources.fragment).toContain("endHeadDistance");
        expect(sources.fragment).not.toContain("uDirection");
    });

    test("bidirectional arrow compiles to the dedicated shader branch", async () => {
        const sources = await captureShaderSources({
            data: { values: [{}] },
            mark: "arrow",
            encoding: {
                x: { value: 0.2 },
                x2: { value: 0.8 },
                y: { value: 0.5 },
                direction: /** @type {any} */ ({ value: "both" }),
            },
        });

        expect(sources.vertex).toContain("return float(2.0)");
        expect(sources.vertex).toContain("direction == DIRECTION_BOTH");
        expect(sources.vertex).toMatch(/bidirectional\s*\|\|\s*!uStartNotch/);
        expect(sources.fragment).toContain(
            "bool bidirectional = vDirection == DIRECTION_BOTH"
        );
        expect(sources.fragment).toContain(
            "headDistance = min(headDistance, endHeadDistance)"
        );
    });

    test("text shader supports visible-range culling", async () => {
        const sources = await captureShaderSources({
            data: {
                values: [{ x: 1, y: 2, label: "A" }],
            },
            mark: {
                type: "text",
                cullByVisibleRange: "x",
            },
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
                text: { field: "label" },
            },
        });

        expect(sources.vertex).toContain("#define VISIBLE_RANGE_CULLING");
        expect(sources.vertex).toContain("bool isOutsideVisibleRange");
        expect(sources.vertex).toContain("isOutsideVisibleRange(pos)");
    });

    test("point shader supports visible-range culling", async () => {
        const sources = await captureShaderSources({
            data: {
                values: [{ x: 1, y: 2 }],
            },
            mark: {
                type: "point",
                cullByVisibleRange: "y",
            },
            encoding: {
                x: { field: "x", type: "quantitative" },
                y: { field: "y", type: "quantitative" },
            },
        });

        expect(sources.vertex).toContain("#define VISIBLE_RANGE_CULLING");
        expect(sources.vertex).toContain("bool isOutsideVisibleRange");
        expect(sources.vertex).toContain("isOutsideVisibleRange(facetedPos)");
    });
});

test("a retained WebGL program uses updated index padding on the first immediate draw", async () => {
    const child = /** @type {import("../../spec/view.js").UnitSpec} */ ({
        mark: "rect",
        encoding: { x: { field: "x", type: "index" } },
    });
    const { view, context } = await createHeadlessEngine({
        params: [{ name: "gap", value: 0 }],
        scales: {
            x: {
                domain: [0, 9],
                zoom: true,
                reverse: true,
                padding: { expr: 'gap / span(domain("x"))' },
            },
        },
        data: { values: [{ x: 0 }, { x: 9 }] },
        layer: [child],
    });
    const layer = /** @type {import("../../view/layerView.js").default} */ (
        view
    );
    const glHelper = createFakeGlHelper();
    Object.assign(glHelper.gl, {
        isContextLost: () => false,
        useProgram() {},
        deleteBuffer() {},
    });
    const delegate = createWebGLMark(
        findUnitView(view).mark,
        /** @type {any} */ (glHelper)
    );
    const padding = vi.fn();
    const range = vi.fn();
    vi.spyOn(
        /** @type {any} */ (delegate),
        "createMarkUniformSetter"
    ).mockImplementation((name) => {
        if (name === "range_x") return range;
        return name === "uPadding_x" ? padding : () => {};
    });
    try {
        delegate.initializeGraphics();
        delegate.finalizeGraphicsInitialization();
        const { vertex } = glHelper.getCapturedSources();
        expect(vertex).toContain("uniform vec2 uPadding_x;");
        expect(vertex.match(/uPadding_x.x, uPadding_x.y/g)).toHaveLength(2);
        expect(padding).toHaveBeenLastCalledWith([0, 0]);
        expect(range).toHaveBeenLastCalledWith([1, 0]);

        await layer.addChildSpec(child);
        view.paramRuntime.setValue("gap", 0.4);
        await view.paramRuntime.whenPropagated();
        expect(padding).toHaveBeenLastCalledWith([0.04, 0.04]);

        const resolution = view.getScaleResolution("x");
        const render = vi
            .spyOn(context, "renderImmediately")
            .mockImplementation(() => {
                expect(padding).toHaveBeenLastCalledWith([0.08, 0.08]);
                expect(range).toHaveBeenLastCalledWith([1, 0]);
            });
        // An immediate render in the transaction must see the applied mapping.
        let navigation;
        view.paramRuntime.runInTransaction(() => {
            navigation = resolution.zoomTo([0, 4], { renderImmediately: true });
        });
        await navigation;
        expect(render).toHaveBeenCalledOnce();

        delegate.dispose();
        padding.mockClear();
        view.paramRuntime.setValue("gap", 0.2);
        await view.paramRuntime.whenPropagated();
        expect(padding).not.toHaveBeenCalled();
    } finally {
        delegate.dispose();
        view.disposeSubtree();
    }
});

test("a retained WebGL band offset uses an updated reactive range", async () => {
    const child = /** @type {import("../../spec/view.js").UnitSpec} */ ({
        mark: "point",
        encoding: {
            x: {
                field: "x",
                type: "quantitative",
                scale: { zoom: true },
            },
            xOffset: { field: "group", type: "nominal" },
        },
    });
    const { view, context } = await createHeadlessEngine({
        params: [{ name: "upper", value: 1 }],
        scales: {
            xOffset: { type: "band", range: [0, { expr: "upper" }] },
        },
        data: {
            values: [
                { x: 0, group: "a" },
                { x: 9, group: "b" },
            ],
        },
        layer: [child],
    });
    const layer = /** @type {import("../../view/layerView.js").default} */ (
        view
    );
    const glHelper = createFakeGlHelper();
    Object.assign(glHelper.gl, {
        isContextLost: () => false,
        useProgram() {},
        deleteBuffer() {},
    });
    const delegate = createWebGLMark(
        findUnitView(view).mark,
        /** @type {any} */ (glHelper)
    );
    const range = vi.fn();
    vi.spyOn(
        /** @type {any} */ (delegate),
        "createMarkUniformSetter"
    ).mockImplementation((name) =>
        name === "range_xOffset" ? range : () => {}
    );
    try {
        delegate.initializeGraphics();
        delegate.finalizeGraphicsInitialization();
        expect(range).toHaveBeenLastCalledWith([0, 1]);

        await layer.addChildSpec(child);
        view.paramRuntime.setValue("upper", 42);
        await view.paramRuntime.whenPropagated();
        expect(range).toHaveBeenLastCalledWith([0, 42]);

        const x = view.getScaleResolution("x");
        const render = vi
            .spyOn(context, "renderImmediately")
            .mockImplementation(() => {
                expect(range).toHaveBeenLastCalledWith([0, 78]);
            });
        let navigation;
        view.paramRuntime.runInTransaction(() => {
            view.paramRuntime.setValue("upper", 78);
            navigation = x.zoomTo([0, 4], { renderImmediately: true });
        });
        await navigation;
        expect(render).toHaveBeenCalledOnce();
    } finally {
        delegate.dispose();
        view.disposeSubtree();
    }
});
