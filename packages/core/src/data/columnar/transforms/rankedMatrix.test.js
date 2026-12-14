import { expect, test } from "vitest";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import { runRows } from "../tests/fixtures.js";
import { createRankedMatrix } from "./rankedMatrix.js";

const track = {
    start: 0,
    end: 100,
    positions: [12, 18],
    labels: ["first", "second"],
};
const spec = /** @type {const} */ ({
    type: "rankedMatrix",
    field: "matrix",
    labels: "labels",
});

test("precomputed triangles expand by rank with shared slices during a pan", () => {
    const operator = createRankedMatrix(spec);
    const matrix = { score: [1, 0.25, 2] };
    const rows = [{ ...track, matrix }];
    const [tile] = runRows(operator, rows, { domain: [0, 100] });
    expect(tile.fields).toMatchObject({
        score: Float32Array.of(1, 0.25, 0.25, 2),
    });
    const narrow = runRows(operator, rows, { domain: [10, 21] });
    const pair = narrow.find((t) => !t.diagonal);
    expect(pair).toMatchObject({
        names: ["first"],
        rowNames: ["second"],
        fields: { score: Float32Array.of(0.25) },
    });
    const moved = runRows(operator, rows, { domain: [11, 22] });
    expect(moved.find((t) => !t.diagonal).fields).toBe(pair.fields);
    expect(runRows(operator, rows, { domain: [30, 40] })).toEqual([]);
    expect(() =>
        runRows(operator, [{ ...track, matrix: { score: [1] } }], {
            domain: [0, 100],
        })
    ).toThrow("lower-triangle");
});

test("an expression change replaces values at fixed positions and zoom reprojects them", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [{ ...track, score: 11 }] },
        params: [{ name: "factor", value: 1 }],
        transform: [
            {
                type: "formula",
                expr: "{value: [5, datum.score * factor, 25]}",
                as: "matrix",
            },
            spec,
        ],
        mark: "point",
        encoding: {
            x: {
                field: "dimensions.column.origin",
                type: "quantitative",
                scale: { domain: [0, 100], zoom: true },
                axis: null,
            },
        },
    });
    try {
        const tiles = () => Array.from(view.getDataReadout().getData());
        expect(tiles()[0].fields.value[1]).toBe(11);
        view.paramRuntime.setValue("factor", 2);
        await view.paramRuntime.whenPropagated();
        expect(tiles()[0].fields.value[1]).toBe(22);
        await view.getScaleResolution("x").zoomTo([10, 21], false);
        await view.paramRuntime.whenPropagated();
        expect(tiles().find((t) => !t.diagonal).fields.value[0]).toBe(22);
    } finally {
        view.disposeSubtree();
    }
});
