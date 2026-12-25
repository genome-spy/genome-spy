import { afterEach, expect, test, vi } from "vitest";
import { workerFixture } from "../data/columnar/tests/sourceFixtures.js";
import { createDatumSearch } from "../search.js";
import { createPickedTooltip } from "../tooltip/tooltipContext.js";
import { createTestEmbed, getPointSelection } from "./embedTestUtils.js";
import UnitView from "./unitView.js";

afterEach(() => vi.unstubAllGlobals());

const input = {
    _id: 1,
    position: 1,
    gene: "TP53",
    _score: 4,
    _batch: "B",
    note: "extra",
    calls: [
        { gt: "AA", depth: 8 },
        { gt: "AG", depth: 3 },
    ],
    "a.b": /** @type {null} */ (null),
};

for (const mode of /** @type {const} */ ([undefined, "encoded"])) {
    test.each([false, true])(
        "shared records (" + (mode ?? "default") + ", worker %s)",
        async (worker) => {
            const { root, views } = await createTestEmbed(
                {
                    ...(worker ? { execution: "worker" } : {}),
                    data: { values: [input] },
                    transform: [{ type: "filter", expr: "datum._score > 0" }],
                    params: [
                        {
                            name: "selected",
                            select: { type: "point", toggle: true },
                        },
                    ],
                    encoding: {
                        x: {
                            field: "position",
                            type: "quantitative",
                            scale: { domain: [0, 2] },
                            axis: null,
                        },
                        key: { field: "_id" },
                        search: { field: "gene" },
                        tooltip: [{ expr: "datum._score * 2", title: "Score" }],
                    },
                    layer: [
                        {
                            name: "sample",
                            mark: "point",
                            encoding: {
                                retain: [
                                    { field: "calls[1].gt" },
                                    { field: "a\\.b" },
                                ],
                            },
                        },
                        {
                            name: "batch",
                            mark: "point",
                            encoding: { retain: { field: "_batch" } },
                        },
                        {
                            name: "everything",
                            mark: "point",
                            encoding: { retain: "*" },
                        },
                    ],
                },
                {
                    contextOptions: {
                        publicFieldPolicy: mode,
                        dataflowWorkerFactory: worker
                            ? workerFixture().factory
                            : undefined,
                    },
                }
            );
            const [sample, batch, everything] = [
                "sample",
                "batch",
                "everything",
            ].map((view) => views.get({ scope: [], view }));
            const { _batch, _score, ...named } = input;
            const base = { _id: 1, position: 1, gene: "TP53" };
            const first =
                mode === "encoded"
                    ? {
                          ...base,
                          calls: Object.assign(new Array(2), {
                              1: { gt: "AG" },
                          }),
                          "a.b": /** @type {null} */ (null),
                      }
                    : named;
            const second = { ...(mode === "encoded" ? base : named), _batch };
            const options = { scope: /** @type {const} */ ("all"), limit: 1 };
            expect(sample.data.read(options).rows).toStrictEqual([first]);
            expect(
                batch.data.transform({
                    scope: "viewport",
                    limit: 1,
                    inputLimit: 1,
                    transform: [],
                }).rows
            ).toEqual([second]);
            expect(everything.data.read(options).rows).toEqual([input]);
            const search = createDatumSearch(views);
            expect(
                search
                    .findDatums("TP53", { limit: 3 })
                    .matches.map((m) => m.datum)
            ).toEqual([first, second, input]);

            const unit = root.getDescendants().find((v) => v.name === "sample");
            if (!(unit instanceof UnitView))
                throw new Error("Missing sample view");
            const datum = Array.from(unit.getDataReadout().getData())[0];
            expect(datum._score).toBe(_score);
            const tooltip = createPickedTooltip({ datum, mark: unit.mark });
            expect(tooltip.datum).toStrictEqual(first);
            expect(tooltip.context.tooltipRows).toMatchObject([
                { key: "Score", value: 8 },
            ]);
            const selection = getPointSelection(batch);
            const generic = batch.params.get("selected");
            const listener = vi.fn();
            generic.subscribe(listener);
            getPointSelection(sample).setValue([[1]]);
            expect(selection.getValue().data).toEqual([first]);
            const [value] = listener.mock.lastCall;
            expect(Array.from(value.data.values())).toEqual([first]);
            expect(generic.getValue()).toEqual(value);
            if (!mode)
                expect(selection.getValue().data[0].calls).toBe(datum.calls);
            selection.setValue([[1]]);
            expect(getPointSelection(sample).getValue().data).toEqual([second]);
            selection.clear();
            expect(selection.getValue().data).toEqual([]);
        }
    );
}

