import { expect, test } from "vitest";
import { createCollect } from "./collect.js";
import { createDendrogram } from "./dendrogram.js";
import { createLookup } from "./lookup.js";
import { createRegexFold } from "./regexFold.js";
import { packRows } from "../fromRows.js";
import { readRows, runRows } from "../tests/fixtures.js";
import { UNIQUE_ID_KEY } from "../kernels/identifierAllocator.js";
import { createHeadlessEngine } from "../../../genomeSpy/headlessBootstrap.js";
import UnitView from "../../../view/unitView.js";

/** @type {import("../../../spec/transform.js").DendrogramParams} */
const params = {
    type: "dendrogram",
    key: "id",
    parentKey: "parent",
    height: "height",
    leafIndex: "row",
};

/** @returns {import("../../dataReadout.js").Datum[]} */
function tree() {
    return [
        { id: "root", parent: null, height: 3 },
        { id: "A", parent: "AB", height: 0, row: 0 },
        { id: "ABC", parent: "root", height: 2 },
        { id: "B", parent: "AB", height: 0, row: 1 },
        {
            id: "C",
            parent: "ABC",
            height: 0,
            row: 2,
            label: "Leaf C",
            sourceId: "overwritten",
            [UNIQUE_ID_KEY]: 42,
        },
        { id: "D", parent: "root", height: 0, row: 3 },
        { id: "AB", parent: "ABC", height: 1 },
    ];
}

test("lays out an unbalanced tree with stable identities, heights, and copied metadata", () => {
    const input = tree();
    const original = structuredClone(input);
    const edges = runRows(createDendrogram(params), input);
    expect(edges).toHaveLength(6);
    const byTarget = new Map(edges.map((edge) => [edge.targetId, edge]));
    expect(byTarget.get("ABC")).toMatchObject({
        sourceId: "root",
        sourceHeight: 3,
        targetHeight: 2,
        sourceIndex: 2,
        sourceOffset: 0.125,
        targetIndex: 1,
        targetOffset: 0.25,
    });
    expect(byTarget.get("AB")).toMatchObject({
        sourceId: "ABC",
        sourceIndex: 1,
        sourceOffset: 0.25,
        targetIndex: 0,
        targetOffset: 0.5,
    });
    expect(byTarget.get("C")).toMatchObject({
        sourceId: "ABC",
        label: "Leaf C",
        targetIndex: 2,
        targetOffset: 0,
    });
    expect(edges.every((edge) => !(UNIQUE_ID_KEY in edge))).toBe(true);
    expect(input).toEqual(original);
});

test("supports nonbinary trees, gaps in leaf indices, typed keys, and renamed output", () => {
    const edges = runRows(
        createDendrogram({
            ...params,
            as: ["from", "to", "h1", "h2", "i1", "i2", "f1", "f2"],
        }),
        [
            { id: 1, parent: "root", height: 0, row: 1 },
            { id: "1", parent: "root", height: 0, row: 3 },
            { id: "third", parent: "root", height: 0, row: 8 },
            { id: "root", parent: null, height: 4 },
        ]
    );
    expect(
        edges.map((edge) => [edge.from, edge.to, edge.i1, edge.f1, edge.i2])
    ).toEqual([
        ["root", 1, 4, 0.5, 1],
        ["root", "1", 4, 0.5, 3],
        ["root", "third", 4, 0.5, 8],
    ]);
});

/** @type {[string, (rows: import("../../dataReadout.js").Datum[]) => void, string][]} */
const invalidCases = [
    [
        "duplicate key",
        (rows) => {
            rows[1].id = "root";
        },
        "duplicate dendrogram key",
    ],
    [
        "missing parent",
        (rows) => {
            rows[1].parent = "missing";
        },
        "Missing dendrogram parent",
    ],
    [
        "cycle",
        (rows) => {
            rows[2].parent = "AB";
        },
        "cycle or disconnected",
    ],
    [
        "invalid height",
        (rows) => {
            rows[1].height = -1;
        },
        "Invalid dendrogram height",
    ],
    [
        "invalid index",
        (rows) => {
            rows[1].row = 0.5;
        },
        "Invalid dendrogram leaf index",
    ],
    [
        "duplicate index",
        (rows) => {
            rows[1].row = 1;
        },
        "Duplicate dendrogram leaf index",
    ],
    [
        "interleaved subtree",
        (rows) => {
            rows[3].row = 2;
            rows[4].row = 1;
        },
        "Incompatible dendrogram leaf order",
    ],
];

test.each(invalidCases)(
    "rejects %s at the input boundary",
    (_name, mutate, message) => {
        const rows = tree();
        mutate(rows);
        expect(() => runRows(createDendrogram(params), rows)).toThrow(message);
    }
);

test("publishes empty output for empty and single-leaf trees", () => {
    const operator = createDendrogram(params);
    expect(runRows(operator, tree())).toHaveLength(6);
    expect(
        runRows(operator, [{ id: "only", parent: null, height: 0, row: 0 }])
    ).toEqual([]);
    expect(runRows(operator, [])).toEqual([]);
});

