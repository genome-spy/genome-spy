import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => {
    const events = /** @type {string[]} */ ([]);
    const delegates = /** @type {any[]} */ ([]);
    class FakeWebGLMark {
        /** @param {any} mark */
        constructor(mark) {
            this.mark = mark;
            this.updateCount = 0;
            this.lastCollector = undefined;
            this.disposeCount = 0;
            delegates.push(this);
        }

        initializeGraphics() {
            events.push(this.mark.name + ":initialize");
            if (this.mark.failInitialize) {
                throw new Error(this.mark.name + " failed");
            }
        }

        finalizeGraphicsInitialization() {
            events.push(this.mark.name + ":finalize");
            if (this.mark.failFinalize) {
                throw new Error(this.mark.name + " failed");
            }
        }

        /** @param {any} collector */
        updateGraphicsData(collector) {
            this.lastCollector = collector;
            this.updateCount++;
        }

        deleteGraphicsData() {}

        dispose() {
            this.disposeCount++;
        }

        isReady() {
            return true;
        }

        getDebugState() {
            return {
                markUniformsAltered: false,
                vertexCount: this.updateCount,
                rangeCount: 0,
            };
        }

        /** @returns {Array<() => void>} */
        prepareRender() {
            return [];
        }

        render() {}

        setViewport() {
            return true;
        }
    }
    return {
        createTexture: vi.fn(),
        events,
        delegates,
        FakeWebGLMark,
    };
});

vi.mock("twgl.js", async (importOriginal) => ({
    ...(await importOriginal()),
    createTexture: mocks.createTexture,
}));

vi.mock("./marks/arrow.js", () => ({ default: mocks.FakeWebGLMark }));
vi.mock("./marks/link.js", () => ({ default: mocks.FakeWebGLMark }));
vi.mock("./marks/point.js", () => ({ default: mocks.FakeWebGLMark }));
vi.mock("./marks/rect.js", () => ({ default: mocks.FakeWebGLMark }));
vi.mock("./marks/rule.js", () => ({ default: mocks.FakeWebGLMark }));
vi.mock("./marks/text.js", () => ({ default: mocks.FakeWebGLMark }));

import WebGLRendererResources from "./rendererResources.js";
import { createHeadlessEngine } from "../../genomeSpy/headlessBootstrap.js";
import BufferedViewRenderingContext from "./bufferedViewRenderingContext.js";
import Rectangle from "../../view/layout/rectangle.js";

beforeEach(() => {
    vi.resetAllMocks();
    mocks.events.length = 0;
    mocks.delegates.length = 0;
});

test("a buffered frame cannot recreate graphics for a disposed view", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{}] },
        mark: "point",
    });
    const mark = /** @type {import("../../view/unitView.js").default} */ (view)
        .mark;
    const glHelper = createGlHelper();
    const resources = new WebGLRendererResources(glHelper);
    const context = new BufferedViewRenderingContext(
        { picking: false },
        {
            webGLHelper: glHelper,
            canvasSize: { width: 100, height: 100 },
            devicePixelRatio: 1,
            markAdapter: resources,
        }
    );
    context.pushView(view, Rectangle.create(0, 0, 100, 100));
    context.renderMark(mark, {});
    context.finish();
    expect(mocks.delegates).toHaveLength(1);

    // A shared axis can be disposed before the next full layout is collected.
    view.disposeSubtree();
    expect(resources.getMarkEntry(mark)).toBeUndefined();

    // Like an expression-backed text uniform, the shader would bind a scope listener.
    const finalize = vi
        .spyOn(mocks.FakeWebGLMark.prototype, "finalizeGraphicsInitialization")
        .mockImplementation(() => {
            view.paramRuntime.watchExpression("1", vi.fn());
        });
    try {
        context.render();
        context.render();
        expect(finalize).not.toHaveBeenCalled();
        expect(resources.getMarkEntry(mark)).toBeUndefined();
        expect(mocks.delegates).toHaveLength(1);
    } finally {
        finalize.mockRestore();
        resources.dispose();
    }
});

test("starts every shader before finalizing any mark", () => {
    const resources = new WebGLRendererResources(createGlHelper());
    const first = createMark("first");
    const second = createMark("second");

    resources.prepareMarks([first.mark, second.mark, first.mark]);

    expect(mocks.events).toEqual([
        "first:initialize",
        "second:initialize",
        "first:finalize",
        "second:finalize",
    ]);
    resources.prepareMarks([first.mark, second.mark]);
    expect(mocks.events).toHaveLength(4);
});