test("selection snapshots keep the removed source's policy and detach nested data", async () => {
    const { views } = await createTestEmbed(
        {
            params: [{ name: "selected", select: "point" }],
            data: { values: [input] },
            encoding: { key: { field: "_id" } },
            vconcat: [
                {
                    name: "source",
                    mark: "point",
                    encoding: { retain: { field: "calls[0].gt" } },
                },
                { name: "other", mark: "point", encoding: { retain: "*" } },
            ],
        },
        { contextOptions: { publicFieldPolicy: "encoded" } }
    );
    const source = views.get({ scope: [], view: "source" });
    const selected = getPointSelection(views.get({ scope: [], view: "other" }));
    getPointSelection(source).setValue([[1]]);
    const snapshot = selected.getValue();
    /** @type {any} */ (snapshot.data[0].calls)[0].gt = "changed";
    await views.remove(source);
    expect(selected.getValue().data).toEqual([
        { _id: 1, calls: Object.assign(new Array(2), { 0: { gt: "AA" } }) },
    ]);
});

test.each([
    [false, false],
    [true, false],
    [true, true],
])(
    "mixed locus pairs suppress duplicate tooltip rows (worker %s, explicit %s)",
    async (worker, explicit) => {
        const { root } = await createTestEmbed(
            {
                execution: worker ? "worker" : "main",
                data: { values: [{ chrom: "chr1", _pos: 100, pos: 200 }] },
                transform: [
                    { type: "formula", expr: "datum.chrom", as: "_chrom" },
                ],
                mark: "point",
                encoding: {
                    x: {
                        type: "locus",
                        chrom: "chrom",
                        pos: "_pos",
                        axis: null,
                    },
                    y: {
                        type: "locus",
                        chrom: "_chrom",
                        pos: "pos",
                        axis: null,
                    },
                    tooltip: explicit ? { field: "pos" } : undefined,
                },
            },
            {
                contextOptions: {
                    dataflowWorkerFactory: worker
                        ? workerFixture().factory
                        : undefined,
                },
            }
        );
        if (!(root instanceof UnitView)) throw new Error("Missing unit");
        const [datum] = root.getDataReadout().getData();
        const { datum: visible, context } = createPickedTooltip({
            datum,
            mark: root.mark,
        });
        expect(visible).toMatchObject({ chrom: "chr1", pos: 200 });
        expect(visible).not.toHaveProperty("_pos");
        expect(visible).not.toHaveProperty("_chrom");
        expect(context.genomicRows.map((row) => row.value)).toEqual([
            "chr1:101",
            "chr1:201",
        ]);
        expect(context.hiddenRowKeys).toEqual(["chrom", "pos"]);
    }
);

