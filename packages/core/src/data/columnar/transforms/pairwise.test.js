import { expect, test } from "vitest";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import { compileExpression } from "../../../paramRuntime/expressionCompiler.js";
import { packRows } from "../fromRows.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { createPairwise } from "./pairwise.js";

const distance = /** @type {const} */ ({
    type: "pairwise",
    field: "series",
    expr: "datum.n ? datum.sxx + datum.syy - 2 * datum.sxy : NaN",
    as: "distance",
});

test("numeric distances use only pairwise-complete samples", () => {
    const numeric = createPairwise(distance, compileExpression);
    const series = [[0, 1, null], Float32Array.of(2, NaN, 2), [".", ".", "1"]];
    const [row] = runRows(numeric, [{ series }]);
    expect(row.distance).toEqual({
        value: Float64Array.of(0, 4, 0, NaN, 1, 0),
        count: Uint32Array.of(2, 1, 2, 0, 1, 1),
    });
});

test("complete pairs and pairs with gaps use the same distance expression", () => {
    const operator = createPairwise(distance, compileExpression);
    const series = [
        [-1.5, 2],
        [1.5, 3],
        [Infinity, 4],
    ];
    const [row] = runRows(operator, [{ series }]);
    expect(row.distance).toEqual({
        value: Float64Array.of(0, 10, 0, 4, 1, 0),
        count: Uint32Array.of(2, 2, 2, 1, 1, 1),
    });
});

test("selected vectors respect facet-dependent expressions and source provenance", () => {
    const operator = createPairwise(
        { ...distance, expr: "datum.sxy * factor" },
        compileExpression,
        { factor: "sampleCount" }
    );
    const block = {
        ...packRows([{ series: null }, { series: [[0.5]] }], "file"),
        selection: Uint32Array.of(1),
    };
    const table = operator.run(
        [1, 2].map((sampleCount) => ({
            key: [sampleCount],
            metadata: { sampleCount },
            blocks: [block],
        })),
        {},
        {}
    );
    expect(table[0].blocks[0].file).toBe("file");
    expect(readRows(table)).toMatchObject([
        { distance: { value: Float64Array.of(0.25) } },
        { distance: { value: Float64Array.of(0.5) } },
    ]);
});

test("rejects ragged or oversized inputs before computing pairs", () => {
    const operator = createPairwise(distance, compileExpression);
    expect(() => runRows(operator, [{ series: [[1], [1, 2]] }])).toThrow(
        "equal lengths"
    );
    expect(() => runRows(operator, [{ series: new Array(1025) }])).toThrow(
        "1024"
    );
});

test("a parameter change updates the packed values in a view", async () => {
    const { view } = await createHeadlessEngine({
        data: {
            values: [
                {
                    series: [
                        [1, 2],
                        [3, 4],
                    ],
                },
            ],
        },
        params: [{ name: "factor", value: 1 }],
        transform: [{ ...distance, expr: "datum.sxy * factor" }],
        mark: "point",
    });
    try {
        const values = () =>
            Array.from(view.getDataReadout().getData())[0].distance.value;
        expect(values()).toEqual(Float64Array.of(5, 11, 25));
        view.paramRuntime.setValue("factor", 2);
        await view.paramRuntime.whenPropagated();
        expect(values()).toEqual(Float64Array.of(10, 22, 50));
    } finally {
        view.disposeSubtree();
    }
});
