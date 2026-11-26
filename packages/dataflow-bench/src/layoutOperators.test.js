import { expect, test } from "vitest";
import {
    createAxisLabelLayout,
    createDendrogram,
    createDisplace1D,
    createDisplace2D,
    createFilterScoredLabels,
    createMeasureText,
    createPackLegendLabels,
    createTruncateText,
    Graph,
    packRows,
} from "@genome-spy/dataflow";
import { columnPipeline } from "./columnPipeline.js";
import { rowsInput } from "./graphOutputs.js";
import { ready } from "./firstSlice.js";

const scale = Object.assign((/** @type {number} */ x) => x / 10, {
    type: "linear",
    domain: () => [0, 10],
    invert: (/** @type {number} */ value) => value * 10,
});

/** @param {import("./rowReference.js").Datum[]} rows */
function table(rows) {
    return [{ key: /** @type {null} */ (null), blocks: [packRows(rows)] }];
}

test("measure, truncate and pack a legend from deterministic font metrics", () => {
    /** @param {string} label @param {number} [size] */
    const measure = (label, size = 2) => label.length * size;
    const pipeline = columnPipeline([
        createTruncateText(
            {
                type: "truncateText",
                field: "label",
                fontSize: 2,
                limit: 6,
                ellipsis: "…",
            },
            measure
        ),
        createMeasureText(
            { type: "measureText", field: "label", fontSize: 2, as: "width" },
            measure
        ),
        createPackLegendLabels({
            type: "packLegendLabels",
            labelWidth: "width",
            direction: "horizontal",
        }),
    ]);
    pipeline.submit(table([{ label: "abcdef" }, { label: "ab" }]));
    expect(pipeline.read()).toMatchObject([
        { label: "ab…", width: 6, column: 0 },
        { label: "ab", width: 4, column: 1 },
    ]);
});

test("1D and 2D displacement keep rows and solve collisions over shared input blocks", () => {
    const pipeline = columnPipeline(
        [
            createDisplace1D({ type: "displace1d", pos: "x", length: 2 }),
            createDisplace2D({
                type: "displace2d",
                x: "x",
                y: "y",
                width: 20,
                height: 20,
            }),
        ],
        {
            viewport: {
                xScale: scale,
                yScale: scale,
                xAxisLength: 100,
                yAxisLength: 100,
            },
        }
    );
    pipeline.submit([
        {
            key: null,
            blocks: [packRows([{ x: 5, y: 5 }]), packRows([{ x: 5, y: 5 }])],
        },
    ]);
    const [a, b] = /** @type {Record<string, number>[]} */ (pipeline.read());
    expect([a.displacement, b.displacement]).toEqual([-1, 1]);
    expect(
        Math.abs(a.xDisplacement - b.xDisplacement) +
            Math.abs(a.yDisplacement - b.yDisplacement)
    ).toBeGreaterThan(10);
});

test("axis labels hide overlaps and scored selection reads its current placement", () => {
    const axes = columnPipeline(
        [
            createAxisLabelLayout({
                type: "axisLabelLayout",
                channel: "x",
                labelWidth: "width",
                labelFontSize: 10,
                labelAngle: 0,
                labelAlign: "center",
                labelBaseline: "middle",
                labelFlush: false,
                labelFlushZoomExtent: false,
                labelFlushOffset: 0,
                labelOffset: "offset",
                labelOverlap: "greedy",
                labelSeparation: 0,
                labelVisible: "visible",
            }),
        ],
        { axisGeometry: { scale, axisLength: 100 } }
    );
    axes.submit(
        table([
            { value: 4, label: "a", width: 20, explicit: true },
            { value: 5, label: "b", width: 20 },
        ])
    );
    expect(axes.read().filter(({ visible }) => visible)).toHaveLength(1);

    const labels = columnPipeline(
        [
            createFilterScoredLabels({
                type: "filterScoredLabels",
                pos: "value",
                score: "score",
                width: "width",
            }),
        ],
        { axisGeometry: { scale, axisLength: 100 } }
    );
    labels.submit(
        table([
            { value: 4, score: 1, width: 20 },
            { value: 5, score: 2, width: 20 },
        ])
    );
    expect(labels.read()).toMatchObject([{ value: 5 }]);
    labels.replay({ axisGeometry: { scale, axisLength: 300 } });
    expect(labels.read()).toMatchObject([{ value: 5 }, { value: 4 }]);
});

test("categorical dendrogram publishes the leaf domain alongside edge rows", () => {
    const graph = new Graph();
    const source = graph.source("tree");
    const tree = graph.transform(
        source,
        createDendrogram({
            type: "dendrogram",
            key: "key",
            parentKey: "parent",
            height: "height",
            leaf: "label",
            leafOrder: ["B", "A"],
            domainParam: "categories",
        })
    );
    const edges = graph.collect(tree, "tree edges");
    const result = graph.settle({
        sources: new Map([
            [
                source,
                rowsInput([
                    { key: "root", parent: null, height: 2 },
                    { key: "a", parent: "root", label: "A", height: 0 },
                    { key: "b", parent: "root", label: "B", height: 0 },
                ]),
            ],
        ]),
    });
    expect(result.values.get(tree).publication.value).toEqual(["B", "A"]);
    expect(ready(result.collectors.get(edges)).rowCount).toBe(2);
    const accepted = graph.readValue(tree).publication;
    const empty = graph.settle({ sources: new Map([[source, rowsInput([])]]) });
    expect(ready(empty.collectors.get(edges)).rowCount).toBe(0);
    expect(graph.readValue(tree).publication).toBe(accepted);
});