test.each([false, true])(
    "locus rows suppress only public pairs (worker %s)",
    async (worker) => {
        const { root } = await createTestEmbed(
            {
                execution: worker ? "worker" : "main",
                data: { values: [{ chrom: "chr1", position: 101 }] },
                transform: [
                    { type: "formula", expr: "datum.position", as: "_pos" },
                ],
                encoding: {
                    x: {
                        type: "locus",
                        chrom: "chrom",
                        pos: "_pos",
                        offset: 1,
                        axis: null,
                    },
                },
                layer: [
                    {
                        name: "chromOnly",
                        mark: "point",
                        encoding: { retain: { field: "chrom" } },
                    },
                    { name: "both", mark: "point", encoding: { retain: "*" } },
                    { name: "neither", mark: "point" },
                ],
            },
            {
                contextOptions: {
                    publicFieldPolicy: "encoded",
                    dataflowWorkerFactory: worker
                        ? workerFixture().factory
                        : undefined,
                },
            }
        );
        for (const unit of root
            .getDescendants()
            .filter((v) => v instanceof UnitView)) {
            const datum = Array.from(unit.getDataReadout().getData())[0];
            const mark = unit.mark;
            const { context, datum: visible } = createPickedTooltip({
                datum,
                mark,
            });
            expect(context.genomicRows).toEqual([
                { key: "Coordinate", value: "chr1:101" },
            ]);
            expect(Object.values(visible)).toContain(100);
            expect(context.flattenDatumRows()).toEqual([]);
            if (unit.name !== "neither") expect(visible.chrom).toBe("chr1");
            if (unit.name === "both") expect(visible._pos).toBe(101);
            if (unit.name === "chromOnly")
                expect(datum._pos).toBe(worker ? undefined : 101);
        }
    }
);

test.each([
    [false, true],
    [true, true],
    [true, false],
])(
    "invalid retain fails before publishing and recovers (worker %s, encoded %s)",
    async (worker, encoded) => {
        /** @type {Parameters<typeof createTestEmbed>[0]} */
        const spec = {
            ...(worker ? { execution: "worker" } : {}),
            datasets: { rows: [{ x: 1, identity: "one" }] },
            data: { name: "rows" },
            transform: [
                {
                    type: "formula",
                    expr: "datum.x+1",
                    as: "z",
                },
            ],
            mark: "point",
            encoding: { retain: { field: "identity" } },
        };
        const reportError = vi.fn();
        const contextOptions = {
            publicFieldPolicy: encoded
                ? /** @type {const} */ ("encoded")
                : undefined,
            reportError,
            dataflowWorkerFactory: worker ? workerFixture().factory : undefined,
        };
        await expect(
            createTestEmbed(
                { ...spec, encoding: { retain: { field: "identit" } } },
                { contextOptions }
            )
        ).rejects.toThrow(/identit.*x.*identity.*z/s);
        const { views } = await createTestEmbed(spec, { contextOptions });
        const root = views.root();
        const read = () => root.data.read({ scope: "all", limit: 1 }).rows;
        expect(read()).toMatchObject([{ identity: "one" }]);
        const replace = () => root.datasets.set("rows", [{ x: 2 }]);
        if (worker) {
            replace();
            await vi.waitFor(() => expect(reportError).toHaveBeenCalled());
        } else expect(replace).toThrow(/identity/);
        expect(read).toThrow();
        root.datasets.set("rows", [{ x: 3, identity: "three" }]);
        await vi.waitFor(() =>
            expect(read()).toMatchObject([{ identity: "three" }])
        );
    }
);

test("raster tile and cell expose corresponding fields", async () => {
    const dimensions = {
        column: { origin: 10, step: 2, count: 2 },
        row: { origin: 0, step: 1, count: 1 },
    };
    const fields = { value: [1, 2], extra: [3, 4] };
    const { root, views } = await createTestEmbed(
        {
            data: {
                values: [{ dimensions, fields: { ...fields, secret: [5, 6] } }],
            },
            mark: "raster",
            encoding: {
                x: { dimension: "column", type: "quantitative" },
                y: { dimension: "row", type: "quantitative" },
                color: { field: "value", type: "quantitative" },
                retain: { field: "fields.extra" },
            },
        },
        { contextOptions: { publicFieldPolicy: "encoded" } }
    );
    if (!(root instanceof UnitView)) throw new Error("Missing raster");
    expect(views.root().data.read({ scope: "all", limit: 1 }).rows).toEqual([
        { dimensions, fields },
    ]);
    const datum = Array.from(root.getDataReadout().getData())[0];
    expect(
        createPickedTooltip({ datum, mark: root.mark, cellIndex: 1 }).datum
    ).toEqual({ value: 2, extra: 4 });
});

test("empty retain paths cannot request a whole record", async () => {
    await expect(
        createTestEmbed({
            data: { values: [input] },
            mark: "point",
            encoding: { retain: { field: "." } },
        })
    ).rejects.toThrow(/retain/);
});