test("leaves text marks pending until font metrics are ready", () => {
    const resources = new WebGLRendererResources(createGlHelper());
    const fixture = createMark("text");
    fixture.mark.getType = () => "text";
    fixture.font.metrics = undefined;

    resources.prepareMarks([fixture.mark]);
    expect(resources.getMarkEntry(fixture.mark)).toBeUndefined();

    fixture.font.metrics = {};
    resources.prepareMarks([fixture.mark]);
    expect(resources.getMarkEntry(fixture.mark)).toBeDefined();
});

test("synchronizes mark data only when encoded inputs change", () => {
    const resources = new WebGLRendererResources(createGlHelper());
    const fixture = createMark("point");
    resources.prepareMarks([fixture.mark]);
    const entry = resources.getMarkEntry(fixture.mark);

    resources.synchronize([entry]);
    resources.synchronize([entry]);
    expect(mocks.delegates[0].updateCount).toBe(1);
    expect(mocks.delegates[0].lastCollector).toBe(fixture.collector);
    expect(fixture.mark.initializeRenderingRevisions).toHaveBeenCalledWith([], {
        trackResources: false,
    });

    fixture.collector.dataRevision++;
    resources.synchronize([entry]);
    fixture.configurationRevision++;
    resources.synchronize([entry]);
    fixture.encodedDataRevision++;
    resources.synchronize([entry]);

    expect(mocks.delegates[0].updateCount).toBe(4);
});

test("rebuilds text graphics when an expression-valued label changes", async () => {
    const { view } = await createHeadlessEngine({
        params: [{ name: "label", value: "5 Mb" }],
        data: { values: [{}] },
        mark: "text",
        encoding: { text: { value: { expr: "label" } } },
    });
    const resources = new WebGLRendererResources(createGlHelper());
    const mark = /** @type {import("../../view/unitView.js").default} */ (view)
        .mark;
    // The graphics delegate is mocked; only font readiness is needed here.
    Object.assign(view.context.textMetrics, {
        getFont: () => ({ metrics: {} }),
    });

    try {
        resources.prepareMarks([mark]);
        const entry = resources.getMarkEntry(mark);
        resources.synchronize([entry]);
        expect(mocks.delegates[0].updateCount).toBe(1);

        view.paramRuntime.setValue("label", "2 Mb");
        await view.paramRuntime.whenPropagated();
        expect(mark.encoders.text({})).toBe("2 Mb");

        // Updating the CPU encoder alone must not leave stale GPU glyphs.
        resources.synchronize([entry]);
        expect(mocks.delegates[0].updateCount).toBe(2);
        resources.synchronize([entry]);
        expect(mocks.delegates[0].updateCount).toBe(2);
    } finally {
        resources.dispose();
        view.disposeSubtree();
    }
});

test("shares scale-resolution subscriptions across marks", () => {
    const glHelper = createGlHelper();
    const resources = new WebGLRendererResources(glHelper);
    const resolution = createScaleResolution();
    const first = createMark("first");
    const second = createMark("second");
    for (const fixture of [first, second]) {
        fixture.mark.encoders = {
            color: {
                scale: {},
                channelDef: { field: "category", type: "nominal" },
            },
        };
        fixture.mark.unitView.getEncodingScaleResolution = () => resolution;
    }

    resources.prepareMarks([first.mark, second.mark]);

    expect(glHelper.createRangeTexture).toHaveBeenCalledOnce();
    expect(resolution.observeMapping).toHaveBeenCalledTimes(1);
    resolution.listeners.get("mapping")?.();
    expect(glHelper.createRangeTexture).toHaveBeenLastCalledWith(
        resolution,
        true
    );

    first.dispose();
    expect(resolution.dispose).not.toHaveBeenCalled();
    second.dispose();
    expect(resolution.dispose).toHaveBeenCalledTimes(1);
});

test("prepares marks with disabled scales that have no domain runtime", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{ color: "red" }] },
        mark: "point",
        encoding: {
            color: { field: "color", type: "nominal", scale: null },
        },
    });
    const resources = new WebGLRendererResources(createGlHelper());
    const mark = /** @type {import("../../view/unitView.js").default} */ (view)
        .mark;
    try {
        resources.prepareMarks([mark]);
        expect(resources.getMarkEntry(mark)).toBeDefined();
    } finally {
        resources.dispose();
        view.disposeSubtree();
    }
});

