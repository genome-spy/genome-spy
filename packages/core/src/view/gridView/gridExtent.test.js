import { expect, test } from "vitest";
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

test("switches between per-view and container grids as nested members change", async () => {
    const view = await createAndInitialize(
        {
            resolve,
            config: { axisX: { grid: true } },
            vconcat: [track(), { resolve, vconcat: [track()] }],
        },
        ConcatView
    );
    const inner = /** @type {ConcatView} */ (view.children[1]);
    expect(grids(view)).toHaveLength(2);
    await inner.addChildSpec({
        ...track(),
        encoding: {
            x: { ...track().encoding.x, axis: { gridExtent: "container" } },
        },
    });
    expect(grids(view)).toHaveLength(1);
    await inner.removeChildAt(1);
    expect(grids(view)).toHaveLength(2);
});

test("a shared y grid crosses the horizontal gap", async () => {
    const plot = {
        ...track(),
        width: 120,
        encoding: { y: track().encoding.x },
    };
    const view = await createAndInitialize(
        {
            config: { axisY: config.axisX },
            resolve: { axis: { y: "shared" } },
            hconcat: [plot, structuredClone(plot)],
        },
        ConcatView
    );
    renderToLayout(view);
    expect(grids(view)).toHaveLength(1);
    expect(grids(view)[0].coords).toMatchObject({
        x: view.children[0].coords.x,
        x2: view.children[1].coords.x2,
    });
});
