import { expect, test } from "vitest";
import LayerView from "../layerView.js";
import ConcatView from "../concatView.js";
import Rectangle from "../layout/rectangle.js";
import { createAndInitialize, renderToLayout } from "../testUtils.js";

const resolve = /** @type {const} */ ({ axis: { x: "shared" } });
const track = () =>
    /** @type {const} */ ({
        width: "container",
        height: 50,
        data: { values: [{ a: 1 }, { a: 2 }] },
        mark: "point",
        encoding: { x: { field: "a", type: "quantitative" } },
    });
const config = /** @type {const} */ ({
    axisX: { grid: true, gridExtent: "container" },
});

/** @param {ConcatView} view */
function grids(view) {
    return view.getDescendants().filter((v) => v.name === "grid_lines");
}

test("a single shared grid follows nested plots on the first frame and resize", async () => {
    const view = await createAndInitialize(
        {
            config,
            resolve,
            vconcat: [
                track(),
                {
                    resolve,
                    title: "RNA",
                    vconcat: [
                        {
                            ...track(),
                            config: { axisX: { gridExtent: "view" } },
                        },
                        {
                            ...track(),
                            encoding: {
                                ...track().encoding,
                                y: {
                                    field: "a",
                                    type: "quantitative",
                                    axis: { minExtent: 66, grid: false },
                                },
                            },
                        },
                    ],
                },
            ],
        },
        ConcatView
    );
    for (const width of [1500, 800]) {
        renderToLayout(view, Rectangle.create(0, 0, width, 400));
        const first = view.children[0].coords;
        const last = /** @type {ConcatView} */ (view.children[1]).children[1]
            .coords;
        expect(grids(view)).toHaveLength(1);
        expect(grids(view)[0].coords).toMatchObject({
            x: 66,
            width: width - 66,
            y: first.y,
            y2: last.y2,
        });
    }
});

test("removing the last nested plot also removes the trailing grid gap", async () => {
    const view = await createAndInitialize(
        {
            config,
            resolve,
            vconcat: [track(), { resolve, vconcat: [track()] }],
        },
        ConcatView
    );
    const nested = /** @type {ConcatView} */ (view.children[1]);
    await nested.removeChildAt(0);
    renderToLayout(view);
    expect(grids(view)[0].coords.y2).toBe(view.children[0].coords.y2);
});

test("a declared shared axis can span tracks without positional encodings", async () => {
    const view = await createAndInitialize(
        {
            resolve,
            scales: { x: { type: "linear", domain: [0, 10] } },
            axes: { x: config.axisX },
            vconcat: [
                {
                    height: 40,
                    data: { values: [{}] },
                    mark: { type: "text", text: "A" },
                },
            ],
        },
        ConcatView
    );
    renderToLayout(view);
    expect(grids(view)[0].coords.height).toBe(40);
});

test("sharing a scale alone or leaving nested axes independent cannot span plots", async () => {
    /** @type {import("../../spec/view.js").VConcatSpec[]} */
    const cases = [
        { vconcat: [track(), track()] },
        {
            resolve,
            vconcat: [
                track(),
                {
                    config: { axisX: { gridExtent: "view" } },
                    resolve: { axis: { x: "independent" } },
                    layer: [track(), track()],
                },
            ],
        },
        { resolve, vconcat: [track(), { vconcat: [track(), track()] }] },
    ];
    for (const spec of cases) {
        await expect(
            createAndInitialize({ ...spec, config }, ConcatView)
        ).rejects.toThrow(/gridExtent.*shared x axis/);
    }
});

test("a layer insertion cannot turn a local axis into a spanning grid", async () => {
    const view = await createAndInitialize(
        { vconcat: [{ layer: [track()] }] },
        ConcatView
    );
    const layer = /** @type {LayerView} */ (view.children[0]);
    await expect(
        layer.addChildSpec({
            ...track(),
            encoding: { x: { ...track().encoding.x, axis: config.axisX } },
        })
    ).rejects.toThrow(/gridExtent.*shared x axis/);
    expect(layer.children).toHaveLength(1);
});

test.each(["layer", "vconcat"])(
    "switches grid ownership when editing a nested %s",
    async (kind) => {
        const view = await createAndInitialize(
            {
                resolve,
                config: { axisX: { grid: true } },
                vconcat: [
                    track(),
                    kind === "layer"
                        ? { height: 50, layer: [track()] }
                        : { resolve, vconcat: [track()] },
                ],
            },
            ConcatView
        );
        const inner = view.children[1];
        if (!(inner instanceof LayerView || inner instanceof ConcatView))
            throw new Error("Expected a container");

        function heights() {
            renderToLayout(view);
            return grids(view).map((grid) => grid.coords.height);
        }
        const original = heights();
        expect(original).toHaveLength(2);
        await inner.addChildSpec({
            ...track(),
            encoding: {
                x: { ...track().encoding.x, axis: { gridExtent: "container" } },
            },
        });
        expect(heights()).toEqual([
            inner.coords.y2 - view.children[0].coords.y,
        ]);
        await inner.removeChildAt(1);
        expect(heights()).toEqual(original);
    }
);

test("an independent bottom axis and its grid use the same side's defaults", async () => {
    const view = await createAndInitialize(
        {
            config: {
                axisBottom: { grid: true },
                axisTop: { grid: false, gridExtent: "container" },
            },
            vconcat: [track()],
        },
        ConcatView
    );
    expect(grids(view)).toHaveLength(1);
});

/** @param {number} aspectRatio */
function horizontalStack(aspectRatio) {
    const plot = {
        width: 100,
        aspectRatio: 1,
        mark: /** @type {const} */ ("point"),
        data: track().data,
        encoding: { y: track().encoding.x },
    };
    const shared = /** @type {const} */ ({ axis: { y: "shared" } });
    return createAndInitialize(
        {
            config: { axisY: config.axisX },
            resolve: shared,
            hconcat: [
                plot,
                { resolve: shared, hconcat: [plot, { ...plot, aspectRatio }] },
            ],
        },
        ConcatView
    );
}

test("a shared y grid crosses the horizontal gaps", async () => {
    const view = await horizontalStack(1);
    renderToLayout(view);
    expect(grids(view)).toHaveLength(1);
    expect(grids(view)[0].coords).toMatchObject({
        x: view.children[0].coords.x,
        x2: view.children[1].coords.x2,
    });
});

test("rejects mismatched shared y spans from nested aspect ratios", async () => {
    const view = await horizontalStack(2);
    expect(() => renderToLayout(view)).toThrow(/gridExtent.*aligned/);
});