test("categorical mappings refresh shared textures without re-encoding rows", async () => {
    const { view } = await createHeadlessEngine({
        params: [{ name: "order", value: ["a", "b", "c"] }],
        data: { values: ["a", "b", "c"].map((category) => ({ category })) },
        mark: "point",
        encoding: {
            x: {
                field: "category",
                type: "nominal",
                scale: { domain: { expr: "order" }, zoom: true },
                axis: null,
            },
        },
    });
    const mark = /** @type {import("../../view/unitView.js").default} */ (view)
        .mark;
    const resolution = view.getScaleResolution("x");
    const glHelper = createGlHelper();
    const gl = glHelper.gl;
    const otherTexture = {};
    let boundTexture = otherTexture;
    /** @type {number[][]} */
    const uploads = [];
    Object.assign(gl, {
        MAX_TEXTURE_SIZE: 0x0d33,
        TEXTURE_BINDING_2D: 0x8069,
        getParameter: (/** @type {number} */ parameter) =>
            parameter === gl.MAX_TEXTURE_SIZE ? 2 : boundTexture,
        createTexture: () => ({}),
        bindTexture: (
            /** @type {number} */ target,
            /** @type {object} */ texture
        ) => {
            boundTexture = texture;
        },
        texParameteri: vi.fn(),
        /** @param {any[]} args */
        texImage2D: (...args) => {
            uploads.push(Array.from(args[8]));
        },
    });
    const resources = new WebGLRendererResources(glHelper);
    const shared = createMark("shared");
    shared.mark.encoders = mark.encoders;
    shared.mark.unitView.getEncodingScaleResolution = () => resolution;
    try {
        resources.prepareMarks([mark, shared.mark]);
        const entries = [
            resources.getMarkEntry(mark),
            resources.getMarkEntry(shared.mark),
        ];
        resources.synchronize(entries);
        const texture = resources.getCategoricalTexture(resolution);
        expect(uploads).toEqual([[1, 2, 3, 0]]);
        resolution.zoom(0.5, 0.5, 0, 200);
        resources.synchronize(entries);
        expect(uploads).toHaveLength(1);

        for (const order of [["c", "a"], ["b", "c", "a"], []]) {
            view.paramRuntime.setValue("order", order);
            resources.synchronize(entries);
            expect(resources.getCategoricalTexture(resolution)).toBe(texture);
        }
        expect(uploads).toEqual([
            [1, 2, 3, 0],
            [2, 0, 1, 0],
            [3, 1, 2, 0],
            [0],
        ]);
        expect(mocks.delegates.map((delegate) => delegate.updateCount)).toEqual(
            [1, 1]
        );
        expect(boundTexture).toBe(otherTexture);

        shared.dispose();
        expect(gl.deleteTexture).not.toHaveBeenCalled();
        resources.releaseMark(mark);
        expect(gl.deleteTexture).toHaveBeenCalledExactlyOnceWith(texture);
        const count = uploads.length;
        view.paramRuntime.setValue("order", ["a"]);
        expect(uploads).toHaveLength(count);
    } finally {
        resources.dispose();
        view.disposeSubtree();
    }
});

test("disposed entries stay inactive for already compiled batches", () => {
    const resources = new WebGLRendererResources(createGlHelper());
    const fixture = createMark("point");
    resources.prepareMarks([fixture.mark]);
    const entry = resources.getMarkEntry(fixture.mark);

    fixture.dispose();

    expect(resources.isEntryActive(entry)).toBe(false);
    expect(mocks.delegates[0].disposeCount).toBe(1);
    resources.dispose();
    expect(mocks.delegates[0].disposeCount).toBe(1);
});

test("finishes other shader programs when one fails", () => {
    const resources = new WebGLRendererResources(createGlHelper());
    const failed = createMark("failed");
    failed.mark.failFinalize = true;
    const successful = createMark("successful");

    expect(() =>
        resources.prepareMarks([failed.mark, successful.mark])
    ).toThrow("failed failed");

    expect(mocks.events).toEqual([
        "failed:initialize",
        "successful:initialize",
        "failed:finalize",
        "successful:finalize",
    ]);
    expect(resources.isEntryActive(resources.getMarkEntry(failed.mark))).toBe(
        false
    );
    expect(
        resources.isEntryActive(resources.getMarkEntry(successful.mark))
    ).toBe(true);
});

