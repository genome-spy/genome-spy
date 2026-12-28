import { expect, test } from "vitest";
import { linearizeLocusAccess } from "./flowBuilder.js";
import { createAndInitialize, create } from "./testUtils.js";
import { createHeadlessEngine } from "../genomeSpy/headlessBootstrap.js";
import LayerView from "./layerView.js";
import UnitView from "./unitView.js";

/** @type {import("../spec/mark.js").MarkProps} */
const mark = {
    type: "rect",
    tooltip: null,
};

/**
 * @template {UnitView | LayerView} V
 * @param {import("../spec/view.js").UnitSpec | import("../spec/view.js").LayerSpec} spec
 * @param {{new (...args: any[]): V}} ViewClass
 */
async function getUnitCollector(spec, ViewClass) {
    const root = await createAndInitialize(spec, ViewClass);
    const unit = root.getDescendants().find((view) => view instanceof UnitView);
    return unit.getDataReadout();
}

test.each([
    ["default", undefined, [1, 2]],
    ["explicit false", false, [2, 1]],
])("Collector x sorting honors %s buildIndex", async (_name, value, sort) => {
    const x = {
        field: "x",
        type: /** @type {const} */ ("quantitative"),
        scale: { zoom: true },
        ...(value === undefined ? {} : { buildIndex: value }),
    };
    const collector = await getUnitCollector(
        {
            data: { values: [{ x: 2 }, { x: 1 }] },
            mark,
            encoding: { x },
        },
        UnitView
    );

    expect(Array.from(collector.getData(), (row) => row.x)).toEqual(sort);
});

test("Collector sorting uses normalized inherited locus encoding", async () => {
    const collector = await getUnitCollector(
        {
            data: {
                values: [
                    { chrom: "chr1", pos: 2 },
                    { chrom: "chr1", pos: 1 },
                ],
            },
            encoding: {
                x: {
                    chrom: "chrom",
                    pos: "pos",
                    type: "locus",
                },
            },
            layer: [{ mark }],
        },
        LayerView
    );

    expect(Array.from(collector.getData(), (row) => row.pos)).toEqual([1, 2]);
});

test("implicit linearization filters only the positions each layer uses", async () => {
    const { view } = await createHeadlessEngine({
        genomes: { test: { contigs: [{ name: "chr1", size: 10 }] } },
        data: {
            values: [
                { chrom: "chr1", start: 0, end: 3 },
                { chrom: "chr1", start: null, end: 4 },
                { chrom: "chr1", start: 2, end: null },
            ],
        },
        encoding: {
            x: { type: "locus", chrom: "chrom", pos: "start", axis: null },
        },
        layer: [
            { mark, encoding: { x2: { chrom: "chrom", pos: "end" } } },
            { mark: "point" },
        ],
    });
    const layers = view
        .getDescendants()
        .filter((child) => child instanceof UnitView);
    expect(
        layers.map((layer) =>
            Array.from(layer.getDataReadout().getData(), (row) => row.start)
        )
    ).toEqual([[0], [0, 2]]);
});

test("an aggregate after explicit linearization counts only retained rows", async () => {
    const { view } = await createHeadlessEngine({
        genomes: { test: { contigs: [{ name: "chr1", size: 10 }] } },
        data: {
            values: [null, 0, "0"].map((pos) => ({ chrom: "chr1", pos })),
        },
        transform: [
            {
                type: "linearizeGenomicCoordinate",
                chrom: "chrom",
                pos: "pos",
                as: "x",
            },
            { type: "aggregate", groupby: ["x"] },
        ],
        mark,
        encoding: { x: { field: "x", type: "locus", axis: null } },
    });
    expect(
        Array.from(view.getDataReadout().getData(), (row) => row.count)
    ).toEqual([2]);
});

test("a unit receives transformed rows", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [3.141] },
        transform: [{ type: "formula", expr: "datum.data * 2", as: "x" }],
        mark,
    });

    expect(Array.from(view.getDataReadout().getData())).toEqual([
        { data: 3.141, x: 6.282 },
    ]);
});

test("a branch requires input and cannot define its own source", async () => {
    /** @type {import("../spec/transform.js").TransformParams[]} */
    const transform = [{ type: "values", field: "x", param: "xs" }];
    await expect(
        createHeadlessEngine({
            transform: [{ type: "branch", transform }],
            mark,
        })
    ).rejects.toThrow('Transform "branch" requires input data.');

    await expect(
        createHeadlessEngine({
            data: { values: [{ x: 1 }] },
            transform: [
                /** @type {any} */ ({
                    type: "branch",
                    data: { values: [{ x: 2 }] },
                    transform,
                }),
            ],
            mark,
        })
    ).rejects.toThrow("A branch requires transforms over its current input");
});

test("a modifying branch does not change sibling rows", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [3, 5] },
        layer: [
            {
                transform: [
                    { type: "formula", expr: "datum.data * 2", as: "x" },
                ],
                mark,
            },
            {
                transform: [{ type: "filter", expr: "datum.data > 4" }],
                mark,
            },
        ],
    });

    const units = Array.from(view.getDescendants()).filter(
        (child) => child instanceof UnitView
    );
    expect(
        units.map((unit) => Array.from(unit.getDataReadout().getData()))
    ).toEqual([
        [
            { data: 3, x: 6 },
            { data: 5, x: 10 },
        ],
        [{ data: 5 }],
    ]);
});

test("a nested source overrides inherited data without changing its sibling", async () => {
    const { view } = await createHeadlessEngine({
        data: { values: [1] },
        transform: [{ type: "filter", expr: "datum.data > 0" }],
        layer: [
            {
                data: { sequence: { start: 0, stop: 5 } },
                transform: [{ type: "formula", expr: "3", as: "foo" }],
                mark,
            },
            { mark },
        ],
    });

    const units = Array.from(view.getDescendants()).filter(
        (child) => child instanceof UnitView
    );
    expect(Array.from(units[0].getDataReadout().getData())).toEqual(
        Array.from({ length: 5 }, (_, data) => ({ data, foo: 3 }))
    );
    expect(Array.from(units[1].getDataReadout().getData())).toEqual([
        { data: 1 },
    ]);
});

test("Linearize does not rewrite synthesized secondary locus channels", async () => {
    const root = await create(
        {
            data: {
                values: [{ chrom: "chr1", pos: 10 }],
            },
            encoding: {
                x: { chrom: "chrom", pos: "pos", type: "locus" },
            },
            layer: [
                {
                    mark: "rect",
                },
            ],
        },
        LayerView
    );

    const unit = root.getDescendants().find((view) => view instanceof UnitView);
    const linearize = unit && linearizeLocusAccess(unit);

    expect(linearize).toBeDefined();
    linearize?.rewrite();

    // x2 is synthesized by mark encoding and should not be materialized in the spec.
    expect(unit?.spec.encoding?.x2).toBeUndefined();
    expect(unit?.spec.encoding?.x).toMatchObject({
        field: "_linearized_chrom_pos",
        type: "locus",
    });
});
