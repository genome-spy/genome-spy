import { expect, test } from "vitest";
import { createTestEmbed } from "../../view/embedTestUtils.js";
import { createPickedTooltip } from "../../tooltip/tooltipContext.js";
import { intervalSelection } from "../../selection/index.js";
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
                        _predicate: { value: 4 },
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
                fillOpacity: {
                    condition: {
                        param: "brush",
                        empty: false,
                        type: "quantitative",
                        scale: null,
                        expr: "datum._low / datum._high",
                    },
                    value: 1,
                },
                order: {
                    condition: {
                        param: "brush",
                        project: { x: { field: "_predicate.value" } },
                        value: 1,
                    },
                    value: 0,
                },
                tooltip: [{ expr: 'datum["a.b"] + datum._score' }],
            },
        },
        { contextOptions: { publicFieldPolicy: "encoded" } }
    );
    const view = unit(root);
    const result = unitFieldRequirements(view, {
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
    // The branch was inactive at planning time. Order uses a different field.
    const [row] = view.getDataReadout().getData();
    const { mark } = view;
    expect(mark.encoders.fillOpacity(row)).toBe(1);
    views
        .root()
        .params.get("brush")
        .setValue(intervalSelection({ x: [1, 3] }));
    expect(mark.encoders.fillOpacity(row)).toBe(0.2);
    expect(mark.getOrder().predicate(row)).toBe(false);
    expect(views.root().data.read({ scope: "all", limit: 1 }).rows).toEqual([
        { x: 2, _id: 1, gene: "A", _detail: { label: "test" } },
    ]);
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