test("finishes successfully started programs when initialization fails", () => {
    const resources = new WebGLRendererResources(createGlHelper());
    const first = createMark("first");
    const failed = createMark("failed");
    failed.mark.failInitialize = true;
    const last = createMark("last");

    expect(() =>
        resources.prepareMarks([first.mark, failed.mark, last.mark])
    ).toThrow("failed failed");

    expect(mocks.events).toEqual([
        "first:initialize",
        "failed:initialize",
        "last:initialize",
        "first:finalize",
        "last:finalize",
    ]);
    expect(resources.isEntryActive(resources.getMarkEntry(first.mark))).toBe(
        true
    );
    expect(resources.isEntryActive(resources.getMarkEntry(failed.mark))).toBe(
        false
    );
    expect(resources.isEntryActive(resources.getMarkEntry(last.mark))).toBe(
        true
    );
    expect(mocks.delegates[1].disposeCount).toBe(1);
});

test("releases scale listeners when shader finalization fails", () => {
    const resources = new WebGLRendererResources(createGlHelper());
    const resolution = createScaleResolution();
    const failed = createMark("failed");
    failed.mark.failFinalize = true;
    failed.mark.encoders = {
        color: {
            scale: {},
            channelDef: { field: "category", type: "nominal" },
        },
    };
    failed.mark.unitView.getEncodingScaleResolution = () => resolution;

    expect(() => resources.prepareMarks([failed.mark])).toThrow(
        "failed failed"
    );

    expect(resolution.dispose).toHaveBeenCalledTimes(1);
    expect(resolution.listeners).toEqual(new Map());
});

test("rejects resource creation after disposal", () => {
    const glHelper = createGlHelper();
    const resources = new WebGLRendererResources(glHelper);

    resources.dispose();

    expect(() => resources.prepareMarks([])).toThrow(
        "WebGL renderer resources have been disposed."
    );
    expect(() => resources.prepareFontBitmap("font.png")).toThrow(
        "WebGL renderer resources have been disposed."
    );
});

test("deletes a font texture when disposed during loading", async () => {
    const texture = /** @type {WebGLTexture} */ ({});
    /** @type {(error?: Error) => void} */
    let finishLoading;
    mocks.createTexture.mockImplementation(
        /** @param {any} gl @param {any} options @param {(error?: Error) => void} callback */
        (gl, options, callback) => {
            finishLoading = callback;
            return texture;
        }
    );
    const glHelper = createGlHelper();
    const resources = new WebGLRendererResources(glHelper);
    const load = resources.prepareFontBitmap("font.png");
    const rejection = expect(load).rejects.toThrow(
        "WebGL renderer resources were disposed while loading a font."
    );

    resources.dispose();
    finishLoading();

    await rejection;
    expect(glHelper.gl.deleteTexture).toHaveBeenCalledOnce();
    expect(glHelper.gl.deleteTexture).toHaveBeenCalledWith(texture);
});

function createGlHelper() {
    return /** @type {any} */ ({
        gl: {
            LINEAR: 9729,
            deleteTexture: vi.fn(),
        },
        createRangeTexture: vi.fn(),
        setResourceFinalizer: vi.fn(),
    });
}

/** @param {string} name */
function createMark(name) {
    const collector = { completed: true, dataRevision: 0 };
    const font = { metrics: {} };
    /** @type {(() => void)[]} */
    const disposers = [];
    const fixture = {
        collector,
        font,
        configurationRevision: 0,
        encodedDataRevision: 0,
        mark: /** @type {any} */ ({
            name,
            encoders: {},
            properties: {},
            getType: () => "point",
            initializeRenderingRevisions: vi.fn(),
            getRenderingRevision: () => fixture.configurationRevision,
            getEncodedDataRevision: () => fixture.encodedDataRevision,
            unitView: {
                getDataReadout: () => collector,
                registerDisposer: (/** @type {() => void} */ disposer) =>
                    disposers.push(disposer),
                context: {
                    textMetrics: { getFont: () => font },
                },
            },
        }),
        dispose() {
            for (const disposer of disposers) {
                disposer();
            }
        },
    };
    return fixture;
}