test("a deep comb tree does not depend on the JavaScript call stack", () => {
    const count = 10000;
    const rows = Array.from({ length: count }, (_, i) => ({
        id: "leaf" + i,
        parent: "merge" + Math.max(1, i),
        height: 0,
        row: i,
    }));
    const merges = Array.from({ length: count - 1 }, (_, i) => ({
        id: "merge" + (i + 1),
        parent: i === count - 2 ? null : "merge" + (i + 2),
        height: i + 1,
    }));
    expect(
        runRows(createDendrogram(params), [...rows, ...merges])
    ).toHaveLength(count * 2 - 2);
});

test("preserves file schemas for one tree spanning a facet", () => {
    const dendrogram = createDendrogram(params);
    const fold = createRegexFold({
        columnRegex: "^value_(.*)$",
        asValue: "value",
        asKey: "sample",
    });
    const table = [
        {
            key: ["tree"],
            blocks: [
                packRows(
                    [
                        { id: "root", parent: null, height: 1, value_a: 0 },
                        {
                            id: "A",
                            parent: "root",
                            height: 0,
                            row: 0,
                            value_a: 10,
                        },
                    ],
                    "a"
                ),
                packRows(
                    [
                        {
                            id: "B",
                            parent: "root",
                            height: 0,
                            row: 1,
                            value_b: 20,
                        },
                    ],
                    "b"
                ),
            ],
        },
    ];

    const edges = dendrogram.run(table, {}, {});
    expect(edges[0].blocks.map(({ file }) => file)).toEqual(["a", "b"]);
    expect(
        readRows(fold.run(edges, {}, {})).map(({ targetId, sample, value }) => [
            targetId,
            sample,
            value,
        ])
    ).toEqual([
        ["A", "a", 10],
        ["B", "b", 20],
    ]);
});

test("lays out independent trees for disjoint file runs with overlapping keys", () => {
    const operator = createDendrogram(params);
    /** @type {{id: string, parent: null, height: number}} */
    const root = { id: "root", parent: null, height: 1 };
    const leaf = { id: "leaf", parent: "root", height: 0, row: 0 };
    /** @type {import("../block.js").Table} */
    const table = [
        {
            key: null,
            blocks: [
                packRows([root], "first"),
                packRows([leaf], "first"),
                packRows([{ ...root, height: 10 }, leaf], "second"),
                packRows([{ ...root, height: 100 }, leaf], "first"),
            ],
        },
    ];

    const edges = operator.run(table, {}, {});
    expect(edges[0].blocks.map(({ file }) => file)).toEqual([
        "first",
        "second",
        "first",
    ]);
    expect(readRows(edges).map(({ sourceHeight }) => sourceHeight)).toEqual([
        1, 10, 100,
    ]);
});

test("an edge-free tree keeps file runs separate for self lookup", () => {
    const collect = createCollect({ sort: { field: "order" } });
    const dendrogram = createDendrogram(params);
    const lookup = createLookup(
        { key: "targetId", values: ["sourceHeight"], as: ["matchedHeight"] },
        { self: true }
    );
    /** @type {{id: string, parent: null, height: number}} */
    const root = { id: "root", parent: null, height: 1 };
    const leaf = { id: "leaf", parent: "root", height: 0, row: 0 };
    const sorted = collect.run(
        [
            {
                key: null,
                blocks: [
                    packRows(
                        [
                            { ...root, order: 0 },
                            { ...leaf, order: 1 },
                            { ...root, height: 10, order: 3 },
                            { ...leaf, order: 4 },
                        ],
                        "a"
                    ),
                    packRows([{ ...root, row: 0, order: 2 }], "b"),
                ],
            },
        ],
        {},
        {}
    );
    const edges = dendrogram.run(sorted, {}, {});

    expect(
        readRows(lookup.run(edges, {}, {})).map(
            ({ sourceHeight, matchedHeight }) => [sourceHeight, matchedHeight]
        )
    ).toEqual([
        [1, 1],
        [10, 10],
    ]);
});

test("the public dataflow assigns edge identities after upstream node IDs and replays updates", async () => {
    const { view, context } = await createHeadlessEngine({
        datasets: { tree: tree() },
        data: { name: "tree" },
        transform: [{ type: "identifier" }],
        layer: [
            {
                mark: "point",
                encoding: { x: { value: 0.5 }, y: { value: 0.5 } },
            },
            {
                transform: [params],
                mark: "link",
                encoding: {
                    x: { field: "sourceHeight", type: "quantitative" },
                    x2: { field: "targetHeight" },
                    y: { field: "sourceIndex", type: "index" },
                    y2: { field: "targetIndex" },
                },
            },
        ],
    });
    const [nodeView, edgeView] = Array.from(view.getDescendants()).filter(
        (child) => child instanceof UnitView
    );
    const nodes = nodeView.getDataReadout();
    const edges = edgeView.getDataReadout();
    const nodeIds = new Set(
        Array.from(nodes.getData(), (node) => node[UNIQUE_ID_KEY])
    );
    expect(edges.getItemCount()).toBe(6);
    for (const edge of edges.getData()) {
        expect(nodeIds.has(edge[UNIQUE_ID_KEY])).toBe(false);
        expect(edges.findDatumByUniqueId(edge[UNIQUE_ID_KEY])).toEqual(edge);
    }
    const source = context.dataFlow.findNamedDataSource("tree").dataSource;
    source.updateDynamicData([]);
    expect(edges.getItemCount()).toBe(0);
    source.updateDynamicData(tree());
    expect(edges.getItemCount()).toBe(6);
});
