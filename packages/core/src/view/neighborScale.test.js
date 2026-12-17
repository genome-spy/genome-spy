import { createViewMutationApi } from "./viewMutationApi.js";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import { createRootGenomeStore } from "../genome/rootGenomeConfig.js";
import { expect, test } from "vitest";
import ConcatView from "./concatView.js";
import UnitView from "./unitView.js";
import { createAndInitialize, renderToLayout } from "./testUtils.js";

/** @returns {import("../spec/view.js").UnitSpec} */
const track = () => ({
    data: { values: [{ n: 0 }, { n: 10 }] },
    mark: "point",
    encoding: {
        x: { field: "n", type: "quantitative", scale: { nice: false } },
    },
});

/** @returns {import("../spec/view.js").UnitSpec} */
const connector = () => ({
    data: { values: [{ a: 100, b: 1 }] },
    mark: "rule",
    encoding: {
        x: { field: "a", scale: { neighbor: "above" } },
        x2: { field: "b", scale: { neighbor: "below" } },
        y: { value: 1 },
        y2: { value: 0 },
    },
});

test("a layered connector reads adjacent independent scales without participating", async () => {
    const root = await createAndInitialize(
        {
            resolve: { scale: { x: "independent" } },
            vconcat: [
                { vconcat: [track(), track()] },
                { layer: [connector()] },
                {
                    layer: [
                        {
                            ...track(),
                            encoding: {
                                x: {
                                    field: "n",
                                    type: "index",
                                    scale: { domain: [0, 4] },
                                },
                            },
                        },
                    ],
                },
            ],
        },
        ConcatView
    );
    const [above, middle, below] = root.children;
    const unit = middle
        .getDescendants()
        .find((v) => v instanceof UnitView && v.getMarkType() === "rule");
    if (!(unit instanceof UnitView)) throw new Error("Missing connector");
    const { x, x2 } = unit.mark.encoders;
    expect(x.scale).toBe(above.getScaleResolution("x").getScale());
    expect(x.scale.domain()).toEqual([0, 10]);
    expect(x2.scale).toBe(below.getScaleResolution("x").getScale());
    expect(middle.getAxisResolution("x")).toBeUndefined();
    expect(x2({ b: 1 })).toBeCloseTo(0.2);
});

test("references cannot escape nested concats", async () => {
    await expect(
        createAndInitialize(
            { vconcat: [track(), { vconcat: [connector(), track()] }] },
            ConcatView
        )
    ).rejects.toThrow(/Missing sibling/);
});

test("an independent layer cannot expose an unrelated ancestor scale", async () => {
    await expect(
        createAndInitialize(
            {
                vconcat: [
                    track(),
                    connector(),
                    {
                        resolve: {
                            scale: { x: "independent" },
                            axis: { x: "independent" },
                        },
                        layer: [track()],
                    },
                ],
            },
            ConcatView
        )
    ).rejects.toThrow(/shared x scale/);
});

test("parallel coordinates retain the local primary while borrowing the next y", async () => {
    const root = await createAndInitialize(
        {
            data: {
                values: [
                    { a: 1, b: 20 },
                    { a: 2, b: 40 },
                ],
            },
            resolve: { scale: { y: "independent" } },
            hconcat: [
                {
                    mark: "rule",
                    encoding: {
                        x: { value: 0 },
                        x2: { value: 1 },
                        y: { field: "a", type: "quantitative" },
                        y2: { field: "b", scale: { neighbor: "right" } },
                    },
                },
                {
                    mark: "point",
                    encoding: { y: { field: "b", type: "quantitative" } },
                },
            ],
        },
        ConcatView
    );
    const [left, right] = root.children;
    if (!(left instanceof UnitView)) throw new Error("Missing segment");
    expect(left.getScaleResolution("y").getDomain()).toEqual([0, 2]);
    expect(left.mark.encoders.y2.scale).toBe(
        right.getScaleResolution("y").getScale()
    );
});

test("the same coordinate is linearized separately for two assemblies", async () => {
    /** @param {number} size */
    const assembly = (size) => ({
        contigs: [
            { name: "A", size },
            { name: "B", size: 200 },
        ],
    });
    /** @param {string} assembly @returns {import("../spec/view.js").UnitSpec} */
    const locus = (assembly) => ({
        mark: "point",
        encoding: {
            x: { field: "p", type: "locus", scale: { assembly, zoom: true } },
        },
    });
    /** @type {import("../spec/root.js").RootSpec} */
    const spec = {
        genomes: { first: assembly(100), second: assembly(300) },
        resolve: { scale: { x: "independent" } },
        data: {
            values: [
                { chrom: "B", p: 10 },
                { chrom: "B", p: 40 },
            ],
        },
        vconcat: [
            locus("first"),
            {
                name: "bridge",
                mapNavigation: true,
                mark: "rule",
                encoding: {
                    x: {
                        chrom: "chrom",
                        pos: "p",
                        scale: { neighbor: "above" },
                    },
                    x2: {
                        chrom: "chrom",
                        pos: "p",
                        scale: { neighbor: "below" },
                    },
                },
            },
            locus("second"),
        ],
    };
    const { view } = await createHeadlessEngine(spec, {
        contextOptions: { genomeStore: createRootGenomeStore(spec) },
    });
    const unit = view.getDescendants().find((v) => v.name === "bridge");
    if (!(unit instanceof UnitView)) throw new Error("Missing connector");
    const [row] = unit.getDataReadout().getData();
    expect(unit.getDataAccessor("x")(row)).toBe(110);
    expect(unit.getDataAccessor("x2")(row)).toBe(310);
    await unit.getEncodingScaleResolution("x").zoomTo([110.5, 139.5]);
    expect(unit.getEncodingScaleResolution("x2").getDomain()).toEqual([
        310.5, 340.5,
    ]);
    view.disposeSubtree();
});