function createScaleResolution() {
    const listeners = new Map();
    const dispose = vi.fn(() => listeners.delete("mapping"));
    return {
        listeners,
        dispose,
        getScale: () => ({ type: "linear" }),
        getDomainRef: () => ({ get: /** @returns {number[]} */ () => [] }),
        observeMapping: vi.fn((/** @type {() => void} */ listener) => {
            listeners.set("mapping", listener);
            return dispose;
        }),
    };
}

test("range textures keep observing a recreated physical scale", async () => {
    const { view } = await createHeadlessEngine({
        params: [{ name: "firstColor", value: "black" }],
        data: { values: [{ value: 5 }] },
        mark: "point",
        scales: {
            color: { type: "linear", domain: [0, 10], range: ["red", "blue"] },
        },
        encoding: {
            color: { field: "value", type: "quantitative", legend: null },
        },
    });
    const glHelper = createGlHelper();
    const resources = new WebGLRendererResources(glHelper);
    const fixture = createMark("point");
    const resolution = view.getScaleResolution("color");
    fixture.mark.encoders = {
        color: { scale: { type: "linear" }, scaleResolution: resolution },
    };
    fixture.mark.unitView.getEncodingScaleResolution = () => resolution;
    resources.prepareMarks([fixture.mark]);
    glHelper.createRangeTexture.mockClear();
    try {
        resolution.attachViewLevelScaleProps(view, {
            type: "linear",
            domain: [0, 10],
            range: [{ expr: "firstColor" }, "white"],
        });
        expect(glHelper.createRangeTexture).toHaveBeenCalledWith(
            resolution,
            true
        );
        fixture.dispose();
        glHelper.createRangeTexture.mockClear();
        view.paramRuntime.setValue("firstColor", "green");
        expect(glHelper.createRangeTexture).not.toHaveBeenCalled();
    } finally {
        fixture.dispose();
        view.disposeSubtree();
    }
});

test("static disabling releases a cut texture shared by multiple marks", () => {
    const glHelper = createGlHelper();
    Object.assign(glHelper.gl, {
        MAX_TEXTURE_SIZE: 0x0d33,
        getParameter: () => 2048,
        createTexture: () => ({}),
        bindTexture: vi.fn(),
        texParameteri: vi.fn(),
        texImage2D: vi.fn(),
    });
    const scale = {
        props: { gapPositions: [10], gapWidth: 6 },
        gapPositions: () => [10],
    };
    const resolution = { ...createScaleResolution(), getScale: () => scale };
    const resources = new WebGLRendererResources(glHelper);
    const fixtures = [createMark("first"), createMark("second")];
    for (const { mark } of fixtures) {
        mark.encoders.x = { scale, channelDef: { field: "x", type: "index" } };
        mark.unitView.getEncodingScaleResolution = () => resolution;
    }
    resources.prepareMarks(fixtures.map(({ mark }) => mark));
    resources.getGapTexture(/** @type {any} */ (resolution));
    scale.props.gapWidth = 0;
    resolution.listeners.get("mapping")();
    resources.prepareMarks(fixtures.map(({ mark }) => mark));
    expect(glHelper.gl.deleteTexture).toHaveBeenCalledOnce();
    expect(
        mocks.delegates
            .slice(0, 2)
            .every((delegate) => delegate.disposeCount === 1)
    ).toBe(true);
    resources.dispose();
});

test("cut uploads preserve another axis's bound sampler", () => {
    const glHelper = createGlHelper();
    const gl = glHelper.gl;
    let boundTexture = {};
    Object.assign(gl, {
        MAX_TEXTURE_SIZE: 0x0d33,
        TEXTURE_BINDING_2D: 0x8069,
        getParameter: (/** @type {number} */ parameter) =>
            parameter === gl.MAX_TEXTURE_SIZE ? 2048 : boundTexture,
        createTexture: () => ({}),
        bindTexture: (
            /** @type {number} */ target,
            /** @type {object} */ texture
        ) => {
            boundTexture = texture;
        },
        texParameteri: vi.fn(),
        texImage2D: vi.fn(),
    });
    const resources = new WebGLRendererResources(glHelper);
    const resolution = /** @type {any} */ ({
        getScale: () => ({ gapPositions: () => [4, 7] }),
    });
    const otherAxisTexture = boundTexture;

    resources.getGapTexture(resolution);

    expect(boundTexture).toBe(otherAxisTexture);
    expect(gl.texImage2D).toHaveBeenCalledOnce();
    resources.dispose();
});
