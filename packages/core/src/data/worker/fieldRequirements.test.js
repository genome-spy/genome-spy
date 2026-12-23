import { expect, test } from "vitest";
import {
    createTestEmbed,
    getPointSelection,
} from "../../view/embedTestUtils.js";
import { createPickedTooltip } from "../../tooltip/tooltipContext.js";
import UnitView from "../../view/unitView.js";
import { unitFieldRequirements } from "./fieldRequirements.js";

/** @param {import("../../view/view.js").default} root */
function unit(root) {
    const view = root.getDescendants().find((v) => v instanceof UnitView);
    if (!view) throw new Error("Missing bound unit.");
    return view;
}

test("unions bound and public roots without publishing expression and predicate inputs", async () => {
    const { root, views } = await createTestEmbed(
        {
            data: {
                values: [
                    {
                        x: 2,
                        _id: 1,
                        gene: "A",
                        _detail: { label: "test" },
                        _low: 1,
                        _high: 5,
                        _score: 4,
                        _predicate: 2,
                        "a.b": 3,
                        extra: "unused",
                    },
                ],
            },
            params: [
                {
                    name: "brush",
                    select: { type: "interval", encodings: ["x"] },
                },
            ],
            mark: "point",
            encoding: {
                x: {
                    field: "x",
                    type: "quantitative",
                    axis: null,
                    scale: { domain: [0, 5] },
                },
                key: { field: "_id" },
                search: { field: "gene" },
                retain: { field: "_detail.label" },
                opacity: {
                    type: "quantitative",
                    scale: null,
                    expr: "datum._low / datum._high",
                },
                color: {
                    condition: {
                        param: "brush",
                        project: { x: { field: "_predicate" } },
                        value: "red",
                    },
                    value: "gray",
                },
                tooltip: [{ expr: 'datum["a.b"] + datum._score' }],
            },
        },
        { contextOptions: { publicFieldPolicy: "encoded" } }
    );
    const result = unitFieldRequirements(unit(root), {
        domains: [{ field: "domain.key", type: "quantitative", finite: true }],
        index: { x: "span.start", x2: "end", domain: [0, 10] },
    });
    expect(result).toEqual({
        named: false,
        fields: new Set([
            "x",
            "_id",
            "gene",
            "_detail",
            "_low",
            "_high",
            "_score",
            "a.b",
            "_predicate",
            "__uniqueId",
            "domain.key",
            "span",
            "end",
        ]),
    });
    expect(views.root().data.read({ scope: "all", limit: 1 }).rows).toEqual([
        { x: 2, _id: 1, gene: "A", _detail: { label: "test" } },
    ]);
});

test("normalized locus fields survive without retaining private source positions", async () => {
    const { root } = await createTestEmbed(
        {
            mark: { type: "point", tooltip: null },
            data: { values: [{ chrom: "chr1", _pos: 101 }] },
            encoding: {
                x: {
                    type: "locus",
                    chrom: "chrom",
                    pos: "_pos",
                    offset: 1,
                    axis: null,
                },
            },
        },
        { contextOptions: { publicFieldPolicy: "named" } }
    );
    const view = unit(root);
    const field = view.mark.encoders.x.branches[0].accessor.fieldBinding.field;
    expect(unitFieldRequirements(view, { domains: [] })).toEqual({
        named: true,
        fields: new Set([field]),
    });
});

test("a keyed selection keeps its producer wide even before a reader exists", async () => {
    const { root, views } = await createTestEmbed(
        {
            params: [
                { name: "selected", select: { type: "point", toggle: false } },
            ],
            datasets: { rows: [{ id: 1, _score: 44 }] },
            data: { name: "rows" },
            vconcat: [
                {
                    name: "source",
                    mark: { type: "point", tooltip: null },
                    encoding: { key: { field: "id" } },
                },
            ],
        },
        { contextOptions: { publicFieldPolicy: "encoded" } }
    );
    expect(unitFieldRequirements(unit(root), { domains: [] })).toBe("*");
    const selection = getPointSelection(
        views.get({ scope: [], view: "source" })
    );
    selection.setValue([[1]]);
    expect(selection.getValue().data).toEqual([{ id: 1 }]);
    views.root().datasets.set("rows", [{ id: 2, _score: 99 }]);
    expect(root.paramRuntime.createExpression("selected.datum._score")()).toBe(
        44
    );
});

test.each(["datum[key]", "isObject(datum) ? datum.x : 0"])(
    "opaque tooltip %s requires a full row",
    async (expr) => {
        const { root } = await createTestEmbed(
            {
                params: [{ name: "key", value: "x" }],
                data: { values: [{ x: 2 }] },
                mark: "point",
                encoding: { tooltip: { expr } },
            },
            { contextOptions: { publicFieldPolicy: "encoded" } }
        );
        expect(unitFieldRequirements(unit(root), { domains: [] })).toBe("*");
    }
);

test("planning defers tooltip binding errors until the tooltip is requested", async () => {
    const { root } = await createTestEmbed(
        {
            data: { values: [{ x: 2 }] },
            mark: "point",
            encoding: { tooltip: { expr: "missingParam + datum.x" } },
        },
        { contextOptions: { publicFieldPolicy: "encoded" } }
    );
    const view = unit(root);
    expect(unitFieldRequirements(view, { domains: [] })).toBe("*");
    expect(
        () =>
            createPickedTooltip({ datum: { x: 2 }, mark: view.mark }).context
                .tooltipRows
    ).toThrow(/missingParam/);
});