test("public mutations preserve the sibling and its shared scale", async () => {
    const root = await createAndInitialize(
        {
            resolve: { scale: { x: "independent" } },
            vconcat: [
                { name: "upper", vconcat: [track()] },
                { name: "lower", layer: [track()] },
            ],
        },
        ConcatView
    );
    const api = createViewMutationApi({ viewRoot: root });
    const [upper, lower] = api.root().children();
    const bridge = await api.insert(
        "root",
        { name: "bridge", layer: [connector()] },
        { index: 1 }
    );
    const before = api.root().children();
    await expect(api.insert("root", track(), { index: 1 })).rejects.toThrow(
        /redirect/
    );
    await expect(api.move(lower, { index: 0 })).rejects.toThrow(
        /sibling|redirect/
    );
    await expect(api.remove(upper)).rejects.toThrow(/sibling/);
    expect(api.root().children()).toEqual(before);
    for (const target of [upper, lower]) {
        const [original] = target.children();
        const extra = await api.insert(target, track());
        await api.move(extra, { index: 0 });
        await api.remove(original);
        await expect(api.remove(extra)).rejects.toThrow(/shared x scale/);
        expect(extra.isAlive()).toBe(true);
    }
    await api.remove(bridge);
    await api.remove(lower);
    root.disposeSubtree();
});

test("a typed target survives removal of the final track", async () => {
    const root = await createAndInitialize(
        {
            resolve: { scale: { x: "independent" } },
            vconcat: [
                track(),
                connector(),
                {
                    scales: { x: { type: "linear", domain: [0, 5] } },
                    layer: [
                        {
                            mark: "point",
                            data: { values: [{ n: 2 }] },
                            encoding: {
                                x: { field: "n", type: "quantitative" },
                            },
                        },
                    ],
                },
            ],
        },
        ConcatView
    );
    const api = createViewMutationApi({ viewRoot: root });
    const lower = api.root().children()[2];
    await api.remove(lower.children()[0]);
    expect(lower.children()).toHaveLength(0);
    root.disposeSubtree();
});

test.each(["rule", "ribbon"])(
    "mixed scales on %s need explicit projection and reject viewport reads",
    async (mark) => {
        /** @param {boolean} project @returns {import("../spec/root.js").RootSpec} */
        const spec = (project) => ({
            params: [{ name: "brush" }],
            resolve: { scale: { x: "independent" } },
            vconcat: [
                track(),
                {
                    ...connector(),
                    mark: mark === "ribbon" ? "ribbon" : "rule",
                    name: "connector",
                    encoding: {
                        ...connector().encoding,
                        ...(mark === "ribbon"
                            ? { xEnd: { datum: 102 }, x2End: { datum: 4 } }
                            : {}),
                        opacity: {
                            condition: {
                                param: "brush",
                                ...(project ? { project: { x: "x2" } } : {}),
                                value: 1,
                            },
                            value: 0.1,
                        },
                    },
                },
                {
                    ...track(),
                    params: [
                        {
                            name: "brush",
                            push: "outer",
                            select: { type: "interval", encodings: ["x"] },
                        },
                    ],
                },
            ],
        });
        await expect(
            createAndInitialize(spec(false), ConcatView)
        ).rejects.toThrow(/explicit project/);
        const root = await createAndInitialize(spec(true), ConcatView);
        const data = createViewMutationApi({ viewRoot: root }).get({
            scope: [],
            view: "connector",
        }).data;
        expect(data.read({ scope: "all", limit: 1 }).rows).toHaveLength(1);
        expect(() => data.read({ scope: "viewport", limit: 1 })).toThrow(
            /different endpoint scales/
        );
        root.disposeSubtree();
    }
);

test("a nested target cannot subdivide or shorten the borrowed plotting interval", async () => {
    await expect(
        createAndInitialize(
            {
                resolve: { scale: { x: "independent" } },
                vconcat: [
                    {
                        vconcat: [
                            {
                                hconcat: [track(), track()],
                                resolve: { scale: { x: "shared" } },
                            },
                        ],
                    },
                    connector(),
                    track(),
                ],
            },
            ConcatView
        )
    ).rejects.toThrow(/aligned plotting interval/);
    const root = await createAndInitialize(
        {
            resolve: { scale: { x: "independent" } },
            vconcat: [
                { vconcat: [{ ...track(), width: 300 }] },
                connector(),
                track(),
            ],
        },
        ConcatView
    );
    expect(() => renderToLayout(root)).toThrow(/aligned plot edges/);
    root.disposeSubtree();
});

test("a borrowed type cannot change an inferred rule baseline after registration", async () => {
    await expect(
        createAndInitialize(
            {
                hconcat: [
                    {
                        mark: "rule",
                        encoding: {
                            x: { field: "a", type: "quantitative" },
                            y: { field: "b", scale: { neighbor: "right" } },
                        },
                    },
                    {
                        mark: "point",
                        encoding: { y: { field: "b", type: "quantitative" } },
                    },
                ],
            },
            ConcatView
        )
    ).rejects.toThrow(/explicit endpoints/);
});

test("a point in a connector layer uses the borrowed band scale for category selection", async () => {
    const root = await createAndInitialize(
        {
            resolve: { scale: { x: "independent" } },
            data: { values: [{ id: "A", n: 1 }] },
            vconcat: [
                {
                    mark: "point",
                    encoding: {
                        x: {
                            field: "id",
                            type: "nominal",
                            scale: { type: "band", domain: ["A", "B"] },
                        },
                    },
                },
                {
                    encoding: {
                        x: { field: "id", scale: { neighbor: "above" } },
                        x2: { field: "n", scale: { neighbor: "below" } },
                    },
                    layer: [
                        { mark: "rule" },
                        {
                            mark: "point",
                            params: [
                                {
                                    name: "sel",
                                    select: { type: "point", encodings: ["x"] },
                                },
                            ],
                        },
                    ],
                },
                track(),
            ],
        },
        ConcatView
    );
    root.disposeSubtree();
});

test("a typed scale declaration cannot turn a borrowed primary into a target", async () => {
    await expect(
        createAndInitialize(
            {
                resolve: { scale: { x: "independent" } },
                vconcat: [
                    {
                        mark: "point",
                        encoding: {
                            x: { field: "a", scale: { neighbor: "below" } },
                        },
                    },
                    {
                        mark: "point",
                        scales: { x: { type: "linear", domain: [0, 1] } },
                        encoding: {
                            x: { field: "b", scale: { neighbor: "below" } },
                        },
                    },
                    track(),
                ],
            },
            ConcatView
        )
    ).rejects.toThrow(/borrowed primary/);
});

test("rejects local scale settings on a secondary that follows a borrowed primary", async () => {
    await expect(
        createAndInitialize(
            {
                vconcat: [
                    track(),
                    {
                        mark: "rule",
                        encoding: {
                            x: { field: "a", scale: { neighbor: "above" } },
                            x2: { datum: 3, scale: { type: "log" } },
                        },
                    },
                ],
            },
            ConcatView
        )
    ).rejects.toThrow(/configured locally/);
});

test.each([300, { px: 300 }])(
    "removing the last flexible track cannot strand a target of width %j",
    async (width) => {
        const root = await createAndInitialize(
            {
                resolve: { scale: { x: "independent" } },
                vconcat: [
                    { vconcat: [{ ...track(), width }, track()] },
                    connector(),
                    track(),
                ],
            },
            ConcatView
        );
        renderToLayout(root);
        const api = createViewMutationApi({ viewRoot: root });
        const flexible = api.root().children()[0].children()[1];
        await expect(api.remove(flexible)).rejects.toThrow(
            /fixed plotting interval/
        );
        expect(flexible.isAlive()).toBe(true);
        renderToLayout(root);
        root.disposeSubtree();
    }
);

test("point sampling follows the zoom of a borrowed primary scale", async () => {
    const root = await createAndInitialize(
        {
            resolve: { scale: { x: "independent" } },
            data: { values: [{ n: 1 }, { n: 9 }] },
            vconcat: [
                {
                    mark: "point",
                    encoding: {
                        x: {
                            field: "n",
                            type: "quantitative",
                            scale: { domain: [0, 10], zoom: true },
                        },
                    },
                },
                {
                    mark: { type: "point", semanticZoomFraction: 0.1 },
                    encoding: {
                        x: { field: "n", scale: { neighbor: "above" } },
                        semanticScore: { field: "n" },
                    },
                },
            ],
        },
        ConcatView
    );
    const [upper, lower] = root.children;
    if (!(lower instanceof UnitView)) throw new Error("Missing points");
    const mark = /** @type {import("../marks/point.js").default} */ (
        lower.mark
    );
    expect(mark.getSemanticVisibleFraction()).toBeCloseTo(0.1);
    await upper.getScaleResolution("x").zoomTo([0, 5]);
    expect(mark.getSemanticVisibleFraction()).toBeCloseTo(0.2);
    root.disposeSubtree();
});
